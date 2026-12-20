import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api, getAuthToken, setAuthToken, setUnauthorizedHandler } from './api';
import LoginView from './components/LoginView.jsx';

const TABS = [
  { id: 'pos', label: 'Point of Sale (POS)' },
  { id: 'inventory', label: 'Inventory Control' },
  { id: 'suppliers', label: 'Supplier Ordering' },
  { id: 'loyalty', label: 'Customer Loyalty' },
  { id: 'reports', label: 'Daily Sales Reports' },
];

const formatRwf = (amount) =>
  `${Number(amount || 0).toLocaleString('en-RW', { maximumFractionDigits: 0 })} RWF`;

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState('pos');
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState(1);
  const [products, setProducts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [report, setReport] = useState(null);
  const [sales, setSales] = useState([]);
  const [message, setMessage] = useState(null);
  const [loading, setLoading] = useState(false);

  // POS cart state
  const [cart, setCart] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('MOMO');
  const [pointsToRedeem, setPointsToRedeem] = useState(0);

  // Forms
  const [newProduct, setNewProduct] = useState({
    sku: '',
    name: '',
    category: 'Dairy',
    unit_price: '',
    reorder_level: 15,
  });
  const [newCustomer, setNewCustomer] = useState({ full_name: '', phone: '', email: '' });
  const [newPO, setNewPO] = useState({ supplier_id: '', product_id: '', quantity: 20, unit_cost: '' });

  const notify = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage(null), 5000);
  };

  const loadData = useCallback(async (branchId) => {
    setLoading(true);
    try {
      const [b, p, s, po, c, r, sl] = await Promise.all([
        api.getBranches(),
        api.getProducts(branchId),
        api.getSuppliers(),
        api.getPurchaseOrders(),
        api.getCustomers(),
        api.getDailyReport(),
        api.getSales(branchId),
      ]);
      setBranches(b);
      setProducts(p);
      setSuppliers(s);
      setOrders(po);
      setCustomers(c);
      setReport(r);
      setSales(sl);
      if (!newPO.supplier_id && s.length > 0) {
        setNewPO((prev) => ({ ...prev, supplier_id: String(s[0].id) }));
      }
      if (!newPO.product_id && p.length > 0) {
        setNewPO((prev) => ({
          ...prev,
          product_id: String(p[0].id),
          unit_cost: String(Math.round(p[0].unit_price * 0.75)),
        }));
      }
    } catch (err) {
      notify('error', `Failed to load FreshMart data: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const clearSessionState = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setCart([]);
    setSelectedCustomerId('');
    setPointsToRedeem(0);
    setBranches([]);
    setProducts([]);
    setSuppliers([]);
    setOrders([]);
    setCustomers([]);
    setReport(null);
    setSales([]);
    setMessage(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSessionState();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearSessionState]);

  useEffect(() => {
    let active = true;
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return () => {
        active = false;
      };
    }

    api
      .getMe()
      .then((res) => {
        if (!active) return;
        setUser(res.user);
        if (res.user?.branch_id) {
          setSelectedBranchId(res.user.branch_id);
        }
      })
      .catch(() => {
        if (!active) return;
        clearSessionState();
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });

    return () => {
      active = false;
    };
  }, [clearSessionState]);

  useEffect(() => {
    if (!user) return;
    loadData(selectedBranchId);
  }, [user, selectedBranchId, loadData]);

  const handleLogin = (loggedInUser) => {
    setUser(loggedInUser);
    if (loggedInUser?.branch_id) {
      setSelectedBranchId(loggedInUser.branch_id);
    }
    setActiveTab('pos');
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // always clear local session even if server call fails
    } finally {
      clearSessionState();
    }
  };

  const addToCart = (product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.product_id === product.id);
      if (existing) {
        if (existing.quantity >= product.quantity) return prev;
        return prev.map((i) =>
          i.product_id === product.id ? { ...i, quantity: i.quantity + 1 } : i
        );
      }
      if (product.quantity <= 0) return prev;
      return [...prev, { product_id: product.id, name: product.name, unit_price: product.unit_price, quantity: 1 }];
    });
  };

  const updateCartQty = (productId, delta) => {
    setCart((prev) =>
      prev
        .map((i) => (i.product_id === productId ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  };

  const cartTotals = useMemo(() => {
    const subtotal = cart.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
    const selectedCustomer = customers.find((c) => String(c.id) === String(selectedCustomerId));
    const maxPts = selectedCustomer ? selectedCustomer.loyalty_points : 0;
    const redeem = Math.min(Math.max(0, Number(pointsToRedeem || 0)), maxPts);
    const discount = Math.min(redeem * 50, subtotal * 0.5);
    const taxable = Math.max(0, subtotal - discount);
    const vat = taxable * 0.18;
    const total = taxable + vat;
    return { subtotal, discount, vat, total, pointsEarned: Math.floor(taxable / 1000) };
  }, [cart, customers, selectedCustomerId, pointsToRedeem]);

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    try {
      const sale = await api.checkout({
        branch_id: selectedBranchId,
        customer_id: selectedCustomerId ? Number(selectedCustomerId) : null,
        items: cart.map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
        payment_method: paymentMethod,
        points_to_redeem: Number(pointsToRedeem || 0),
      });
      setCart([]);
      setPointsToRedeem(0);
      notify('success', `Sale complete! Receipt ${sale.receipt_number} — Total ${formatRwf(sale.total_amount)}`);
      await loadData(selectedBranchId);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    try {
      await api.createProduct({
        ...newProduct,
        unit_price: Number(newProduct.unit_price),
        reorder_level: Number(newProduct.reorder_level),
      });
      setNewProduct({ sku: '', name: '', category: 'Dairy', unit_price: '', reorder_level: 15 });
      notify('success', 'Product created and initialized across all 3 Kigali branches.');
      await loadData(selectedBranchId);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleRestock = async (productId, adjustment) => {
    try {
      await api.updateInventory(productId, { branch_id: selectedBranchId, adjustment });
      notify('success', `Stock updated by +${adjustment} units.`);
      await loadData(selectedBranchId);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleAddCustomer = async (e) => {
    e.preventDefault();
    try {
      await api.createCustomer(newCustomer);
      setNewCustomer({ full_name: '', phone: '', email: '' });
      notify('success', 'Loyalty customer registered.');
      await loadData(selectedBranchId);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleCreatePO = async (e) => {
    e.preventDefault();
    try {
      await api.createPurchaseOrder({
        branch_id: selectedBranchId,
        supplier_id: Number(newPO.supplier_id),
        items: [
          {
            product_id: Number(newPO.product_id),
            quantity: Number(newPO.quantity),
            unit_cost: Number(newPO.unit_cost),
          },
        ],
      });
      notify('success', 'Purchase order created.');
      await loadData(selectedBranchId);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleReceivePO = async (orderId) => {
    try {
      await api.receivePurchaseOrder(orderId);
      notify('success', 'Purchase order received! Branch inventory has been updated.');
      await loadData(selectedBranchId);
    } catch (err) {
      notify('error', err.message);
    }
  };

  if (authChecking) {
    return (
      <div className="login-page">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <div className="brand-badge login-badge" style={{ margin: '0 auto 12px' }}>FM</div>
          <p className="meta">Checking session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView onLogin={handleLogin} />;
  }

  const activeBranch = branches.find((b) => b.id === selectedBranchId);

  return (
    <div>
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">FM</div>
          <div>
            <h1>FreshMart Kigali</h1>
            <p>
              Supermarket Management System • {activeBranch ? `${activeBranch.name} (${activeBranch.code})` : 'Loading branches...'}
            </p>
          </div>
        </div>
        <div className="topbar-actions">
          <div className="branch-picker">
            <label htmlFor="branch-select">Active Branch:</label>
            <select
              id="branch-select"
              value={selectedBranchId}
              onChange={(e) => {
                setSelectedBranchId(Number(e.target.value));
                setCart([]);
              }}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
          <div className="user-menu">
            <div className="user-info">
              <strong>{user.full_name}</strong>
              <span className="role-pill">{user.role}</span>
            </div>
            <button type="button" className="btn-logout" onClick={handleLogout}>
              Logout
            </button>
          </div>
        </div>
      </header>

      <nav className="tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main className="container">
        {message && <div className={`banner ${message.type}`}>{message.text}</div>}

        {report && (
          <div className="kpi-grid">
            <div className="card">
              <div className="kpi-label">Today&apos;s Revenue (All 3 Branches)</div>
              <div className="kpi-value">{formatRwf(report.summary.total_revenue)}</div>
            </div>
            <div className="card">
              <div className="kpi-label">Today&apos;s Transactions</div>
              <div className="kpi-value">{report.summary.transactions}</div>
            </div>
            <div className="card">
              <div className="kpi-label">Low-Stock Alerts</div>
              <div className="kpi-value">{report.summary.low_stock_alerts}</div>
            </div>
            <div className="card">
              <div className="kpi-label">Loyalty Members</div>
              <div className="kpi-value">{customers.length}</div>
            </div>
          </div>
        )}

        {activeTab === 'pos' && (
          <div className="grid-2">
            <section className="card">
              <h3 className="section-title">Products — {activeBranch?.name}</h3>
              {loading && products.length === 0 ? (
                <p className="meta">Loading products...</p>
              ) : (
                <div className="product-grid">
                  {products.map((p) => (
                    <div key={p.id} className="product-card">
                      <div>
                        <span className={`badge ${p.low_stock ? 'warn' : 'ok'}`}>
                          {p.quantity} in stock
                        </span>
                        <h4 style={{ marginTop: 6 }}>{p.name}</h4>
                        <div className="meta">{p.sku} • {p.category}</div>
                      </div>
                      <div>
                        <div className="price">{formatRwf(p.unit_price)}</div>
                        <button
                          className="btn sm"
                          style={{ marginTop: 8, width: '100%' }}
                          disabled={p.quantity <= 0}
                          onClick={() => addToCart(p)}
                        >
                          Add to Cart
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card">
              <h3 className="section-title">Checkout Cart</h3>
              <div className="form-row">
                <select value={selectedCustomerId} onChange={(e) => setSelectedCustomerId(e.target.value)}>
                  <option value="">Walk-in Customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} ({c.loyalty_points} pts • {c.tier})
                    </option>
                  ))}
                </select>
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  <option value="MOMO">MTN MoMo</option>
                  <option value="CARD">Card</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>

              {selectedCustomerId && (
                <div className="form-row">
                  <input
                    type="number"
                    min="0"
                    placeholder="Points to redeem (1 pt = 50 RWF)"
                    value={pointsToRedeem}
                    onChange={(e) => setPointsToRedeem(e.target.value)}
                  />
                </div>
              )}

              {cart.length === 0 ? (
                <p className="meta">No items in cart yet. Click a product to add it.</p>
              ) : (
                <>
                  {cart.map((item) => (
                    <div key={item.product_id} className="cart-item">
                      <div>
                        <strong>{item.name}</strong>
                        <div className="meta">{formatRwf(item.unit_price)} each</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button className="btn secondary sm" onClick={() => updateCartQty(item.product_id, -1)}>-</button>
                        <span>{item.quantity}</span>
                        <button className="btn secondary sm" onClick={() => updateCartQty(item.product_id, 1)}>+</button>
                      </div>
                    </div>
                  ))}
                  <div style={{ marginTop: 12 }}>
                    <div className="summary-line"><span>Subtotal</span><span>{formatRwf(cartTotals.subtotal)}</span></div>
                    <div className="summary-line"><span>Loyalty Discount</span><span>-{formatRwf(cartTotals.discount)}</span></div>
                    <div className="summary-line"><span>VAT (18%)</span><span>{formatRwf(cartTotals.vat)}</span></div>
                    <div className="summary-line total"><span>Total</span><span>{formatRwf(cartTotals.total)}</span></div>
                    {selectedCustomerId && (
                      <div className="meta" style={{ marginTop: 6 }}>
                        Customer earns +{cartTotals.pointsEarned} loyalty points
                      </div>
                    )}
                  </div>
                  <button className="btn" style={{ width: '100%', marginTop: 14 }} onClick={handleCheckout}>
                    Complete Sale
                  </button>
                </>
              )}
            </section>
          </div>
        )}

        {activeTab === 'inventory' && (
          <div className="card">
            <h3 className="section-title">Add New Product</h3>
            <form className="form-row" onSubmit={handleAddProduct}>
              <input required placeholder="SKU (e.g. FM-TEA-011)" value={newProduct.sku} onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value })} />
              <input required placeholder="Product Name" value={newProduct.name} onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })} />
              <input required placeholder="Category" value={newProduct.category} onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })} />
              <input required type="number" min="0" placeholder="Price (RWF)" value={newProduct.unit_price} onChange={(e) => setNewProduct({ ...newProduct, unit_price: e.target.value })} />
              <button className="btn" type="submit">Add Product</button>
            </form>

            <h3 className="section-title" style={{ marginTop: 18 }}>Stock Levels — {activeBranch?.name}</h3>
            <table>
              <thead>
                <tr>
                  <th>SKU</th><th>Product</th><th>Category</th><th>Price</th><th>Stock</th><th>Reorder</th><th>Status</th><th>Quick Restock</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id}>
                    <td>{p.sku}</td>
                    <td>{p.name}</td>
                    <td>{p.category}</td>
                    <td>{formatRwf(p.unit_price)}</td>
                    <td><strong>{p.quantity}</strong></td>
                    <td>{p.reorder_level}</td>
                    <td><span className={`badge ${p.low_stock ? 'warn' : 'ok'}`}>{p.low_stock ? 'LOW STOCK' : 'OK'}</span></td>
                    <td><button className="btn secondary sm" onClick={() => handleRestock(p.id, 20)}>+20</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'suppliers' && (
          <div className="grid-2">
            <div className="card">
              <h3 className="section-title">Purchase Orders</h3>
              <form className="form-row" onSubmit={handleCreatePO}>
                <select value={newPO.supplier_id} onChange={(e) => setNewPO({ ...newPO, supplier_id: e.target.value })}>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <select value={newPO.product_id} onChange={(e) => setNewPO({ ...newPO, product_id: e.target.value })}>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <input type="number" min="1" value={newPO.quantity} onChange={(e) => setNewPO({ ...newPO, quantity: e.target.value })} placeholder="Qty" />
                <input type="number" min="0" value={newPO.unit_cost} onChange={(e) => setNewPO({ ...newPO, unit_cost: e.target.value })} placeholder="Unit Cost" />
                <button className="btn" type="submit">Create PO</button>
              </form>
              <table>
                <thead>
                  <tr><th>PO #</th><th>Branch</th><th>Supplier</th><th>Total</th><th>Status</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {orders.map((po) => (
                    <tr key={po.id}>
                      <td>{po.po_number}</td>
                      <td>{po.branch_name}</td>
                      <td>{po.supplier_name}</td>
                      <td>{formatRwf(po.total_cost)}</td>
                      <td><span className={`badge ${po.status === 'RECEIVED' ? 'ok' : 'warn'}`}>{po.status}</span></td>
                      <td>
                        {po.status !== 'RECEIVED' && (
                          <button className="btn sm" onClick={() => handleReceivePO(po.id)}>Receive</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card">
              <h3 className="section-title">Approved Suppliers</h3>
              <table>
                <thead><tr><th>Supplier</th><th>Category</th><th>Phone</th></tr></thead>
                <tbody>
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong><div className="meta">{s.contact_person}</div></td>
                      <td>{s.category}</td>
                      <td>{s.phone}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'loyalty' && (
          <div className="card">
            <h3 className="section-title">Register Loyalty Customer</h3>
            <form className="form-row" onSubmit={handleAddCustomer}>
              <input required placeholder="Full Name" value={newCustomer.full_name} onChange={(e) => setNewCustomer({ ...newCustomer, full_name: e.target.value })} />
              <input required placeholder="Phone (+250 ...)" value={newCustomer.phone} onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })} />
              <input type="email" placeholder="Email (optional)" value={newCustomer.email} onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })} />
              <button className="btn" type="submit">Register</button>
            </form>
            <table>
              <thead><tr><th>Customer</th><th>Phone</th><th>Email</th><th>Points</th><th>Tier</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.full_name}</strong></td>
                    <td>{c.phone}</td>
                    <td>{c.email || '—'}</td>
                    <td>{c.loyalty_points}</td>
                    <td><span className={`badge ${c.tier.toLowerCase()}`}>{c.tier}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeTab === 'reports' && report && (
          <div className="grid-2">
            <div className="card">
              <h3 className="section-title">Daily Revenue by Kigali Branch ({report.date})</h3>
              <table>
                <thead><tr><th>Branch</th><th>Code</th><th>Transactions</th><th>Revenue</th></tr></thead>
                <tbody>
                  {report.by_branch.map((b) => (
                    <tr key={b.branch_id}>
                      <td><strong>{b.name}</strong></td>
                      <td>{b.code}</td>
                      <td>{b.transactions}</td>
                      <td>{formatRwf(b.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h3 className="section-title" style={{ marginTop: 20 }}>Recent Receipts ({activeBranch?.name})</h3>
              <table>
                <thead><tr><th>Receipt</th><th>Customer</th><th>Method</th><th>Total</th></tr></thead>
                <tbody>
                  {sales.map((s) => (
                    <tr key={s.id}>
                      <td>{s.receipt_number}</td>
                      <td>{s.customer_name || 'Walk-in'}</td>
                      <td>{s.payment_method}</td>
                      <td>{formatRwf(s.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="card">
              <h3 className="section-title">Top-Selling Products Today</h3>
              {report.top_products.length === 0 ? (
                <p className="meta">Complete a POS sale to populate top-selling products.</p>
              ) : (
                <table>
                  <thead><tr><th>Product</th><th>Units</th><th>Revenue</th></tr></thead>
                  <tbody>
                    {report.top_products.map((p) => (
                      <tr key={p.sku}>
                        <td>{p.name}</td>
                        <td>{p.units_sold}</td>
                        <td>{formatRwf(p.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
