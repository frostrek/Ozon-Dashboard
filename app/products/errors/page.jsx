'use client';

import { useEffect, useState } from 'react';

export default function ProductErrorsPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/products/errors', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data?.error) throw new Error(data.error);
        setRows(Array.isArray(data?.rows) ? data.rows : []);
      })
      .catch((err) => setError(err.message || 'Could not load product errors.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div style={{ padding: 24, maxWidth: 1200 }}>
      <h1 style={{ margin: '0 0 6px', fontSize: 22 }}>Product Errors &amp; Moderation Fixer</h1>
      <p style={{ margin: '0 0 18px', fontSize: 13, color: '#64748B' }}>
        Products currently blocked by Ozon moderation or validation errors.
      </p>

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
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Account</th>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Status</th>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Moderation / Validation</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Price</th>
              <th style={{ textAlign: 'right', padding: '10px 12px' }}>Stock</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  Loading products with errors...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#64748B' }}>
                  No products with errors found.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} style={{ borderTop: '1px solid #E2E8F0' }}>
                  <td style={{ padding: '10px 12px', maxWidth: 340 }}>
                    <div style={{ fontWeight: 600, color: '#0F172A' }}>{r.name}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>{r.sku}</div>
                  </td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{r.accountName}</td>
                  <td style={{ padding: '10px 12px', color: '#B91C1C', fontWeight: 600 }}>{r.status_name || r.status}</td>
                  <td style={{ padding: '10px 12px', fontSize: 12, color: '#475569' }}>
                    {[r.moderate_status, r.validation_status].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>${Number(r.price || 0).toFixed(2)}</td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>{r.stock ?? 0}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
