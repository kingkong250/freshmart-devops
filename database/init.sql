-- FreshMart Supermarket Management System
-- PostgreSQL Schema & Kigali 3-Branch Seed Data

CREATE TABLE IF NOT EXISTS branches (
    id SERIAL PRIMARY KEY,
    code VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    address VARCHAR(200) NOT NULL,
    phone VARCHAR(30),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS suppliers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    contact_person VARCHAR(100),
    phone VARCHAR(30),
    email VARCHAR(120),
    category VARCHAR(80),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    sku VARCHAR(40) UNIQUE NOT NULL,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(80) NOT NULL,
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    reorder_level INTEGER NOT NULL DEFAULT 15 CHECK (reorder_level >= 0),
    supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS branch_inventory (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (branch_id, product_id)
);

CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    phone VARCHAR(30) UNIQUE NOT NULL,
    email VARCHAR(120),
    loyalty_points INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
    tier VARCHAR(20) NOT NULL DEFAULT 'BRONZE' CHECK (tier IN ('BRONZE', 'SILVER', 'GOLD')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_orders (
    id SERIAL PRIMARY KEY,
    po_number VARCHAR(40) UNIQUE NOT NULL,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ORDERED', 'RECEIVED', 'CANCELLED')),
    total_cost NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    received_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id SERIAL PRIMARY KEY,
    purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_cost NUMERIC(12, 2) NOT NULL CHECK (unit_cost >= 0)
);

CREATE TABLE IF NOT EXISTS sales (
    id SERIAL PRIMARY KEY,
    receipt_number VARCHAR(40) UNIQUE NOT NULL,
    branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    subtotal NUMERIC(14, 2) NOT NULL CHECK (subtotal >= 0),
    tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    total_amount NUMERIC(14, 2) NOT NULL CHECK (total_amount >= 0),
    points_earned INTEGER NOT NULL DEFAULT 0 CHECK (points_earned >= 0),
    points_redeemed INTEGER NOT NULL DEFAULT 0 CHECK (points_redeemed >= 0),
    payment_method VARCHAR(30) NOT NULL DEFAULT 'CASH' CHECK (payment_method IN ('CASH', 'CARD', 'MOMO')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sale_items (
    id SERIAL PRIMARY KEY,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    line_total NUMERIC(14, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(60) UNIQUE NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'CASHIER')),
    branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_sessions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) UNIQUE NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexes for fast reporting & lookups
CREATE INDEX IF NOT EXISTS idx_branch_inventory_branch ON branch_inventory(branch_id);
CREATE INDEX IF NOT EXISTS idx_sales_branch_date ON sales(branch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_po_status ON purchase_orders(status);
CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions(token_hash);

-- Seed: Three FreshMart branches in Kigali
INSERT INTO branches (code, name, address, phone) VALUES
    ('BR-KGL-01', 'Nyarugenge Main', 'KN 2 Ave, Kigali CBD', '+250 788 100 001'),
    ('BR-KGL-02', 'Kimironko Branch', 'KG 11 Ave, Gasabo', '+250 788 100 002'),
    ('BR-KGL-03', 'Kicukiro Branch', 'KK 15 Rd, Kicukiro', '+250 788 100 003')
ON CONFLICT (code) DO NOTHING;

-- Seed: Suppliers
INSERT INTO suppliers (name, contact_person, phone, email, category) VALUES
    ('Inyange Industries', 'Jean Bosco', '+250 788 200 101', 'orders@inyange.example', 'Dairy & Beverages'),
    ('Kigali Agro Foods', 'Alice Mukamana', '+250 788 200 102', 'supply@kigaliagro.example', 'Grains & Staples'),
    ('Rwanda Fresh Produce', 'Eric Ndayisaba', '+250 788 200 103', 'fresh@rwandaproduce.example', 'Fruits & Vegetables'),
    ('Thousand Hills Coffee Co.', 'Claudine Uwimana', '+250 788 200 104', 'sales@thcoffee.example', 'Coffee & Bakery')
ON CONFLICT DO NOTHING;

-- Seed: Products (prices in RWF)
INSERT INTO products (sku, name, category, unit_price, reorder_level, supplier_id) VALUES
    ('FM-DRY-001', 'Inyange Fresh Milk 1L', 'Dairy', 1200.00, 30, 1),
    ('FM-BEV-002', 'Inyange Mineral Water 1.5L', 'Beverages', 700.00, 40, 1),
    ('FM-GRN-003', 'Basmati Rice 2kg', 'Grains', 4800.00, 20, 2),
    ('FM-GRN-004', 'Maize Flour 2kg', 'Grains', 2200.00, 25, 2),
    ('FM-OIL-005', 'Cooking Oil 1L', 'Pantry', 3100.00, 18, 2),
    ('FM-FRT-006', 'Sweet Bananas (1kg)', 'Produce', 900.00, 20, 3),
    ('FM-VEG-007', 'Irish Potatoes (2kg)', 'Produce', 1600.00, 25, 3),
    ('FM-COF-008', 'Rwanda Arabica Coffee 250g', 'Coffee', 5500.00, 12, 4),
    ('FM-BAK-009', 'Wholemeal Bread Loaf', 'Bakery', 1400.00, 15, 4),
    ('FM-DRY-010', 'Natural Yoghurt 500g', 'Dairy', 1800.00, 15, 1)
ON CONFLICT (sku) DO NOTHING;

-- Seed: Inventory across all 3 branches (including a few low-stock items for alerts)
INSERT INTO branch_inventory (branch_id, product_id, quantity)
SELECT b.id, p.id,
    CASE
        WHEN b.code = 'BR-KGL-01' AND p.sku = 'FM-COF-008' THEN 8
        WHEN b.code = 'BR-KGL-02' AND p.sku = 'FM-DRY-001' THEN 12
        WHEN b.code = 'BR-KGL-03' AND p.sku = 'FM-OIL-005' THEN 10
        WHEN b.code = 'BR-KGL-01' THEN 65
        WHEN b.code = 'BR-KGL-02' THEN 48
        ELSE 40
    END
FROM branches b
CROSS JOIN products p
ON CONFLICT (branch_id, product_id) DO NOTHING;

-- Seed: Loyalty customers
INSERT INTO customers (full_name, phone, email, loyalty_points, tier) VALUES
    ('Aline Umutoni', '+250 788 301 111', 'aline@example.com', 620, 'GOLD'),
    ('Patrick Habimana', '+250 788 302 222', 'patrick@example.com', 280, 'SILVER'),
    ('Divine Ishimwe', '+250 788 303 333', 'divine@example.com', 90, 'BRONZE')
ON CONFLICT (phone) DO NOTHING;

-- Seed: Sample historical sales for daily reporting
INSERT INTO sales (receipt_number, branch_id, customer_id, subtotal, tax_amount, discount_amount, total_amount, points_earned, payment_method, created_at)
SELECT 'RCP-SEED-001', b.id, c.id, 11800.00, 2124.00, 0.00, 13924.00, 13, 'MOMO', CURRENT_TIMESTAMP - INTERVAL '1 hour'
FROM branches b, customers c WHERE b.code = 'BR-KGL-01' AND c.phone = '+250 788 301 111'
ON CONFLICT (receipt_number) DO NOTHING;

INSERT INTO sales (receipt_number, branch_id, customer_id, subtotal, tax_amount, discount_amount, total_amount, points_earned, payment_method, created_at)
SELECT 'RCP-SEED-002', b.id, c.id, 8600.00, 1548.00, 0.00, 10148.00, 10, 'CARD', CURRENT_TIMESTAMP - INTERVAL '30 minutes'
FROM branches b, customers c WHERE b.code = 'BR-KGL-02' AND c.phone = '+250 788 302 222'
ON CONFLICT (receipt_number) DO NOTHING;

INSERT INTO sales (receipt_number, branch_id, customer_id, subtotal, tax_amount, discount_amount, total_amount, points_earned, payment_method, created_at)
SELECT 'RCP-SEED-003', b.id, NULL, 7100.00, 1278.00, 0.00, 8378.00, 0, 'CASH', CURRENT_TIMESTAMP - INTERVAL '15 minutes'
FROM branches b WHERE b.code = 'BR-KGL-03'
ON CONFLICT (receipt_number) DO NOTHING;

-- Seed: Sample purchase order
INSERT INTO purchase_orders (po_number, branch_id, supplier_id, status, total_cost)
SELECT 'PO-SEED-001', b.id, s.id, 'ORDERED', 60000.00
FROM branches b, suppliers s WHERE b.code = 'BR-KGL-02' AND s.name = 'Inyange Industries'
ON CONFLICT (po_number) DO NOTHING;

INSERT INTO purchase_order_items (purchase_order_id, product_id, quantity, unit_cost)
SELECT po.id, p.id, 60, 1000.00
FROM purchase_orders po, products p
WHERE po.po_number = 'PO-SEED-001' AND p.sku = 'FM-DRY-001'
  AND NOT EXISTS (
      SELECT 1 FROM purchase_order_items WHERE purchase_order_id = po.id AND product_id = p.id
  );
