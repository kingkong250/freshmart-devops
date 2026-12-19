const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const defaultDb = require('./config/db');
const createBranchesRouter = require('./routes/branches');
const createProductsRouter = require('./routes/products');
const createSuppliersRouter = require('./routes/suppliers');
const createCustomersRouter = require('./routes/customers');
const createSalesRouter = require('./routes/sales');
const createReportsRouter = require('./routes/reports');

function createApp(db = defaultDb) {
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : '*',
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 500,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', limiter);

  // Liveness probe (container/pod is running)
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'freshmart-api',
      version: process.env.APP_VERSION || '1.0.0',
      timestamp: new Date().toISOString(),
    });
  });

  // Readiness probe (DB connectivity check for zero-downtime rollouts)
  app.get('/ready', async (_req, res) => {
    try {
      const ok = await db.checkConnection();
      if (!ok) {
        return res.status(503).json({ status: 'not_ready', database: 'down' });
      }
      return res.json({ status: 'ready', database: 'up' });
    } catch {
      return res.status(503).json({ status: 'not_ready', database: 'unreachable' });
    }
  });

  app.get('/api', (_req, res) => {
    res.json({
      name: 'FreshMart Supermarket Management API',
      branches: 3,
      currency: 'RWF',
      endpoints: [
        '/api/branches',
        '/api/products',
        '/api/products/low-stock',
        '/api/suppliers',
        '/api/suppliers/orders',
        '/api/customers',
        '/api/sales',
        '/api/reports/daily-sales',
      ],
    });
  });

  app.use('/api/branches', createBranchesRouter(db));
  app.use('/api/products', createProductsRouter(db));
  app.use('/api/suppliers', createSuppliersRouter(db));
  app.use('/api/customers', createCustomersRouter(db));
  app.use('/api/sales', createSalesRouter(db));
  app.use('/api/reports', createReportsRouter(db));

  // 404 handler
  app.use((_req, res) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }
    console.error('[FreshMart API Error]', err.message);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = createApp;
