const API_BASE = import.meta.env.VITE_API_URL || '/api';
const TOKEN_KEY = 'freshmart_auth_token';

let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors in private contexts
  }
}

async function request(path, options = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/auth/login' && path !== '/auth/logout') {
    setAuthToken(null);
    if (unauthorizedHandler) {
      unauthorizedHandler();
    }
  }
  if (!response.ok) {
    throw new Error(data.error || `Request failed with status ${response.status}`);
  }
  return data;
}

export const api = {
  login: (credentials) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(credentials) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  getMe: () => request('/auth/me'),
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
