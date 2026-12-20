const { extractBearerToken, hashToken } = require('../utils/auth');

function createRequireAuth(db) {
  return async function requireAuth(req, res, next) {
    try {
      const token = extractBearerToken(req);
      if (!token) {
        return res.status(401).json({ error: 'Authentication required' });
      }

      const tokenHash = hashToken(token);
      const result = await db.query(
        `SELECT u.id, u.username, u.full_name, u.role, u.branch_id,
                b.code AS branch_code, b.name AS branch_name
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN branches b ON b.id = u.branch_id
         WHERE s.token_hash = $1 AND s.expires_at > CURRENT_TIMESTAMP`,
        [tokenHash]
      );

      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Invalid or expired session' });
      }

      req.user = result.rows[0];
      req.sessionTokenHash = tokenHash;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = createRequireAuth;
