require('dotenv').config();
const createApp = require('./app');
const db = require('./config/db');
const { ensureAuthSchema } = require('./config/initAuth');

const PORT = Number(process.env.PORT || 3000);
const app = createApp(db);

async function initWithRetry(maxAttempts = 10, delayMs = 2000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await ensureAuthSchema(db);
      console.log('Auth schema and default staff accounts verified.');
      return;
    } catch (err) {
      console.error(`Auth schema init attempt ${attempt}/${maxAttempts} failed: ${err.message}`);
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  console.error('Could not initialize auth schema after maximum retries.');
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`FreshMart API listening on port ${PORT}`);
  initWithRetry();
});

// Graceful shutdown for zero-downtime Kubernetes rolling updates
async function shutdown(signal) {
  console.log(`Received ${signal}. Closing HTTP server and database pool...`);
  server.close(async () => {
    try {
      await db.closePool();
      console.log('Graceful shutdown complete.');
      process.exit(0);
    } catch (err) {
      console.error('Error closing DB pool:', err.message);
      process.exit(1);
    }
  });

  setTimeout(() => {
    console.error('Forced shutdown after timeout.');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
