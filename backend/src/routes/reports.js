const express = require('express');

function createReportsRouter(db) {
  const router = express.Router();

  // Daily sales summary across all Kigali branches (defaults to today)
  router.get('/daily-sales', async (req, res, next) => {
    try {
      const dateParam = req.query.date;
      if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(String(dateParam))) {
        return res.status(400).json({ error: 'date must be in YYYY-MM-DD format' });
      }

      const targetDate = dateParam || new Date().toISOString().slice(0, 10);

      const summaryRes = await db.query(
        `SELECT COUNT(*)::int AS transactions,
                COALESCE(SUM(subtotal), 0) AS subtotal,
                COALESCE(SUM(tax_amount), 0) AS tax_amount,
                COALESCE(SUM(discount_amount), 0) AS discount_amount,
                COALESCE(SUM(total_amount), 0) AS total_revenue
         FROM sales
         WHERE created_at::date = $1::date`,
        [targetDate]
      );

      const byBranchRes = await db.query(
        `SELECT b.id AS branch_id, b.code, b.name,
                COUNT(s.id)::int AS transactions,
                COALESCE(SUM(s.total_amount), 0) AS revenue
         FROM branches b
         LEFT JOIN sales s ON s.branch_id = b.id AND s.created_at::date = $1::date
         GROUP BY b.id, b.code, b.name
         ORDER BY b.id ASC`,
        [targetDate]
      );

      const topProductsRes = await db.query(
        `SELECT p.sku, p.name, SUM(si.quantity)::int AS units_sold,
                COALESCE(SUM(si.line_total), 0) AS revenue
         FROM sale_items si
         JOIN sales s ON s.id = si.sale_id
         JOIN products p ON p.id = si.product_id
         WHERE s.created_at::date = $1::date
         GROUP BY p.sku, p.name
         ORDER BY units_sold DESC
         LIMIT 5`,
        [targetDate]
      );

      const lowStockRes = await db.query(
        `SELECT COUNT(*)::int AS low_stock_alerts
         FROM branch_inventory bi
         JOIN products p ON p.id = bi.product_id
         WHERE bi.quantity <= p.reorder_level`
      );

      const summary = summaryRes.rows[0];
      return res.json({
        date: targetDate,
        summary: {
          transactions: summary.transactions,
          subtotal: Number(summary.subtotal),
          tax_amount: Number(summary.tax_amount),
          discount_amount: Number(summary.discount_amount),
          total_revenue: Number(summary.total_revenue),
          low_stock_alerts: lowStockRes.rows[0].low_stock_alerts,
        },
        by_branch: byBranchRes.rows.map((r) => ({
          ...r,
          revenue: Number(r.revenue),
        })),
        top_products: topProductsRes.rows.map((r) => ({
          ...r,
          revenue: Number(r.revenue),
        })),
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

module.exports = createReportsRouter;
