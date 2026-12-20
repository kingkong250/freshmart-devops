const request = require('supertest');
const createApp = require('../../src/app');
const { hashPassword } = require('../../src/utils/auth');

function createMockDb() {
  const branches = [
    { id: 1, code: 'BR-KGL-01', name: 'Nyarugenge Main', address: 'KN 2 Ave', phone: '+250 788 100 001' },
    { id: 2, code: 'BR-KGL-02', name: 'Kimironko Branch', address: 'KG 11 Ave', phone: '+250 788 100 002' },
    { id: 3, code: 'BR-KGL-03', name: 'Kicukiro Branch', address: 'KK 15 Rd', phone: '+250 788 100 003' },
  ];

  const users = [
    {
      id: 1,
      username: 'admin',
      full_name: 'Jean Claude (Admin)',
      role: 'ADMIN',
      branch_id: 1,
      branch_code: 'BR-KGL-01',
      branch_name: 'Nyarugenge Main',
      password_hash: hashPassword('admin123'),
    },
  ];
  const sessions = new Map();

  const products = [
    { id: 1, sku: 'FM-DRY-001', name: 'Inyange Fresh Milk 1L', category: 'Dairy', unit_price: 1200, reorder_level: 30, quantity: 50, supplier_id: 1, supplier_name: 'Inyange Industries' },
    { id: 2, sku: 'FM-COF-008', name: 'Rwanda Arabica Coffee 250g', category: 'Coffee', unit_price: 5500, reorder_level: 12, quantity: 8, supplier_id: 4, supplier_name: 'Thousand Hills Coffee Co.' },
  ];

  const customers = [
    { id: 1, full_name: 'Aline Umutoni', phone: '+250 788 301 111', email: 'aline@example.com', loyalty_points: 210, tier: 'SILVER' },
  ];

  const suppliers = [
    { id: 1, name: 'Inyange Industries', contact_person: 'Jean Bosco', phone: '+250 788 200 101', email: 'orders@inyange.example', category: 'Dairy & Beverages' },
  ];

  const handleQuery = async (sql, params = []) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    if (normalized.startsWith('BEGIN') || normalized.startsWith('COMMIT') || normalized.startsWith('ROLLBACK')) {
      return { rows: [] };
    }
    if (normalized.includes('FROM users u') && normalized.includes('LOWER(u.username)')) {
      const user = users.find((u) => u.username.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: user ? [user] : [] };
    }
    if (normalized.startsWith('INSERT INTO user_sessions')) {
      sessions.set(params[1], { user_id: params[0], expires_at: params[2] });
      return { rows: [] };
    }
    if (normalized.includes('FROM user_sessions s')) {
      const session = sessions.get(params[0]);
      if (!session || new Date(session.expires_at).getTime() <= Date.now()) {
        return { rows: [] };
      }
      const user = users.find((u) => u.id === session.user_id);
      if (!user) return { rows: [] };
      const { password_hash: _ph, ...safeUser } = user;
      return { rows: [safeUser] };
    }
    if (normalized.startsWith('DELETE FROM user_sessions')) {
      sessions.delete(params[0]);
      return { rows: [] };
    }
    if (normalized.includes('FROM branches ORDER BY')) {
      return { rows: branches };
    }
    if (normalized.startsWith('SELECT p.id, p.name, p.unit_price')) {
      const prod = products.find((p) => p.id === Number(params[1]));
      return { rows: prod ? [{ id: prod.id, name: prod.name, unit_price: prod.unit_price, stock: prod.quantity }] : [] };
    }
    if (normalized.includes('FROM products p') && normalized.includes('bi.branch_id = $1')) {
      return { rows: products };
    }
    if (normalized.includes('FROM branch_inventory bi') && normalized.includes('bi.quantity <= p.reorder_level') && !normalized.includes('COUNT(*)')) {
      return {
        rows: [
          { branch_id: 1, branch_code: 'BR-KGL-01', branch_name: 'Nyarugenge Main', product_id: 2, sku: 'FM-COF-008', product_name: 'Rwanda Arabica Coffee 250g', category: 'Coffee', quantity: 8, reorder_level: 12 },
        ],
      };
    }
    if (normalized.includes('FROM suppliers ORDER BY')) {
      return { rows: suppliers };
    }
    if (normalized.includes('FROM customers ORDER BY')) {
      return { rows: customers };
    }
    if (normalized.startsWith('SELECT id, full_name, loyalty_points FROM customers')) {
      const cust = customers.find((c) => c.id === Number(params[0]));
      return { rows: cust ? [cust] : [] };
    }
    if (normalized.startsWith('INSERT INTO sales')) {
      return {
        rows: [
          {
            id: 101,
            receipt_number: params[0],
            branch_id: params[1],
            customer_id: params[2],
            subtotal: params[3],
            tax_amount: params[4],
            discount_amount: params[5],
            total_amount: params[6],
            points_earned: params[7],
            points_redeemed: params[8],
            payment_method: params[9],
            created_at: new Date().toISOString(),
          },
        ],
      };
    }
    if (normalized.startsWith('INSERT INTO sale_items') || normalized.startsWith('UPDATE branch_inventory')) {
      return { rows: [] };
    }
    if (normalized.startsWith('UPDATE customers SET loyalty_points')) {
      return { rows: [{ id: params[0], full_name: 'Aline Umutoni', loyalty_points: params[1], tier: params[2] }] };
    }
    if (normalized.includes('COUNT(*)::int AS transactions') && normalized.includes('FROM sales')) {
      return { rows: [{ transactions: 3, subtotal: 27500, tax_amount: 4950, discount_amount: 0, total_revenue: 32450 }] };
    }
    if (normalized.includes('FROM branches b LEFT JOIN sales')) {
      return { rows: branches.map((b) => ({ branch_id: b.id, code: b.code, name: b.name, transactions: 1, revenue: 10816.67 })) };
    }
    if (normalized.includes('FROM sale_items si')) {
      return { rows: [{ sku: 'FM-DRY-001', name: 'Inyange Fresh Milk 1L', units_sold: 5, revenue: 6000 }] };
    }
    if (normalized.includes('low_stock_alerts')) {
      return { rows: [{ low_stock_alerts: 3 }] };
    }

    return { rows: [] };
  };

  return {
    query: jest.fn(handleQuery),
    getClient: jest.fn(async () => ({
      query: jest.fn(handleQuery),
      release: jest.fn(),
    })),
    checkConnection: jest.fn(async () => true),
    closePool: jest.fn(async () => {}),
  };
}

