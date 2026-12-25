'use client';

import { useEffect, useState } from 'react';

const URGENCY_BADGE = {
  out_of_stock: { label: 'Out of Stock', bg: '#FEE2E2', color: '#991B1B' },
  critical: { label: 'Critical (≤7d)', bg: '#FFEDD5', color: '#9A3412' },
  low: { label: 'Low (≤14d)', bg: '#FEF9C3', color: '#854D0E' },
  healthy: { label: 'Healthy', bg: '#DCFCE7', color: '#166534' },
};

const radarCache = new Map();

function getIssueAndSolution(r) {
  const target30d = Math.max(1, Math.ceil((r.dailyVelocity || 0) * 30));
  const needed = Math.max(1, target30d - (r.stock || 0));
  if (r.urgency === 'out_of_stock') {
    return {
      issue: 'Out of stock — losing Ozon search rank',
      solution: `Restock ${target30d} units (30d supply)`,
    };
  }
  if (r.urgency === 'critical') {
    return {
      issue: `Only ${r.daysLeft}d of stock left`,
      solution: `Urgent: restock ${needed} units`,
    };
  }
  if (r.urgency === 'low') {
    return {
      issue: `Running low (${r.daysLeft}d left)`,
      solution: `Plan restock of ${needed} units`,
    };
  }
  return {
    issue: 'No stock issue',
    solution: 'Maintain current stock',
  };
}

export default function RestockRadar({ accounts = [] }) {
  const [days, setDays] = useState(30);
  const [account, setAccount] = useState('all');
  const [urgency, setUrgency] = useState('all');
  const initialCached = radarCache.get('30:all:all');
  const [loading, setLoading] = useState(!initialCached);
  const [error, setError] = useState('');
  const [rows, setRows] = useState(initialCached?.rows || []);
  const [summary, setSummary] = useState(
    initialCached?.summary || {
      totalWinners: 0,
      outOfStock: 0,
      critical: 0,
      low: 0,
      totalRevenue: 0,
    }
  );

  useEffect(() => {
    let active = true;
    const cacheKey = `${days}:${account}:${urgency}`;
    const cached = radarCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 60000) {
      setRows(cached.rows);
      setSummary(cached.summary);
      setLoading(false);
      return () => {
        active = false;
      };
    }

    setLoading(true);
    setError('');
    fetch(
      `/api/products/restock-radar?days=${days}&account=${encodeURIComponent(account)}&urgency=${encodeURIComponent(urgency)}`,
      { cache: 'no-store' }
    )
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data?.error) throw new Error(data.error);
        const nextRows = Array.isArray(data?.rows) ? data.rows : [];
        const nextSummary = data?.summary || summary;
        radarCache.set(cacheKey, { ts: Date.now(), rows: nextRows, summary: nextSummary });
        setRows(nextRows);
        if (data?.summary) setSummary(data.summary);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load Restock Radar.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [days, account, urgency]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14, borderRadius: 12 }}>
          <div style={{ fontSize: 12, color: '#64748B' }}>Top Sellers ({days}d)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#0F172A' }}>{summary.totalWinners}</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 12, borderColor: '#FECACA' }}>
          <div style={{ fontSize: 12, color: '#991B1B' }}>Out of Stock Winners</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#DC2626' }}>{summary.outOfStock}</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 12, borderColor: '#FED7AA' }}>
          <div style={{ fontSize: 12, color: '#9A3412' }}>Critical (≤7 days left)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#EA580C' }}>{summary.critical}</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 12 }}>
          <div style={{ fontSize: 12, color: '#64748B' }}>Revenue ({days}d)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#047857' }}>
            ${Number(summary.totalRevenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
        >
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
        </select>

        <select
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
        >
          <option value="all">All accounts</option>
          {accounts.map((acc) => (
            <option key={acc.id || acc.name} value={acc.id || acc.name}>
              {acc.name}
            </option>
          ))}
        </select>

        <select
          value={urgency}
          onChange={(e) => setUrgency(e.target.value)}
          style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
        >
          <option value="all">All urgency levels</option>
          <option value="out_of_stock">Out of Stock only</option>
          <option value="critical">Critical (≤7 days)</option>
          <option value="low">Low (≤14 days)</option>
          <option value="healthy">Healthy</option>
        </select>
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 10, background: '#FEF2F2', color: '#B91C1C', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="card" style={{ borderRadius: 14, overflowX: 'auto' }}>
        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Product</th>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Account</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Units Sold</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Velocity / Day</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Stock</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Days Left</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Revenue</th>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Status</th>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Issue &amp; Solution</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  Analyzing order velocity and stock levels...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  No matching products found for this filter.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const badge = URGENCY_BADGE[r.urgency] || URGENCY_BADGE.healthy;
                const { issue, solution } = getIssueAndSolution(r);
                return (
                  <tr key={`${r.accountId}-${r.offerId}`} style={{ borderTop: '1px solid #E2E8F0' }}>
                    <td style={{ padding: '10px 12px', maxWidth: 320 }}>
                      <div style={{ fontWeight: 600, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.title}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748B' }}>{r.offerId}</div>
                    </td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{r.accountName}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>{r.unitsSold}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.dailyVelocity}/day</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>{r.stock}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                      {r.daysLeft >= 999 ? '999+' : `${r.daysLeft}d`}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                      ${Number(r.revenue || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          whiteSpace: 'nowrap',
                          padding: '3px 9px',
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          background: badge.bg,
                          color: badge.color,
                        }}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px', minWidth: 210 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: r.urgency === 'healthy' ? '#64748B' : '#991B1B' }}>
                        {issue}
                      </div>
                      <div style={{ fontSize: 11, color: '#047857', fontWeight: 600 }}>
                        → {solution}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
