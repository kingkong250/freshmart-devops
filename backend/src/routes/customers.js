const express = require('express');
const { calculateTier } = require('../utils/calculations');

function createCustomersRouter(db) {
  const router = express.Router();

  router.get('/', async (_req, res, next) => {
    try {
      const result = await db.query(
        'SELECT id, full_name, phone, email, loyalty_points, tier, created_at FROM customers ORDER BY loyalty_points DESC, full_name ASC'
      );
      return res.json(result.rows);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { full_name, phone, email = '' } = req.body || {};
      if (!full_name || !phone) {
        return res.status(400).json({ error: 'full_name and phone are required' });
      }
      const result = await db.query(
        `INSERT INTO customers (full_name, phone, email, loyalty_points, tier)
         VALUES ($1, $2, $3, 0, 'BRONZE')
         RETURNING id, full_name, phone, email, loyalty_points, tier, created_at`,
        [String(full_name).trim(), String(phone).trim(), String(email).trim()]
      );
      return res.status(201).json(result.rows[0]);
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A customer with this phone number already exists' });
      }
      return next(err);
    }
  });

  router.post('/:id/points', async (req, res, next) => {
    try {
      const customerId = Number(req.params.id);
      const delta = Number((req.body || {}).points);
      if (!Number.isInteger(customerId) || customerId <= 0 || !Number.isInteger(delta)) {
        return res.status(400).json({ error: 'Valid customer id and integer points are required' });
      }

      const currentRes = await db.query(
        'SELECT id, loyalty_points FROM customers WHERE id = $1',
        [customerId]
      );
      if (currentRes.rows.length === 0) {
        return res.status(404).json({ error: 'Customer not found' });
      }

      const newPoints = currentRes.rows[0].loyalty_points + delta;
      if (newPoints < 0) {
        return res.status(400).json({ error: 'Insufficient loyalty points' });
      }
      const newTier = calculateTier(newPoints);

      const updated = await db.query(
        `UPDATE customers
         SET loyalty_points = $2, tier = $3
         WHERE id = $1
         RETURNING id, full_name, phone, email, loyalty_points, tier`,
        [customerId, newPoints, newTier]
      );
      return res.json(updated.rows[0]);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = createCustomersRouter;
