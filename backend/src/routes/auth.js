const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  SESSION_TTL_HOURS,
  verifyPassword,
  generateSessionToken,
  hashToken,
  extractBearerToken,
} = require('../utils/auth');
const createRequireAuth = require('../middleware/auth');

function createAuthRouter(db) {
  const router = express.Router();
  const requireAuth = createRequireAuth(db);

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please try again later.' },
  });

  // POST /api/auth/login
  router.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const { username, password } = req.body || {};
      const normalizedUsername = String(username || '').trim().toLowerCase();

      if (!normalizedUsername || typeof password !== 'string' || password.length === 0) {
        return res.status(400).json({ error: 'Username and password are required' });
      }

      const result = await db.query(
        `SELECT u.id, u.username, u.full_name, u.role, u.branch_id, u.password_hash,
                b.code AS branch_code, b.name AS branch_name
         FROM users u
         LEFT JOIN branches b ON b.id = u.branch_id
         WHERE LOWER(u.username) = $1`,
        [normalizedUsername]
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      const userRow = result.rows[0];
      const valid = verifyPassword(password, userRow.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      const token = generateSessionToken();
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000);

      await db.query(
        `INSERT INTO user_sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [userRow.id, tokenHash, expiresAt.toISOString()]
      );

      return res.json({
        token,
        expires_at: expiresAt.toISOString(),
        user: {
          id: userRow.id,
          username: userRow.username,
          full_name: userRow.full_name,
          role: userRow.role,
          branch_id: userRow.branch_id,
          branch_code: userRow.branch_code,
          branch_name: userRow.branch_name,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // POST /api/auth/logout
  router.post('/logout', async (req, res, next) => {
    try {
      const token = extractBearerToken(req);
      if (token) {
        const tokenHash = hashToken(token);
        await db.query('DELETE FROM user_sessions WHERE token_hash = $1', [tokenHash]);
      }
      return res.json({ status: 'logged_out' });
    } catch (err) {
      return next(err);
    }
  });

  // GET /api/auth/me
  router.get('/me', requireAuth, (req, res) => {
    return res.json({ user: req.user });
  });

  return router;
}

module.exports = createAuthRouter;
