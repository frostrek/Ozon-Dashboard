'use client';

import { useEffect, useState } from 'react';

export default function ReviewsAndQuestionsPage() {
  const [type, setType] = useState('questions');
  const [items, setItems] = useState([]);
  const [replies, setReplies] = useState({});
  const [loading, setLoading] = useState(true);
  const [sendingId, setSendingId] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function loadItems() {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/reviews?type=${type}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not load items.');
      setItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      setError(err.message || 'Could not load items.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadItems();
  }, [type]);

  async function sendReply(item) {
    const text = String(replies[item.id] || '').trim();
    if (!text) return;
    setSendingId(item.id);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type,
          id: item.id,
          sku: item.sku,
          text,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Reply failed.');
      setMessage('Reply sent to Ozon.');
      setReplies((prev) => ({ ...prev, [item.id]: '' }));
      await loadItems();
    } catch (err) {
      setError(err.message || 'Reply failed.');
    } finally {
      setSendingId('');
    }
  }

  return (
    <div style={{ padding: 24, maxWidth: 1100 }}>
      <h1 style={{ margin: '0 0 6px', fontSize: 22 }}>Buyer Questions &amp; Reviews Hub</h1>
      <p style={{ margin: '0 0 16px', fontSize: 13, color: '#64748B' }}>
        Reply to unanswered buyer questions and reviews on Ozon.
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          onClick={() => setType('questions')}
          style={{
            padding: '8px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            border: type === 'questions' ? '1px solid #047857' : '1px solid #CBD5E1',
            background: type === 'questions' ? '#047857' : '#FFFFFF',
            color: type === 'questions' ? '#FFFFFF' : '#334155',
          }}
        >
          Unanswered Questions
        </button>
        <button
          type="button"
          onClick={() => setType('reviews')}
          style={{
            padding: '8px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            border: type === 'reviews' ? '1px solid #047857' : '1px solid #CBD5E1',
            background: type === 'reviews' ? '#047857' : '#FFFFFF',
            color: type === 'reviews' ? '#FFFFFF' : '#334155',
          }}
        >
          Unprocessed Reviews
        </button>
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 10, background: '#FEF2F2', color: '#B91C1C', fontSize: 13, marginBottom: 12 }}>
          {error}
        </div>
      )}
      {message && (
        <div style={{ padding: 12, borderRadius: 10, background: '#ECFDF5', color: '#047857', fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
          {message}
        </div>
      )}

      {loading ? (
        <div className="card" style={{ padding: 24, textAlign: 'center', color: '#64748B', borderRadius: 14 }}>
          Loading {type}...
        </div>
      ) : items.length === 0 ? (
        <div className="card" style={{ padding: 24, textAlign: 'center', color: '#64748B', borderRadius: 14 }}>
          No pending {type} found.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map((item) => (
            <div key={item.id} className="card" style={{ padding: 16, borderRadius: 14 }}>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>
                SKU: {item.sku || '—'} {item.rating ? `· Rating: ${item.rating}/5` : ''}
              </div>
              <div style={{ fontSize: 14, color: '#0F172A', marginBottom: 10 }}>{item.text}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  value={replies[item.id] || ''}
                  onChange={(e) => setReplies((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  placeholder="Write your reply..."
                  style={{ flex: 1, padding: '8px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
                />
                <button
                  type="button"
                  disabled={sendingId === item.id || !String(replies[item.id] || '').trim()}
                  onClick={() => sendReply(item)}
                  className="btn btn-primary"
                  style={{ padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 600 }}
                >
                  {sendingId === item.id ? 'Sending...' : 'Reply'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
