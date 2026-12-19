const express = require('express');
const { isLowStock } = require('../utils/calculations');

function createProductsRouter(db) {
  const router = express.Router();

  // List products, optionally with branch-specific inventory levels
  router.get('/', async (req, res, next) => {
    try {
      const branchId = req.query.branchId ? Number(req.query.branchId) : null;

      if (branchId !== null && (!Number.isInteger(branchId) || branchId <= 0)) {
        return res.status(400).json({ error: 'Invalid branchId parameter' });
      }

      if (branchId) {
        const result = await db.query(
          `SELECT p.id, p.sku, p.name, p.category, p.unit_price, p.reorder_level,
                  s.id AS supplier_id, s.name AS supplier_name,
                  COALESCE(bi.quantity, 0) AS quantity
           FROM products p
           LEFT JOIN suppliers s ON s.id = p.supplier_id
           LEFT JOIN branch_inventory bi
             ON bi.product_id = p.id AND bi.branch_id = $1
           ORDER BY p.category, p.name`,
          [branchId]
        );
        const rows = result.rows.map((row) => ({
          ...row,
          unit_price: Number(row.unit_price),
          quantity: Number(row.quantity),
          low_stock: isLowStock(row.quantity, row.reorder_level),
        }));
        return res.json(rows);
      }

      const result = await db.query(
        `SELECT p.id, p.sku, p.name, p.category, p.unit_price, p.reorder_level,
                s.id AS supplier_id, s.name AS supplier_name,
                COALESCE(SUM(bi.quantity), 0) AS total_quantity
         FROM products p
         LEFT JOIN suppliers s ON s.id = p.supplier_id
         LEFT JOIN branch_inventory bi ON bi.product_id = p.id
         GROUP BY p.id, s.id, s.name
         ORDER BY p.category, p.name`
      );
      const rows = result.rows.map((row) => ({
        ...row,
        unit_price: Number(row.unit_price),
        total_quantity: Number(row.total_quantity),
      }));
      return res.json(rows);
    } catch (err) {
      return next(err);
    }
  });

  // Low-stock alerts across branches
  router.get('/low-stock', async (req, res, next) => {
    try {
      const branchId = req.query.branchId ? Number(req.query.branchId) : null;
      const params = [];
      let whereClause = 'WHERE bi.quantity <= p.reorder_level';
      if (branchId && Number.isInteger(branchId) && branchId > 0) {
        params.push(branchId);
        whereClause += ' AND bi.branch_id = $1';
      }

      const result = await db.query(
        `SELECT b.id AS branch_id, b.code AS branch_code, b.name AS branch_name,
                p.id AS product_id, p.sku, p.name AS product_name, p.category,
                bi.quantity, p.reorder_level
         FROM branch_inventory bi
         JOIN branches b ON b.id = bi.branch_id
         JOIN products p ON p.id = bi.product_id
         ${whereClause}
         ORDER BY bi.quantity ASC, p.name ASC`,
        params
      );
      return res.json(result.rows);
    } catch (err) {
      return next(err);
    }
  });

  // Create new product and initialize zero inventory across all branches
  router.post('/', async (req, res, next) => {
    const { sku, name, category, unit_price, reorder_level = 15, supplier_id = null } = req.body || {};

    if (!sku || !name || !category || unit_price === undefined) {
      return res.status(400).json({ error: 'sku, name, category, and unit_price are required' });
    }
    const price = Number(unit_price);
    const reorder = Number(reorder_level);
    if (!Number.isFinite(price) || price < 0) {
      return res.status(400).json({ error: 'unit_price must be a non-negative number' });
    }
    if (!Number.isInteger(reorder) || reorder < 0) {
      return res.status(400).json({ error: 'reorder_level must be a non-negative integer' });
    }

    const client = await db.getClient();
    try {
      await client.query('BEGIN');
      const created = await client.query(
        `INSERT INTO products (sku, name, category, unit_price, reorder_level, supplier_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, sku, name, category, unit_price, reorder_level, supplier_id`,
        [String(sku).trim().toUpperCase(), String(name).trim(), String(category).trim(), price, reorder, supplier_id]
      );
      const product = created.rows[0];

      await client.query(
        `INSERT INTO branch_inventory (branch_id, product_id, quantity)
         SELECT id, $1, 0 FROM branches
         ON CONFLICT (branch_id, product_id) DO NOTHING`,
        [product.id]
      );

      await client.query('COMMIT');
      return res.status(201).json({ ...product, unit_price: Number(product.unit_price) });
    } catch (err) {
      await client.query('ROLLBACK');
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Product SKU already exists' });
      }
      return next(err);
    } finally {
      client.release();
    }
  });

  // Update branch inventory quantity (absolute set or delta adjustment)
  router.put('/:productId/inventory', async (req, res, next) => {
    try {
      const productId = Number(req.params.productId);
      const { branch_id, quantity, adjustment } = req.body || {};
      const branchId = Number(branch_id);

      if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(branchId) || branchId <= 0) {
        return res.status(400).json({ error: 'Valid productId and branch_id are required' });
      }

      if (quantity !== undefined) {
        const qty = Number(quantity);
        if (!Number.isInteger(qty) || qty < 0) {
          return res.status(400).json({ error: 'quantity must be a non-negative integer' });
        }
        const result = await db.query(
          `INSERT INTO branch_inventory (branch_id, product_id, quantity, updated_at)
           VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
           ON CONFLICT (branch_id, product_id)
           DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = CURRENT_TIMESTAMP
           RETURNING branch_id, product_id, quantity, updated_at`,
          [branchId, productId, qty]
        );
        return res.json(result.rows[0]);
      }

      if (adjustment !== undefined) {
        const delta = Number(adjustment);
        if (!Number.isInteger(delta)) {
          return res.status(400).json({ error: 'adjustment must be an integer' });
        }
        const result = await db.query(
          `UPDATE branch_inventory
           SET quantity = quantity + $3, updated_at = CURRENT_TIMESTAMP
           WHERE branch_id = $1 AND product_id = $2 AND quantity + $3 >= 0
           RETURNING branch_id, product_id, quantity, updated_at`,
          [branchId, productId, delta]
        );
        if (result.rows.length === 0) {
          return res.status(400).json({ error: 'Inventory record not found or insufficient stock' });
        }
        return res.json(result.rows[0]);
      }

      return res.status(400).json({ error: 'Provide either quantity or adjustment' });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = createProductsRouter;
