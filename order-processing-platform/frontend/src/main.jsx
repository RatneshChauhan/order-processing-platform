import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Client } from '@stomp/stompjs';
import './styles.css';

const ORDER_API_URL = import.meta.env.VITE_ORDER_API_URL || 'http://localhost:8080';
const NOTIFICATION_WS_URL = import.meta.env.VITE_NOTIFICATION_WS_URL || 'ws://localhost:8081/ws';

function App() {
  const [form, setForm] = useState({
    customerName: '',
    itemName: '',
    quantity: 1,
  });
  const [createdOrder, setCreatedOrder] = useState(null);
  const [updates, setUpdates] = useState([]);
  const [connectionStatus, setConnectionStatus] = useState('Connecting');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const stompClient = useMemo(() => {
    return new Client({
      brokerURL: NOTIFICATION_WS_URL,
      reconnectDelay: 3000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
    });
  }, []);

  useEffect(() => {
    stompClient.onConnect = () => {
      setConnectionStatus('Stomp Client Connected');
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
  }, [stompClient]);

  function updateField(event) {
    const { name, value } = event.target;
    setForm((current) => ({
      ...current,
      [name]: name === 'quantity' ? Number(value) : value,
    }));
  }

  async function submitOrder(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const response = await fetch(`${ORDER_API_URL}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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

  return (
    <main className="app-shell">
      <section className="toolbar">
        <div>
          <p className="eyebrow">Order Processing Platform</p>
          <h1>Create and track orders</h1>
        </div>
        <span className={`status-pill ${connectionStatus.toLowerCase().replace(' ', '-')}`}>
          {connectionStatus}
        </span>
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
