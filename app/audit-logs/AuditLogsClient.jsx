'use client';

import { useEffect, useState } from 'react';
import ListPager from '../components/ListPager';

const CATEGORY_META = {
  DOWNLOAD: { label: 'Download', bg: '#EFF6FF', color: '#1D4ED8', border: '#BFDBFE' },
  ORDERS: { label: 'Orders', bg: '#ECFDF5', color: '#047857', border: '#A7F3D0' },
  PRODUCTS: { label: 'Products', bg: '#FFFBEB', color: '#B45309', border: '#FDE68A' },
  SCRAPING: { label: 'Scraping', bg: '#F5F3FF', color: '#6D28D9', border: '#DDD6FE' },
  TEAM: { label: 'Team & RBAC', bg: '#F0FDFB', color: '#0F766E', border: '#99F6E4' },
  AUTH: { label: 'Sign In', bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' },
};

function fmtIst(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const day = date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const time = date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
  return { day, time: `${time} IST` };
}

function parseMeta(jsonText) {
  if (!jsonText) return null;
  try {
    return JSON.parse(jsonText);
  } catch {
    return null;
  }
}

export default function AuditLogsClient({
  initialLogs = [],
  initialTotal = 0,
  initialActors = [],
  initialStats = {},
}) {
  const [logs, setLogs] = useState(initialLogs);
  const [total, setTotal] = useState(initialTotal);
  const [actors, setActors] = useState(initialActors);
  const [stats, setStats] = useState(initialStats);
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState('ALL');
  const [actor, setActor] = useState('all');
  const [dateRange, setDateRange] = useState('7d');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [skipInitial, setSkipInitial] = useState(true);

  const pageSize = 25;

  async function loadLogs(targetPage = 1) {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(pageSize),
        category,
        actor,
        date: dateRange,
        q,
      });
      const res = await fetch(`/api/audit-logs?${params}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setLogs(Array.isArray(data.logs) ? data.logs : []);
        setTotal(Number(data.total) || 0);
        setPage(Number(data.page) || targetPage);
        if (Array.isArray(data.actors)) setActors(data.actors);
        if (data.stats) setStats(data.stats);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (skipInitial) {
      setSkipInitial(false);
      return;
    }
    const timer = setTimeout(() => {
      loadLogs(1);
    }, q ? 250 : 0);
    return () => clearTimeout(timer);
  }, [category, actor, dateRange, q]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  return (
    <div className="dash" style={{ maxWidth: 1200 }}>
      <header className="dash-header" style={{ marginBottom: 18 }}>
        <div className="dash-header-left">
          <h1 className="dash-heading">Audit Logs</h1>
          <p style={{ margin: '4px 0 0', color: '#5A7572', fontSize: 13.5 }}>
            Readable trail of who signed in, downloaded PDFs/Excel, updated orders/inventory, scraped products, or changed team access.
          </p>
        </div>
        <button
          type="button"
          className="dash-outline"
          onClick={() => loadLogs(page)}
          disabled={loading}
          style={{ padding: '8px 14px', fontSize: 13 }}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </header>

      {/* Summary Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 18 }}>
        {[
          { key: 'ALL', label: 'Total Events', val: stats.total || 0, color: '#0F2E2B' },
          { key: 'DOWNLOAD', label: 'PDF / Excel Downloads', val: stats.DOWNLOAD || 0, color: '#1D4ED8' },
          { key: 'ORDERS', label: 'Order Actions', val: stats.ORDERS || 0, color: '#047857' },
          { key: 'PRODUCTS', label: 'Inventory Edits', val: stats.PRODUCTS || 0, color: '#B45309' },
          { key: 'SCRAPING', label: 'Scraping Activity', val: stats.SCRAPING || 0, color: '#6D28D9' },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setCategory(card.key)}
            style={{
              textAlign: 'left',
              padding: '12px 14px',
              borderRadius: 12,
              background: '#FFFFFF',
              border: `1.5px solid ${category === card.key ? '#10756F' : '#D8E6E4'}`,
              cursor: 'pointer',
            }}
          >
            <div style={{ fontSize: 12, color: '#5A7572', fontWeight: 600 }}>{card.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: card.color, marginTop: 4 }}>{card.val}</div>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', padding: 14, borderRadius: 12, background: '#FFFFFF', border: '1px solid #D8E6E4', marginBottom: 16 }}>
        <input
          type="search"
          placeholder="Search user, posting #, SKU, action..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1, minWidth: 220, padding: '8px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
        />

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, background: '#FFFFFF' }}
        >
          <option value="ALL">All Categories</option>
          <option value="DOWNLOAD">Downloads (PDF / Excel)</option>
          <option value="ORDERS">Orders</option>
          <option value="PRODUCTS">Products / Inventory</option>
          <option value="SCRAPING">Product Scraping</option>
          <option value="TEAM">Team &amp; RBAC</option>
          <option value="AUTH">Sign Ins</option>
        </select>

        <select
          value={actor}
          onChange={(e) => setActor(e.target.value)}
          style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, background: '#FFFFFF' }}
        >
          <option value="all">All Users</option>
          {actors.map((a) => (
            <option key={a.actor_email} value={a.actor_email}>
              {a.actor_name} ({a.actor_email})
            </option>
          ))}
        </select>

        <select
          value={dateRange}
          onChange={(e) => setDateRange(e.target.value)}
          style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, background: '#FFFFFF' }}
        >
          <option value="today">Today</option>
          <option value="7d">Last 7 Days</option>
          <option value="all">All Time</option>
        </select>
      </div>

      {/* Table */}
      <section style={{ background: '#FFFFFF', borderRadius: 14, border: '1px solid #D8E6E4', overflow: 'hidden' }}>
        {logs.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#64748B', fontSize: 13.5 }}>
            No audit log entries match the selected filters yet.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#F8FBFA', borderBottom: '1px solid #E2ECEA', textAlign: 'left', color: '#5A7572', fontSize: 11.5, textTransform: 'uppercase' }}>
                  <th style={{ padding: '11px 14px' }}>When (IST)</th>
                  <th style={{ padding: '11px 14px' }}>User</th>
                  <th style={{ padding: '11px 14px' }}>Category</th>
                  <th style={{ padding: '11px 14px' }}>Account</th>
                  <th style={{ padding: '11px 14px' }}>Activity</th>
                  <th style={{ padding: '11px 14px', width: 80 }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((row) => {
                  const when = fmtIst(row.created_at);
                  const metaStyle = CATEGORY_META[row.category] || { label: row.category, bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' };
                  const parsedMeta = parseMeta(row.metadata_json);
                  const isOpen = expandedId === row.id;

                  return (
                    <>
                      <tr key={row.id} style={{ borderBottom: '1px solid #F1F5F9', verticalAlign: 'top' }}>
                        <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                          <div style={{ fontWeight: 600, color: '#0F2E2B' }}>{when.day}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B' }}>{when.time}</div>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 700, color: '#0F2E2B' }}>{row.actor_name}</div>
                          <div style={{ fontSize: 11.5, color: '#64748B' }}>
                            {row.actor_email} · {row.actor_role === 'SUPER_ADMIN' ? 'Super Admin' : 'Manager'}
                          </div>
                        </td>
                        <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>
                          <span style={{
                            display: 'inline-block',
                            padding: '3px 9px',
                            borderRadius: 999,
                            fontSize: 11.5,
                            fontWeight: 700,
                            background: metaStyle.bg,
                            color: metaStyle.color,
                            border: `1px solid ${metaStyle.border}`,
                          }}>
                            {metaStyle.label}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', color: '#0F766E', fontWeight: 600 }}>
                          {row.account_name || '—'}
                        </td>
                        <td style={{ padding: '12px 14px', maxWidth: 420 }}>
                          <div style={{ fontWeight: 700, color: '#0F2E2B' }}>{row.action}</div>
                          <div style={{ color: '#475569', fontSize: 12.5, marginTop: 2, lineHeight: 1.45 }}>{row.summary}</div>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          {(parsedMeta || row.ip_address) ? (
                            <button
                              type="button"
                              className="dash-outline"
                              style={{ padding: '4px 8px', fontSize: 11.5 }}
                              onClick={() => setExpandedId(isOpen ? null : row.id)}
                            >
                              {isOpen ? 'Hide' : 'View'}
                            </button>
                          ) : '—'}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr key={`${row.id}-meta`} style={{ background: '#F8FBFA', borderBottom: '1px solid #E2ECEA' }}>
                          <td colSpan={6} style={{ padding: '10px 16px', fontSize: 12, color: '#334155' }}>
                            {row.ip_address && (
                              <div style={{ marginBottom: 4 }}><strong>IP Address:</strong> {row.ip_address}</div>
                            )}
                            {parsedMeta && (
                              <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'ui-monospace, monospace', fontSize: 11.5, color: '#0F2E2B' }}>
                                {JSON.stringify(parsedMeta, null, 2)}
                              </pre>
                            )}
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {total > 0 && (
        <div style={{ marginTop: 14 }}>
          <ListPager
            label="Audit log pages"
            page={page}
            pageCount={pageCount}
            start={start}
            end={end}
            total={total}
            pageSize={pageSize}
            noun="events"
            onPage={(nextPage) => loadLogs(nextPage)}
          />
        </div>
      )}
    </div>
  );
}
