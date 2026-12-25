'use client';

import { useEffect, useState } from 'react';

export default function OzonPromotions({ accounts = [] }) {
  const [accountId, setAccountId] = useState(accounts[0]?.id || 'all');
  const [actions, setActions] = useState([]);
  const [selectedAction, setSelectedAction] = useState(null);
  const [products, setProducts] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [loadingActions, setLoadingActions] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoadingActions(true);
    setError('');
    setSelectedAction(null);
    setProducts([]);
    fetch(`/api/products/promotions?accountId=${encodeURIComponent(accountId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data?.error) throw new Error(data.error);
        setActions(Array.isArray(data?.actions) ? data.actions : []);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load Ozon promotions.');
      })
      .finally(() => {
        if (active) setLoadingActions(false);
      });
    return () => {
      active = false;
    };
  }, [accountId]);

  async function openAction(action) {
    setSelectedAction(action);
    setLoadingProducts(true);
    setError('');
    setMessage('');
    setSelectedIds(new Set());
    try {
      const res = await fetch(
        `/api/products/promotions?accountId=${encodeURIComponent(accountId)}&actionId=${action.id}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not load eligible products.');
      setProducts(Array.isArray(data?.products) ? data.products : []);
    } catch (err) {
      setError(err.message || 'Could not load eligible products.');
    } finally {
      setLoadingProducts(false);
    }
  }

  function toggleProduct(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function enrollSelected() {
    if (!selectedAction || selectedIds.size === 0) return;
    setEnrolling(true);
    setError('');
    setMessage('');
    try {
      const chosen = products
        .filter((p) => selectedIds.has(p.productId))
        .map((p) => ({
          productId: p.productId,
          actionPrice: p.maxActionPrice,
          stock: p.stock,
        }));
      const res = await fetch('/api/products/promotions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId,
          actionId: selectedAction.id,
          products: chosen,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Enrollment failed.');
      const addedCount = Array.isArray(data?.productIds) ? data.productIds.length : chosen.length;
      const rejectedCount = Array.isArray(data?.rejected) ? data.rejected.length : 0;
      setMessage(`Enrolled ${addedCount} product(s) into "${selectedAction.title}"${rejectedCount ? ` (${rejectedCount} rejected by Ozon)` : ''}.`);
      setSelectedIds(new Set());
    } catch (err) {
      setError(err.message || 'Could not enroll products.');
    } finally {
      setEnrolling(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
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

        {selectedAction && (
          <button
            type="button"
            onClick={() => {
              setSelectedAction(null);
              setProducts([]);
            }}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            ← Back to Promotions
          </button>
        )}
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

      {!selectedAction ? (
        <div className="card" style={{ borderRadius: 14, overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Promotion</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Dates</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Eligible</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Participating</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {loadingActions ? (
                <tr>
                  <td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                    Loading active Ozon promotions...
                  </td>
                </tr>
              ) : actions.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                    No active Ozon promotions found for this account.
                  </td>
                </tr>
              ) : (
                actions.map((a) => (
                  <tr key={a.id} style={{ borderTop: '1px solid #E2E8F0' }}>
                    <td style={{ padding: '10px 12px', fontWeight: 600, color: '#0F172A' }}>{a.title}</td>
                    <td style={{ padding: '10px 12px', fontSize: 12, color: '#64748B', whiteSpace: 'nowrap' }}>
                      {a.dateStart ? new Date(a.dateStart).toLocaleDateString('en-IN') : '—'} –{' '}
                      {a.dateEnd ? new Date(a.dateEnd).toLocaleDateString('en-IN') : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600 }}>{a.potentialCount}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>{a.participatingCount}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => openAction(a)}
                        className="btn btn-primary"
                        style={{ padding: '5px 12px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}
                      >
                        View Eligible
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card" style={{ borderRadius: 14, overflowX: 'auto' }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <div>
              <strong style={{ fontSize: 14, color: '#0F172A' }}>{selectedAction.title}</strong>
              <div style={{ fontSize: 12, color: '#64748B' }}>{selectedIds.size} selected</div>
            </div>
            <button
              type="button"
              disabled={enrolling || selectedIds.size === 0}
              onClick={enrollSelected}
              className="btn btn-primary"
              style={{ padding: '7px 14px', borderRadius: 8, fontSize: 12.5, fontWeight: 600 }}
            >
              {enrolling ? 'Enrolling...' : `Enroll Selected (${selectedIds.size})`}
            </button>
          </div>
          <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ padding: '10px 12px', width: 36 }}></th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Product</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Current Price</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Max Promo Price</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Discount</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Stock</th>
              </tr>
            </thead>
            <tbody>
              {loadingProducts ? (
                <tr>
                  <td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                    Loading eligible products from Ozon...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                    No eligible products for this promotion.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.productId} style={{ borderTop: '1px solid #E2E8F0' }}>
                    <td style={{ padding: '10px 12px' }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.productId)}
                        onChange={() => toggleProduct(p.productId)}
                      />
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ fontWeight: 600, color: '#0F172A' }}>{p.name}</div>
                      <div style={{ fontSize: 11, color: '#64748B' }}>{p.sku}</div>
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>${p.currentPrice.toFixed(2)}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600, color: '#047857' }}>
                      ${p.maxActionPrice.toFixed(2)}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: '#B45309', fontWeight: 600 }}>
                      -{p.discountPct}%
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>{p.stock}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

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
          What is Ozon Promotions &amp; How to Use It
        </div>
        <p style={{ margin: '0 0 8px', color: '#475569' }}>
          Ozon Promotions (&ldquo;Actions&rdquo; / Boosting) are official Ozon campaigns. Enrolling eligible products gives them a promo badge and higher placement in Ozon search, which directly increases views and orders.
        </p>
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Select your <strong>Ozon Account</strong> from the dropdown above.</li>
          <li>Click <strong>View Eligible</strong> on any promotion to see which of your products qualify.</li>
          <li>Check the <strong>Max Promo Price</strong> and <strong>Discount %</strong>, then tick only the products whose margin still works for you.</li>
          <li>Click <strong>Enroll Selected</strong> — Ozon will activate those products in the campaign immediately.</li>
        </ol>
      </div>
    </div>
  );
}