describe('FreshMart REST API (Integration Tests)', () => {
  let db;
  let app;
  let authToken;

  beforeEach(async () => {
    db = createMockDb();
    app = createApp(db);
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    authToken = loginRes.body.token;
  });

  test('GET /api/branches rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/branches');
    expect(res.status).toBe(401);
  });

  test('POST /api/auth/login rejects wrong password with 401', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrongpassword' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/Invalid username or password/i);
  });

  test('GET /api/auth/me returns authenticated user without password hash', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expect(res.body.user.username).toBe('admin');
    expect(res.body.user.password_hash).toBeUndefined();
  });

  test('POST /api/auth/logout revokes active session immediately', async () => {
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${authToken}`);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.status).toBe('logged_out');

    const meAfter = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${authToken}`);
    expect(meAfter.status).toBe(401);
  });

  test('GET /health returns service liveness status', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('freshmart-api');
  });

  test('GET /ready returns ready when database is reachable', async () => {
    const res = await request(app).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
  });

  test('GET /ready returns 503 when database is unreachable', async () => {
    db.checkConnection.mockRejectedValueOnce(new Error('DB down'));
    const res = await request(app).get('/ready');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not_ready');
  });

  test('GET /api/branches lists all three Kigali branches', async () => {
    const res = await request(app)
      .get('/api/branches')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    expect(res.body[0].code).toBe('BR-KGL-01');
  });

  test('GET /api/products?branchId=1 returns products with low_stock flags', async () => {
    const res = await request(app)
      .get('/api/products?branchId=1')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expect(res.body[0].low_stock).toBe(false);
    expect(res.body[1].low_stock).toBe(true);
  });

  test('GET /api/products?branchId=abc rejects invalid branchId', async () => {
    const res = await request(app)
      .get('/api/products?branchId=abc')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(400);
  });

  test('POST /api/sales completes POS checkout transaction and awards loyalty points', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        branch_id: 1,
        customer_id: 1,
        payment_method: 'MOMO',
        points_to_redeem: 10,
        items: [{ product_id: 1, quantity: 3 }],
      });

    expect(res.status).toBe(201);
    expect(res.body.receipt_number).toMatch(/^RCP-/);
    expect(res.body.subtotal).toBe(3600);
    expect(res.body.discount_amount).toBe(500);
    expect(res.body.tax_amount).toBe(558);
    expect(res.body.total_amount).toBe(3658);
    expect(res.body.customer.loyalty_points).toBe(203);
  });

  test('POST /api/sales rejects invalid payment method', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        branch_id: 1,
        payment_method: 'CRYPTO',
        items: [{ product_id: 1, quantity: 1 }],
      });
    expect(res.status).toBe(400);
  });

  test('POST /api/sales returns 409 when stock is insufficient', async () => {
    const res = await request(app)
      .post('/api/sales')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        branch_id: 1,
        payment_method: 'CASH',
        items: [{ product_id: 2, quantity: 99 }],
      });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Insufficient stock/i);
  });

  test('GET /api/reports/daily-sales returns Kigali branch breakdown', async () => {
    const res = await request(app)
      .get('/api/reports/daily-sales?date=2026-12-19')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(200);
    expect(res.body.date).toBe('2026-12-19');
    expect(res.body.summary.total_revenue).toBe(32450);
    expect(res.body.by_branch).toHaveLength(3);
  });

  test('GET /api/reports/daily-sales rejects malformed date', async () => {
    const res = await request(app)
      .get('/api/reports/daily-sales?date=19-12-2026')
      .set('Authorization', `Bearer ${authToken}`);
    expect(res.status).toBe(400);
  });

  test('GET /nonexistent returns 404 JSON', async () => {
    const res = await request(app).get('/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Endpoint not found');
  });
});
