'use client';

import { useEffect, useState } from 'react';

function getSmartSuggestion(r) {
  if (r.views >= 500 && r.cartRate < 0.8) {
    return {
      label: `Low Cart % (${r.cartRate}%)`,
      action: 'Improve main photo, clarify pack size/qty in title, or check price.',
      color: '#B45309',
    };
  }
  if (r.toCart >= 10 && r.abandonRate >= 80) {
    return {
      label: `High Abandon (${r.abandonRate}%)`,
      action: 'Check Price Index (Red?) or enroll in Ozon Promotions to notify cart buyers.',
      color: '#DC2626',
    };
  }
  if (r.views < 300 && (r.cartRate >= 2 || r.orderRate >= 0.5)) {
    return {
      label: 'Hidden Winner',
      action: 'Strong conversion — boost in Ozon Promotions or add Russian SEO keywords.',
      color: '#047857',
    };
  }
  return {
    label: 'Healthy',
    action: 'Keep in stock to protect Ozon search rank.',
    color: '#475569',
  };
}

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
              <th style={{ textAlign: 'left', padding: '10px 12px', whiteSpace: 'nowrap' }}>Product</th>
              <th style={{ textAlign: 'right', padding: '10px 12px', whiteSpace: 'nowrap' }}>Views</th>
              <th style={{ textAlign: 'right', padding: '10px 12px', whiteSpace: 'nowrap' }}>To Cart</th>
              <th style={{ textAlign: 'right', padding: '10px 12px', whiteSpace: 'nowrap' }}>Cart %</th>
              <th style={{ textAlign: 'right', padding: '10px 12px', whiteSpace: 'nowrap' }}>Orders</th>
              <th style={{ textAlign: 'right', padding: '10px 12px', whiteSpace: 'nowrap' }}>Abandon %</th>
              <th style={{ textAlign: 'right', padding: '10px 12px', whiteSpace: 'nowrap' }}>Conv %</th>
              <th style={{ textAlign: 'right', padding: '10px 12px', whiteSpace: 'nowrap' }}>Revenue</th>
              <th style={{ textAlign: 'left', padding: '10px 12px', whiteSpace: 'nowrap' }}>Smart Suggestion</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  Fetching Ozon funnel analytics...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  No analytics data returned for this period.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const tip = getSmartSuggestion(r);
                return (
                <tr key={r.sku} style={{ borderTop: '1px solid #E2E8F0' }}>
                  <td style={{ padding: '10px 12px', maxWidth: 280 }}>
                    <div
                      title={r.name}
                      style={{
                        fontWeight: 600,
                        color: '#0F172A',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {r.name}
                    </div>
                    <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>SKU: {r.sku}</div>
                  </td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.views.toLocaleString()}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.toCart.toLocaleString()}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.cartRate}%</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>{r.orders}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', color: '#B45309', fontWeight: 600 }}>{r.abandonRate}%</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', color: '#047857', fontWeight: 600 }}>{r.orderRate}%</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>${Number(r.revenue || 0).toFixed(2)}</td>
                  <td style={{ padding: '10px 12px', minWidth: 230 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: tip.color }}>{tip.label}</div>
                    <div style={{ fontSize: 11, color: '#475569' }}>{tip.action}</div>
                  </td>
                </tr>
                );
              })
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
