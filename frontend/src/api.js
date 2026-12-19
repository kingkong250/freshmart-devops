const API_BASE = import.meta.env.VITE_API_URL || '/api';

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed with status ${response.status}`);
  }
  return data;
}

export const api = {
  getBranches: () => request('/branches'),
  getProducts: (branchId) =>
    request(branchId ? `/products?branchId=${branchId}` : '/products'),
  getLowStock: (branchId) =>
    request(branchId ? `/products/low-stock?branchId=${branchId}` : '/products/low-stock'),
  createProduct: (payload) =>
    request('/products', { method: 'POST', body: JSON.stringify(payload) }),
  updateInventory: (productId, payload) =>
    request(`/products/${productId}/inventory`, { method: 'PUT', body: JSON.stringify(payload) }),
  getSuppliers: () => request('/suppliers'),
  getPurchaseOrders: () => request('/suppliers/orders'),
  createPurchaseOrder: (payload) =>
    request('/suppliers/orders', { method: 'POST', body: JSON.stringify(payload) }),
  receivePurchaseOrder: (orderId) =>
    request(`/suppliers/orders/${orderId}/receive`, { method: 'POST' }),
  getCustomers: () => request('/customers'),
  createCustomer: (payload) =>
    request('/customers', { method: 'POST', body: JSON.stringify(payload) }),
  getSales: (branchId) =>
    request(branchId ? `/sales?branchId=${branchId}` : '/sales'),
  checkout: (payload) =>
    request('/sales', { method: 'POST', body: JSON.stringify(payload) }),
  getDailyReport: (date) =>
    request(date ? `/reports/daily-sales?date=${date}` : '/reports/daily-sales'),
};
