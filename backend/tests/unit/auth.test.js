const {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashToken,
  extractBearerToken,
} = require('../../src/utils/auth');

describe('FreshMart auth utilities (Unit Tests)', () => {
  test('hashPassword produces salted scrypt hash and verifyPassword validates it', () => {
    const hash = hashPassword('FreshMartPass1');
    expect(hash).toContain(':');
    expect(verifyPassword('FreshMartPass1', hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
  });

  test('hashPassword produces unique hashes per call due to random salt', () => {
    const h1 = hashPassword('SamePass123');
    const h2 = hashPassword('SamePass123');
    expect(h1).not.toBe(h2);
  });

  test('hashPassword rejects short passwords', () => {
    expect(() => hashPassword('123')).toThrow('at least 6');
  });

  test('verifyPassword safely rejects malformed hashes', () => {
    expect(verifyPassword('anything', 'invalid-hash')).toBe(false);
    expect(verifyPassword('anything', null)).toBe(false);
  });

  test('generateSessionToken creates unique 64-char hex tokens and hashToken is deterministic', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).toMatch(/^[a-f0-9]{64}$/);
    expect(t1).not.toBe(t2);
    expect(hashToken(t1)).toBe(hashToken(t1));
    expect(hashToken(t1)).not.toBe(t1);
  });

  test('extractBearerToken extracts Bearer token cleanly', () => {
    expect(extractBearerToken({ headers: { authorization: 'Bearer abc123' } })).toBe('abc123');
    expect(extractBearerToken({ headers: { authorization: 'Basic abc123' } })).toBeNull();
    expect(extractBearerToken({ headers: {} })).toBeNull();
  });
});
