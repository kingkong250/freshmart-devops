const { hashPassword } = require('../utils/auth');

function getSeedUsers() {
  return [
    {
      username: 'admin',
      full_name: 'Jean Claude (Admin)',
      role: 'ADMIN',
      branch_code: 'BR-KGL-01',
      password: process.env.DEFAULT_ADMIN_PASS || 'admin123',
    },
    {
      username: 'manager',
      full_name: 'Alice Uwera (Manager)',
      role: 'MANAGER',
      branch_code: 'BR-KGL-02',
      password: process.env.DEFAULT_MANAGER_PASS || 'manager123',
    },
    {
      username: 'cashier',
      full_name: 'Eric Habimana (Cashier)',
      role: 'CASHIER',
      branch_code: 'BR-KGL-01',
      password: process.env.DEFAULT_CASHIER_PASS || 'cashier123',
    },
  ];
}

async function ensureAuthSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(60) UNIQUE NOT NULL,
      full_name VARCHAR(120) NOT NULL,
      role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'CASHIER')),
      branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS user_sessions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash VARCHAR(64) UNIQUE NOT NULL,
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(token_hash)
  `);

  const branchesRes = await db.query('SELECT id, code FROM branches');
  const branchByCode = new Map(branchesRes.rows.map((b) => [b.code, b.id]));

  for (const user of getSeedUsers()) {
    const branchId = branchByCode.get(user.branch_code) || null;
    const passwordHash = hashPassword(user.password);
    await db.query(
      `INSERT INTO users (username, full_name, role, branch_id, password_hash)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (username) DO NOTHING`,
      [user.username, user.full_name, user.role, branchId, passwordHash]
    );
  }
}

module.exports = {
  ensureAuthSchema,
  getSeedUsers,
};
