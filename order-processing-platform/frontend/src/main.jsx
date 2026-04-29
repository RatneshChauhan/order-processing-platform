import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Client } from '@stomp/stompjs';
import './styles.css';

const ORDER_API_URL = import.meta.env.VITE_ORDER_API_URL || 'http://localhost:8080';
const NOTIFICATION_WS_URL = import.meta.env.VITE_NOTIFICATION_WS_URL || 'ws://localhost:8081/ws';

function loadSavedAuth() {
  try {
    const savedAuth = localStorage.getItem('order-platform-auth');
    return savedAuth ? JSON.parse(savedAuth) : null;
  } catch {
    localStorage.removeItem('order-platform-auth');
    return null;
  }
}

function App() {
  const [auth, setAuth] = useState(loadSavedAuth);
  const [loginForm, setLoginForm] = useState({
    username: 'admin',
    password: 'admin123',
    tenantId: 'tenant-a',
  });
  const [form, setForm] = useState({
    customerName: '',
    itemName: '',
    quantity: 1,
  });
  const [createdOrder, setCreatedOrder] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [connectionStatus, setConnectionStatus] = useState('Connecting');
  const [error, setError] = useState('');
  const [loginError, setLoginError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const stompClient = useMemo(() => {
    return new Client({
      brokerURL: NOTIFICATION_WS_URL,
      reconnectDelay: 3000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
    });
  }, []);

  useEffect(() => {
    if (!auth) {
      setConnectionStatus('Disconnected');
      stompClient.deactivate();
      return undefined;
    }

    stompClient.onConnect = () => {
      setConnectionStatus('Connected');
      stompClient.subscribe('/topic/order-status', (message) => {
        const event = JSON.parse(message.body);
        setUpdates((current) => [event, ...current].slice(0, 20));
      });
    };

    stompClient.onDisconnect = () => setConnectionStatus('Disconnected');
    stompClient.onStompError = () => setConnectionStatus('Connection error');
    stompClient.onWebSocketClose = () => setConnectionStatus('Reconnecting');

    stompClient.activate();
    return () => stompClient.deactivate();
  }, [auth, stompClient]);

  function updateLoginField(event) {
    const { name, value } = event.target;
    setLoginForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: name === 'quantity' ? Number(value) : value,
    }));
  }

  async function submitLogin(event) {
    event.preventDefault();
    setLoggingIn(true);
    setLoginError('');

    try {
      const response = await fetch(`${ORDER_API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm),
      });

      if (!response.ok) {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.detail || 'Login failed');
      }

      const loginResponse = await response.json();
      localStorage.setItem('order-platform-auth', JSON.stringify(loginResponse));
      setAuth(loginResponse);
    } catch (requestError) {
      setLoginError(requestError.message);
    } finally {
      setLoggingIn(false);
    }
  }

  function logout() {
    localStorage.removeItem('order-platform-auth');
    setAuth(null);
    setCreatedOrder(null);
    setUpdates([]);
    setError('');
  }

  async function submitOrder(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const response = await fetch(`${ORDER_API_URL}/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.token}`,
        },
        body: JSON.stringify(form),
      });

      if (!response.ok) {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.detail || 'Failed to create order');
      }

      const order = await response.json();
      setCreatedOrder(order);
      setForm({ customerName: '', itemName: '', quantity: 1 });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!auth) {
    return (
      <main className="app-shell login-shell">
        <form className="panel login-panel" onSubmit={submitLogin}>
          <div>
            <p className="eyebrow">Order Processing Platform</p>
            <h1>Login</h1>
          </div>
          <label>
            Username
            <input
              name="username"
              value={loginForm.username}
              onChange={updateLoginField}
              required
            />
          </label>
          <label>
            Password
            <span className="password-field">
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                value={loginForm.password}
                onChange={updateLoginField}
                required
              />
              <button
                className="icon-button"
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M2 2l20 20" />
                    <path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-3 4.4" />
                    <path d="M14.1 14.1A3 3 0 0 1 9.9 9.9" />
                    <path d="M6.6 6.6C3.5 8.7 2 12 2 12s3 8 10 8c1.9 0 3.5-.6 4.9-1.4" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </span>
          </label>
          <label>
            Tenant
            <select name="tenantId" value={loginForm.tenantId} onChange={updateLoginField}>
              <option value="tenant-a">tenant-a</option>
              <option value="tenant-b">tenant-b</option>
            </select>
          </label>
          <button type="submit" disabled={loggingIn}>
            {loggingIn ? 'Logging in...' : 'Login'}
          </button>
          {loginError && <p className="error">{loginError}</p>}
        </form>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <section className="toolbar">
        <div>
          <p className="eyebrow">Order Processing Platform</p>
          <h1>Create and track orders</h1>
        </div>
        <div className="toolbar-actions">
          <div className="user-summary">
            <strong>{auth.username}</strong>
            <span>{auth.tenantId}</span>
          </div>
          <span className={`status-pill ${connectionStatus.toLowerCase().replace(' ', '-')}`}>
            {connectionStatus}
          </span>
          <button className="secondary-button" type="button" onClick={logout}>
            Logout
          </button>
        </div>
      </section>

      <section className="workspace">
        <form className="panel order-form" onSubmit={submitOrder}>
          <h2>New order</h2>
          <label>
            Customer name
            <input
              name="customerName"
              value={form.customerName}
              onChange={updateField}
              maxLength="100"
              required
            />
          </label>
          <label>
            Item name
            <input
              name="itemName"
              value={form.itemName}
              onChange={updateField}
              maxLength="100"
              required
            />
          </label>
          <label>
            Quantity
            <input
              name="quantity"
              type="number"
              min="1"
              value={form.quantity}
              onChange={updateField}
              required
            />
          </label>
          <button type="submit" disabled={submitting}>
            {submitting ? 'Creating...' : 'Create order'}
          </button>
          {error && <p className="error">{error}</p>}
        </form>

        <section className="panel order-summary">
          <h2>Latest created order</h2>
          {createdOrder ? (
            <dl>
              <div>
                <dt>Order ID</dt>
                <dd>{createdOrder.id}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{createdOrder.status}</dd>
              </div>
              <div>
                <dt>Tenant</dt>
                <dd>{createdOrder.tenantId}</dd>
              </div>
              <div>
                <dt>Item</dt>
                <dd>{createdOrder.itemName}</dd>
              </div>
            </dl>
          ) : (
            <p className="empty-state">No orders created yet.</p>
          )}
        </section>
      </section>

      <section className="panel updates-panel">
        <div className="panel-heading">
          <h2>Real-time status updates</h2>
          <span>{updates.length} received</span>
        </div>
        {updates.length > 0 ? (
          <ul className="updates-list">
            {updates.map((update, index) => (
              <li key={`${update.orderId}-${update.occurredAt}-${index}`}>
                <div>
                  <strong>{update.status}</strong>
                  <span>{update.itemName} x {update.quantity}</span>
                </div>
                <code>{update.orderId}</code>
                <time>{new Date(update.occurredAt).toLocaleString()}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">Create an order to see live events arrive here.</p>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
