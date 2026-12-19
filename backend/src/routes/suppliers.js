const express = require('express');
const crypto = require('crypto');
const { roundMoney } = require('../utils/calculations');

function createSuppliersRouter(db) {
  const router = express.Router();

  router.get('/', async (_req, res, next) => {
    try {
      const result = await db.query(
        'SELECT id, name, contact_person, phone, email, category, created_at FROM suppliers ORDER BY name ASC'
      );
      return res.json(result.rows);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { name, contact_person = '', phone = '', email = '', category = 'General' } = req.body || {};
      if (!name) {
        return res.status(400).json({ error: 'Supplier name is required' });
      }
      const result = await db.query(
        `INSERT INTO suppliers (name, contact_person, phone, email, category)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, contact_person, phone, email, category, created_at`,
        [String(name).trim(), String(contact_person).trim(), String(phone).trim(), String(email).trim(), String(category).trim()]
      );
      return res.status(201).json(result.rows[0]);
    } catch (err) {
      return next(err);
    }
  });

  // List purchase orders
  router.get('/orders', async (_req, res, next) => {
    try {
      const result = await db.query(
        `SELECT po.id, po.po_number, po.status, po.total_cost, po.created_at, po.received_at,
                b.id AS branch_id, b.name AS branch_name, b.code AS branch_code,
                s.id AS supplier_id, s.name AS supplier_name
         FROM purchase_orders po
         JOIN branches b ON b.id = po.branch_id
         JOIN suppliers s ON s.id = po.supplier_id
         ORDER BY po.created_at DESC`
      );
      return res.json(result.rows.map((r) => ({ ...r, total_cost: Number(r.total_cost) })));
    } catch (err) {
      return next(err);
    }
  });

  // Create purchase order
  router.post('/orders', async (req, res, next) => {
    const { branch_id, supplier_id, items } = req.body || {};
    if (!Number.isInteger(Number(branch_id)) || !Number.isInteger(Number(supplier_id))) {
      return res.status(400).json({ error: 'Valid branch_id and supplier_id are required' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one order item is required' });
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      let totalCost = 0;
      for (const item of items) {
        const qty = Number(item.quantity);
        const unitCost = Number(item.unit_cost);
        if (!Number.isInteger(qty) || qty <= 0 || !Number.isFinite(unitCost) || unitCost < 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Each item requires positive integer quantity and non-negative unit_cost' });
        }
        totalCost += qty * unitCost;
      }
      totalCost = roundMoney(totalCost);

      const poNumber = `PO-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const poRes = await client.query(
        `INSERT INTO purchase_orders (po_number, branch_id, supplier_id, status, total_cost)
         VALUES ($1, $2, $3, 'ORDERED', $4)
         RETURNING id, po_number, branch_id, supplier_id, status, total_cost, created_at`,
        [poNumber, Number(branch_id), Number(supplier_id), totalCost]
      );
      const po = poRes.rows[0];

      for (const item of items) {
        await client.query(
          `INSERT INTO purchase_order_items (purchase_order_id, product_id, quantity, unit_cost)
           VALUES ($1, $2, $3, $4)`,
          [po.id, Number(item.product_id), Number(item.quantity), Number(item.unit_cost)]
        );
      }

      await client.query('COMMIT');
      return res.status(201).json({ ...po, total_cost: Number(po.total_cost) });
    } catch (err) {
      await client.query('ROLLBACK');
      return next(err);
    } finally {
      client.release();
    }
  });

  // Mark purchase order as received and auto-increment branch inventory
  router.post('/orders/:id/receive', async (req, res, next) => {
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ error: 'Invalid purchase order id' });
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      const poRes = await client.query(
        'SELECT id, branch_id, status FROM purchase_orders WHERE id = $1 FOR UPDATE',
        [orderId]
      );
      if (poRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Purchase order not found' });
      }
      const po = poRes.rows[0];
      if (po.status === 'RECEIVED') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Purchase order already received' });
      }
      if (po.status === 'CANCELLED') {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Cannot receive a cancelled purchase order' });
      }

      const itemsRes = await client.query(
        'SELECT product_id, quantity FROM purchase_order_items WHERE purchase_order_id = $1',
        [orderId]
      );

      for (const item of itemsRes.rows) {
        await client.query(
          `INSERT INTO branch_inventory (branch_id, product_id, quantity, updated_at)
           VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
           ON CONFLICT (branch_id, product_id)
           DO UPDATE SET quantity = branch_inventory.quantity + EXCLUDED.quantity,
                         updated_at = CURRENT_TIMESTAMP`,
          [po.branch_id, item.product_id, item.quantity]
        );
      }

      const updated = await client.query(
        `UPDATE purchase_orders
         SET status = 'RECEIVED', received_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING id, po_number, status, total_cost, received_at`,
        [orderId]
      );

      await client.query('COMMIT');
      return res.json({ ...updated.rows[0], total_cost: Number(updated.rows[0].total_cost) });
    } catch (err) {
      await client.query('ROLLBACK');
      return next(err);
    } finally {
      client.release();
    }
  });

  return router;
}

module.exports = createSuppliersRouter;
