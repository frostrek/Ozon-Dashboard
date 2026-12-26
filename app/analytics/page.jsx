'use client';

import { useEffect, useState } from 'react';

export default function FunnelAnalyticsPage() {
  const [accountId, setAccountId] = useState('all');
  const [accounts, setAccounts] = useState([]);
  const [activeAccountName, setActiveAccountName] = useState('');
  const [days, setDays] = useState(14);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    fetch(`/api/analytics/funnel?accountId=${encodeURIComponent(accountId)}&days=${days}&page=${page}`, {
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.error) throw new Error(data.error);
        setRows(Array.isArray(data?.rows) ? data.rows : []);
        if (Array.isArray(data?.accounts)) setAccounts(data.accounts);
        if (data?.account?.name) setActiveAccountName(data.account.name);
        setHasMore(Boolean(data?.hasMore));
      })
      .catch((err) => setError(err.message || 'Could not load Ozon analytics.'))
      .finally(() => setLoading(false));
  }, [accountId, days, page]);

  return (
    <div style={{ padding: 24, maxWidth: 1200 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: '0 0 4px', fontSize: 22 }}>
            Ozon Funnel Analytics {activeAccountName ? `— ${activeAccountName}` : ''}
          </h1>
          <p style={{ margin: 0, fontSize: 13, color: '#64748B' }}>
            Views → Add to Cart → Orders &amp; Cart Abandonment by SKU.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {accounts.length > 0 && (
            <select
              value={accountId === 'all' ? (accounts[0]?.id || 'all') : accountId}
              onChange={(e) => {
                setAccountId(e.target.value);
                setPage(1);
              }}
              style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
          <select
            value={days}
            onChange={(e) => {
              setDays(Number(e.target.value));
              setPage(1);
            }}
            style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
          >
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </div>
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 10, background: '#FEF2F2', color: '#B91C1C', fontSize: 13, marginBottom: 14 }}>
          {error}
        </div>
      )}

      <div className="card" style={{ borderRadius: 14, overflowX: 'auto' }}>
        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Product</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Views</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>To Cart</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Cart %</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Orders</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Abandon %</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Conv %</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Revenue</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  Fetching Ozon funnel analytics...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  No analytics data returned for this period.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.sku} style={{ borderTop: '1px solid #E2E8F0' }}>
                  <td style={{ padding: '10px 12px', maxWidth: 320 }}>
                    <div style={{ fontWeight: 600, color: '#0F172A' }}>{r.name}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>SKU: {r.sku}</div>
                  </td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.views.toLocaleString()}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.toCart.toLocaleString()}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.cartRate}%</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>{r.orders}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', color: '#B45309', fontWeight: 600 }}>{r.abandonRate}%</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', color: '#047857', fontWeight: 600 }}>{r.orderRate}%</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>${Number(r.revenue || 0).toFixed(2)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 }}>
        <span style={{ fontSize: 12.5, color: '#64748B' }}>Page {page}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: page <= 1 || loading ? '#94A3B8' : '#0F172A',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: page <= 1 || loading ? 'not-allowed' : 'pointer',
            }}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={!hasMore || loading}
            onClick={() => setPage((p) => p + 1)}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: !hasMore || loading ? '#94A3B8' : '#0F172A',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: !hasMore || loading ? 'not-allowed' : 'pointer',
            }}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
