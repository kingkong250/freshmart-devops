const express = require('express');
const crypto = require('crypto');
const { calculateSaleTotals, calculateTier, roundMoney } = require('../utils/calculations');

const VALID_PAYMENT_METHODS = new Set(['CASH', 'CARD', 'MOMO']);

function createSalesRouter(db) {
  const router = express.Router();

  // Recent sales history
  router.get('/', async (req, res, next) => {
    try {
      const branchId = req.query.branchId ? Number(req.query.branchId) : null;
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
      const params = [];
      let whereClause = '';
      if (branchId && Number.isInteger(branchId) && branchId > 0) {
        params.push(branchId);
        whereClause = 'WHERE s.branch_id = $1';
      }
      params.push(limit);

      const result = await db.query(
        `SELECT s.id, s.receipt_number, s.subtotal, s.tax_amount, s.discount_amount,
                s.total_amount, s.points_earned, s.points_redeemed, s.payment_method, s.created_at,
                b.name AS branch_name, b.code AS branch_code,
                c.full_name AS customer_name
         FROM sales s
         JOIN branches b ON b.id = s.branch_id
         LEFT JOIN customers c ON c.id = s.customer_id
         ${whereClause}
         ORDER BY s.created_at DESC
         LIMIT $${params.length}`,
        params
      );
      return res.json(
        result.rows.map((r) => ({
          ...r,
          subtotal: Number(r.subtotal),
          tax_amount: Number(r.tax_amount),
          discount_amount: Number(r.discount_amount),
          total_amount: Number(r.total_amount),
        }))
      );
    } catch (err) {
      return next(err);
    }
  });

  // POS Checkout (atomic transaction)
  router.post('/', async (req, res, next) => {
    const {
      branch_id,
      customer_id = null,
      items,
      payment_method = 'CASH',
      points_to_redeem = 0,
    } = req.body || {};

    const branchId = Number(branch_id);
    if (!Number.isInteger(branchId) || branchId <= 0) {
      return res.status(400).json({ error: 'Valid branch_id is required' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Sale must contain at least one item' });
    }
    const method = String(payment_method).toUpperCase();
    if (!VALID_PAYMENT_METHODS.has(method)) {
      return res.status(400).json({ error: 'payment_method must be CASH, CARD, or MOMO' });
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');

      const resolvedItems = [];
      for (const item of items) {
        const productId = Number(item.product_id);
        const qty = Number(item.quantity);
        if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(qty) || qty <= 0) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Each item needs valid product_id and positive integer quantity' });
        }

        const prodRes = await client.query(
          `SELECT p.id, p.name, p.unit_price, bi.quantity AS stock
           FROM products p
           JOIN branch_inventory bi ON bi.product_id = p.id AND bi.branch_id = $1
           WHERE p.id = $2
           FOR UPDATE OF bi`,
          [branchId, productId]
        );
        if (prodRes.rows.length === 0) {
          await client.query('ROLLBACK');
          return res.status(404).json({ error: `Product ${productId} not found` });
        }
        const prod = prodRes.rows[0];
        if (Number(prod.stock) < qty) {
          await client.query('ROLLBACK');
          return res.status(409).json({ error: `Insufficient stock for ${prod.name} (available: ${prod.stock})` });
        }

        resolvedItems.push({
          product_id: prod.id,
          name: prod.name,
          quantity: qty,
          unit_price: Number(prod.unit_price),
          line_total: roundMoney(qty * Number(prod.unit_price)),
        });
      }

      let customer = null;
      if (customer_id !== null && customer_id !== '') {
        const custRes = await client.query(
          'SELECT id, full_name, loyalty_points FROM customers WHERE id = $1 FOR UPDATE',
          [Number(customer_id)]
        );
        if (custRes.rows.length === 0) {
          await client.query('ROLLBACK');
          return res.status(404).json({ error: 'Customer not found' });
        }
        customer = custRes.rows[0];
      }

      const totals = calculateSaleTotals(resolvedItems, {
        pointsToRedeem: customer ? points_to_redeem : 0,
        availablePoints: customer ? customer.loyalty_points : 0,
      });

      const receiptNumber = `RCP-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const saleRes = await client.query(
        `INSERT INTO sales (
           receipt_number, branch_id, customer_id, subtotal, tax_amount,
           discount_amount, total_amount, points_earned, points_redeemed, payment_method
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING id, receipt_number, branch_id, customer_id, subtotal, tax_amount,
                   discount_amount, total_amount, points_earned, points_redeemed, payment_method, created_at`,
        [
          receiptNumber,
          branchId,
          customer ? customer.id : null,
          totals.subtotal,
          totals.taxAmount,
          totals.discountAmount,
          totals.totalAmount,
          customer ? totals.pointsEarned : 0,
          customer ? totals.pointsRedeemed : 0,
          method,
        ]
      );
      const sale = saleRes.rows[0];

      for (const item of resolvedItems) {
        await client.query(
          `INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, line_total)
           VALUES ($1, $2, $3, $4, $5)`,
          [sale.id, item.product_id, item.quantity, item.unit_price, item.line_total]
        );
        await client.query(
          `UPDATE branch_inventory
           SET quantity = quantity - $3, updated_at = CURRENT_TIMESTAMP
           WHERE branch_id = $1 AND product_id = $2`,
          [branchId, item.product_id, item.quantity]
        );
      }

      let updatedCustomer = null;
      if (customer) {
        const newPoints = customer.loyalty_points - totals.pointsRedeemed + totals.pointsEarned;
        const newTier = calculateTier(newPoints);
        const custUpd = await client.query(
          `UPDATE customers
           SET loyalty_points = $2, tier = $3
           WHERE id = $1
           RETURNING id, full_name, loyalty_points, tier`,
          [customer.id, newPoints, newTier]
        );
        updatedCustomer = custUpd.rows[0];
      }

      await client.query('COMMIT');
      return res.status(201).json({
        ...sale,
        subtotal: Number(sale.subtotal),
        tax_amount: Number(sale.tax_amount),
        discount_amount: Number(sale.discount_amount),
        total_amount: Number(sale.total_amount),
        items: resolvedItems,
        customer: updatedCustomer,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      return next(err);
    } finally {
      client.release();
    }
  });

  return router;
}

module.exports = createSalesRouter;
