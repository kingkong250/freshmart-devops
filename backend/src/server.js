require('dotenv').config();
const createApp = require('./app');
const db = require('./config/db');

const PORT = Number(process.env.PORT || 3000);
const app = createApp(db);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`FreshMart API listening on port ${PORT}`);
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
