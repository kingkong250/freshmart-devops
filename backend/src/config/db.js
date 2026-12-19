const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME || 'freshmart',
  user: process.env.DB_USER || 'freshmart_user',
  password: process.env.DB_PASSWORD || 'freshmart_pass',
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

async function query(text, params) {
  return pool.query(text, params);
}

async function getClient() {
  return pool.connect();
}

async function checkConnection() {
  const result = await pool.query('SELECT 1 AS ok');
  return result.rows[0] && result.rows[0].ok === 1;
}

async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  getClient,
  checkConnection,
  closePool,
};
