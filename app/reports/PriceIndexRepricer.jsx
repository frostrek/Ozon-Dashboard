'use client';

import { useEffect, useState } from 'react';

const INDEX_BADGE = {
  GREEN: { label: 'Green (Competitive)', bg: '#DCFCE7', color: '#166534' },
  YELLOW: { label: 'Yellow (Moderate)', bg: '#FEF9C3', color: '#854D0E' },
  RED: { label: 'Red (Overpriced)', bg: '#FEE2E2', color: '#991B1B' },
  WITHOUT_INDEX: { label: 'No Index', bg: '#F1F5F9', color: '#475569' },
};

export default function PriceIndexRepricer({ accounts = [] }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id || 'all');
  const [indexFilter, setIndexFilter] = useState('all');
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ total: 0, green: 0, yellow: 0, red: 0, none: 0 });
  const [editedPrices, setEditedPrices] = useState({});
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function loadPrices() {
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(
        `/api/products/price-index?accountId=${encodeURIComponent(accountId)}&indexFilter=${encodeURIComponent(indexFilter)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not load price index.');
      const nextRows = Array.isArray(data?.rows) ? data.rows : [];
      setRows(nextRows);
      if (data?.summary) setSummary(data.summary);
      const initialEdits = {};
      for (const r of nextRows) {
        initialEdits[r.productId] = String(r.suggestedPrice || r.currentPrice);
      }
      setEditedPrices(initialEdits);
      setSelectedIds(new Set());
    } catch (err) {
      setError(err.message || 'Could not load price index.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPrices();
  }, [accountId, indexFilter]);

  function toggleRow(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function applyUpdates() {
    if (selectedIds.size === 0) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const updates = rows
        .filter((r) => selectedIds.has(r.productId))
        .map((r) => ({
          productId: r.productId,
          offerId: r.offerId,
          newPrice: Number(editedPrices[r.productId] ?? r.currentPrice),
          minPrice: r.minPrice,
        }))
        .filter((u) => Number.isFinite(u.newPrice) && u.newPrice > 0);

      const res = await fetch('/api/products/price-index', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, updates }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Price update failed.');
      setMessage(`Updated ${data.updated} product price(s) on Ozon.`);
      await loadPrices();
    } catch (err) {
      setError(err.message || 'Price update failed.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: 14, borderRadius: 12 }}>
          <div style={{ fontSize: 12, color: '#64748B' }}>Checked SKUs</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#0F172A' }}>{summary.total}</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 12, borderColor: '#BBF7D0' }}>
          <div style={{ fontSize: 12, color: '#166534' }}>Green (Competitive)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#15803D' }}>{summary.green}</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 12, borderColor: '#FEF08A' }}>
          <div style={{ fontSize: 12, color: '#854D0E' }}>Yellow (Moderate)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#CA8A04' }}>{summary.yellow}</div>
        </div>
        <div className="card" style={{ padding: 14, borderRadius: 12, borderColor: '#FECACA' }}>
          <div style={{ fontSize: 12, color: '#991B1B' }}>Red (Overpriced)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#DC2626' }}>{summary.red}</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <select
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
          >
            {accounts.map((acc) => (
              <option key={acc.id || acc.name} value={acc.id || acc.name}>
                {acc.name}
              </option>
            ))}
          </select>

          <select
            value={indexFilter}
            onChange={(e) => setIndexFilter(e.target.value)}
            style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
          >
            <option value="all">All Price Indexes</option>
            <option value="RED">Red (Overpriced)</option>
            <option value="YELLOW">Yellow (Moderate)</option>
            <option value="GREEN">Green (Competitive)</option>
            <option value="WITHOUT_INDEX">No Index</option>
          </select>
        </div>

        <button
          type="button"
          disabled={saving || selectedIds.size === 0}
          onClick={applyUpdates}
          className="btn btn-primary"
          style={{ padding: '7px 14px', borderRadius: 8, fontSize: 12.5, fontWeight: 600 }}
        >
          {saving ? 'Updating...' : `Push New Prices (${selectedIds.size})`}
        </button>
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 10, background: '#FEF2F2', color: '#B91C1C', fontSize: 13 }}>
          {error}
        </div>
      )}
      {message && (
        <div style={{ padding: 12, borderRadius: 10, background: '#ECFDF5', color: '#047857', fontSize: 13, fontWeight: 600 }}>
          {message}
        </div>
      )}

      <div className="card" style={{ borderRadius: 14, overflowX: 'auto' }}>
        <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ padding: '10px 12px', width: 36 }}></th>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Product</th>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Price Index</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Your Price</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Competitor Ref</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Min Floor</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Target Price</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  Fetching live Ozon price index...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  No products found for this filter.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const badge = INDEX_BADGE[r.colorIndex] || INDEX_BADGE.WITHOUT_INDEX;
                return (
                  <tr key={r.productId} style={{ borderTop: '1px solid #E2E8F0' }}>
                    <td style={{ padding: '10px 12px' }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(r.productId)}
                        onChange={() => toggleRow(r.productId)}
                      />
                    </td>
                    <td style={{ padding: '10px 12px', maxWidth: 300 }}>
                      <div style={{ fontWeight: 600, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {r.name}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748B' }}>{r.offerId}</div>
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
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>
                      ${r.currentPrice.toFixed(2)}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: '#475569' }}>
                      {r.competitorPrice > 0 ? `$${r.competitorPrice.toFixed(2)}` : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: '#64748B' }}>
                      {r.minPrice > 0 ? `$${r.minPrice.toFixed(2)}` : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editedPrices[r.productId] ?? ''}
                        onChange={(e) =>
                          setEditedPrices((prev) => ({ ...prev, [r.productId]: e.target.value }))
                        }
                        style={{
                          width: 90,
                          padding: '4px 8px',
                          borderRadius: 6,
                          border: '1px solid #CBD5E1',
                          textAlign: 'right',
                          fontSize: 12.5,
                        }}
                      />
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div
        className="card"
        style={{
          padding: '14px 18px',
          borderRadius: 12,
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          fontSize: 13,
          color: '#334155',
        }}
      >
        <div style={{ fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>
          What is Price Index &amp; How to Use It
        </div>
        <p style={{ margin: '0 0 8px', color: '#475569' }}>
          Ozon compares your price against competitors. Products with a <strong>Green</strong> index get higher search ranking and Buy Box priority, while <strong>Red</strong> products lose visibility.
        </p>
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Filter by <strong>Red (Overpriced)</strong> or <strong>Yellow (Moderate)</strong> to find listings losing sales.</li>
          <li>Review the <strong>Competitor Ref</strong> and <strong>Target Price</strong> (automatically kept above your <strong>Min Floor</strong>).</li>
          <li>Tick the products you want to update and click <strong>Push New Prices</strong>.</li>
        </ol>
      </div>
    </div>
  );
}
