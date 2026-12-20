import React, { useState } from 'react';
import { api, setAuthToken } from '../api';

const DEMO_ACCOUNTS = [
  { label: 'Admin', username: 'admin', password: 'admin123' },
  { label: 'Manager', username: 'manager', password: 'manager123' },
  { label: 'Cashier', username: 'cashier', password: 'cashier123' },
];

export default function LoginView({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const result = await api.login({ username, password });
      setAuthToken(result.token);
      onLogin(result.user);
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (acct) => {
    setUsername(acct.username);
    setPassword(acct.password);
    setError('');
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-header">
          <div className="brand-badge login-badge">FM</div>
          <h1>FreshMart Kigali</h1>
          <p>Sign in to manage POS, inventory, suppliers &amp; daily sales</p>
        </div>

        {error && <div className="banner error">{error}</div>}

        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-field">
            <label htmlFor="login-username">Username</label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              required
              placeholder="Enter username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button className="btn login-submit" type="submit" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="demo-box">
          <div className="demo-title">Quick-fill demo staff accounts</div>
          <div className="demo-chips">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.username}
                type="button"
                className="demo-chip"
                onClick={() => fillDemo(acct)}
              >
                {acct.label}
                <span>{acct.username}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
