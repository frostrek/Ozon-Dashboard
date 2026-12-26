'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import TypeSelect from '../components/TypeSelect';
import FloatPop from '../components/FloatPop';
import { useBatchScroll } from '../hooks/useBatchScroll';
import ListPager from '../components/ListPager';
import ConfirmDialog from '../components/ConfirmDialog';

const DATES = [
  { id: 'any', label: 'Any date' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Last 7 days' },
  { id: 'month', label: 'Last 30 days' },
];

function statusLabel(status) {
  if (status === 'awaiting_confirm') return 'Ready to push';
  if (status === 'pending' || status === 'running') return 'In progress';
  if (status === 'completed') return 'Completed';
  if (status === 'failed') return 'Failed';
  return status || 'Pending';
}

function statusTone(status) {
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'bad';
  if (status === 'awaiting_confirm') return 'ready';
  if (status === 'pending' || status === 'running') return 'run';
  return 'muted';
}

function startedLabel(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function inDateRange(value, range) {
  if (range === 'any') return true;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (range === 'today') return date >= start;
  if (range === 'week') start.setDate(start.getDate() - 6);
  if (range === 'month') start.setDate(start.getDate() - 29);
  return date >= start;
}

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {name === 'search' && <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>}
      {name === 'plus' && <path d="M12 5v14M5 12h14" />}
      {name === 'runs' && <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />}
      {name === 'ready' && <path d="M8 6l12 6-12 6V6z" />}
      {name === 'ok' && <path d="M5 12.5 9.2 17 19 7" />}
      {name === 'bad' && <path d="M7 7l10 10M17 7 7 17" />}
      {name === 'more' && <><circle cx="12" cy="6" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="12" cy="18" r="1.2" /></>}
    </svg>
  );
}


function ModernTotalRunsIcon() {
  return (
    <div className="catalog-modern-stat-icon is-total" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
      </svg>
    </div>
  );
}

function ModernReadyToPushIcon() {
  return (
    <div className="catalog-modern-stat-icon is-ready" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="5 3 19 12 5 21 5 3" />
      </svg>
    </div>
  );
}

function ModernCompletedIcon() {
  return (
    <div className="catalog-modern-stat-icon is-ok" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
        <polyline points="22 4 12 14.01 9 11.01" />
      </svg>
    </div>
  );
}

function ModernFailedIcon() {
  return (
    <div className="catalog-modern-stat-icon is-bad" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="15" y1="9" x2="9" y2="15" />
        <line x1="9" y1="9" x2="15" y2="15" />
      </svg>
    </div>
  );
}

function CatalogTabs({ current }) {
  return (
    <nav className="catalog-tabs" aria-label="Catalog sections">
      <Link href="/catalog" className={current === 'runs' ? 'is-on' : ''}>Runs</Link>
      <Link href="/catalog/scraped" className={current === 'scraped' ? 'is-on' : ''}>Scraped products</Link>
    </nav>
  );
}

export default function CatalogBoard({ runs }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState('');
  const [stopping, setStopping] = useState('');
  const [search, setSearch] = useState('');
  const [account, setAccount] = useState('all');
  const [status, setStatus] = useState('all');
  const [date, setDate] = useState('any');
  const [menuId, setMenuId] = useState('');
  const menuRef = useRef(null);
  const menuPopRef = useRef(null);

  const accounts = useMemo(
    () => [...new Set(runs.map((run) => run.accountName).filter(Boolean))].sort((left, right) => left.localeCompare(right)),
    [runs],
  );
  const statuses = useMemo(
    () => [...new Set(runs.map((run) => run.status).filter(Boolean))],
    [runs],
  );

  const filtered = useMemo(() => runs.filter((run) => {
    if (account !== 'all' && run.accountName !== account) return false;
    if (status !== 'all' && run.status !== status) return false;
    if (!inDateRange(run.startedAt, date)) return false;
    const needle = search.trim().toLowerCase();
    if (!needle) return true;
    return [run.title, run.accountName, run.asin].some((value) => String(value || '').toLowerCase().includes(needle));
  }), [runs, account, status, date, search]);

  useEffect(() => {
    function close(event) {
      if (menuRef.current?.contains(event.target) || menuPopRef.current?.contains(event.target)) return;
      setMenuId('');
    }
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const [dialog, setDialog] = useState(null);

  function stopRun(run) {
    const label = String(run.title || '').length > 52 ? `${String(run.title).slice(0, 52)}…` : run.title;
    setDialog({
      title: `Stop “${label}”?`,
      message: 'Products already scraped will stay on this run.',
      confirmLabel: 'Stop Run',
      tone: 'danger',
      onConfirm: async () => {
        setStopping(run.runId);
        try {
          const response = await fetch(`/api/catalog-jobs/${run.runId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'stop' }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            setDialog({ title: 'Could not stop run', message: data.error || 'This run could not be stopped.', tone: 'error' });
            return;
          }
          setDialog(null);
          setMenuId('');
          router.refresh();
        } catch {
          setDialog({ title: 'Could not stop run', message: 'This run could not be stopped.', tone: 'error' });
        } finally {
          setStopping('');
        }
      },
    });
  }

  function deleteRun(run) {
    if (run.status === 'pending' || run.status === 'running') return;
    setDialog({
      title: `Delete “${run.title}”?`,
      message: 'Products already saved will stay in Scraped products.',
      confirmLabel: 'Delete Run',
      tone: 'danger',
      onConfirm: async () => {
        setDeleting(run.runId);
        try {
          const response = await fetch(`/api/catalog-jobs/${run.runId}`, { method: 'DELETE' });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            setDialog({ title: 'Could not delete run', message: data.error || 'This run could not be deleted.', tone: 'error' });
            return;
          }
          setDialog(null);
          setMenuId('');
          router.refresh();
        } catch {
          setDialog({ title: 'Could not delete run', message: 'This run could not be deleted.', tone: 'error' });
        } finally {
          setDeleting('');
        }
      },
    });
  }

  const counts = {
    total: filtered.length,
    ready: filtered.filter((run) => run.status === 'awaiting_confirm').length,
    completed: filtered.filter((run) => run.status === 'completed').length,
    failed: filtered.filter((run) => run.status === 'failed').length,
  };
  const scroll = useBatchScroll({
    initialItems: filtered,
    initialTotal: filtered.length,
    resetKey: `${search}|${account}|${status}|${date}|${filtered.length}`,
    itemKey: 'runId',
    pageMode: true,
  });
  const rows = scroll.items;

  if (runs.length === 0) {
    return (
      <div className="catalog-board">
        <header className="catalog-hero">
        <div>
          <h1>Product Scraping</h1>
        </div>
          <Link className="dash-primary catalog-new" href="/catalog/new"><Icon name="plus" />New run</Link>
        </header>
        <CatalogTabs current="runs" />
        <section className="catalog-stats" aria-label="Run totals">
          <article className="catalog-stat-clean">
            <p>Total runs</p>
            <strong style={{ color: '#0C5D58' }}>0</strong>
          </article>
          <article className="catalog-stat-clean">
            <p>Ready to push</p>
            <strong style={{ color: '#7C3AED' }}>0</strong>
          </article>
          <article className="catalog-stat-clean">
            <p>Completed</p>
            <strong style={{ color: '#059669' }}>0</strong>
          </article>
          <article className="catalog-stat-clean">
            <p>Failed</p>
            <strong style={{ color: '#DC2626' }}>0</strong>
          </article>
        </section>
        <section className="catalog-empty">
          <div className="catalog-empty-icon" aria-hidden="true">
            <Icon name="runs" />
          </div>
          <h2>No scraping runs yet</h2>
          <p>Start a run to scrape Amazon products, preview translated Russian titles &amp; USD prices, and push weight-eligible items directly to Ozon.</p>
          <div className="catalog-empty-steps">
            <span>1. Pick keyword &amp; Ozon category</span>
            <span>2. Scrape &amp; preview RU titles</span>
            <span>3. Push to Ozon</span>
          </div>
          <Link className="dash-primary" href="/catalog/new"><Icon name="plus" />Start a run</Link>
        </section>
      </div>
    );
  }

  return (
    <div className="catalog-board">
      <header className="catalog-hero">
        <div>
          <h1>Product Scraping</h1>
        </div>
        <Link className="dash-primary catalog-new" href="/catalog/new"><Icon name="plus" />New run</Link>
      </header>
      <CatalogTabs current="runs" />

      {runs.filter((run) => run.status === 'pending' || run.status === 'running').map((run) => (
        <p className="catalog-live" role="status" key={run.runId}>
          <span className="catalog-spinner" aria-hidden="true" />
          <Link href={`/catalog/runs/${run.runId}`}>{run.title}</Link>
          {' '}is scraping for {run.accountName}. A new run can start while this one is going.
          <button type="button" className="button-secondary" disabled={stopping === run.runId} onClick={() => stopRun(run)}>
            {stopping === run.runId ? 'Stopping...' : 'Stop'}
          </button>
        </p>
      ))}

      <section className="catalog-stats" aria-label="Run totals">
        <article className="catalog-stat-clean">
          <p>Total runs</p>
          <strong style={{ color: '#0C5D58' }}>{counts.total}</strong>
        </article>
        <article className="catalog-stat-clean">
          <p>Ready to push</p>
          <strong style={{ color: '#7C3AED' }}>{counts.ready}</strong>
        </article>
        <article className="catalog-stat-clean">
          <p>Completed</p>
          <strong style={{ color: '#059669' }}>{counts.completed}</strong>
        </article>
        <article className="catalog-stat-clean">
          <p>Failed</p>
          <strong style={{ color: '#DC2626' }}>{counts.failed}</strong>
        </article>
      </section>

      <div className="catalog-filters">
        <label className="catalog-search">
          <Icon name="search" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search keyword..."
            aria-label="Search keyword"
          />
        </label>
        <TypeSelect label="Account" value={account} options={[{ id: 'all', label: 'All accounts' }, ...accounts.map((name) => ({ id: name, label: name }))]} onChange={setAccount} />
        <TypeSelect label="Status" value={status} options={[{ id: 'all', label: 'All statuses' }, ...statuses.map((item) => ({ id: item, label: statusLabel(item) }))]} onChange={setStatus} />
        <TypeSelect label="Date" value={date} options={DATES} onChange={setDate} />
      </div>

      <div className="table-wrap catalog-table-wrap" ref={scroll.tableWrapRef}>
        <table className="catalog-table">
          <thead>
            <tr>
              <th>Keyword</th>
              <th>Account</th>
              <th>Status</th>
              <th>Scraped</th>
              <th>Pushed</th>
              <th>Failed</th>
              <th>Started</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="catalog-empty-cell">No catalog runs match these filters.</td>
              </tr>
            ) : rows.map((run) => (
              <tr key={run.runId}>
                <td><Link className="catalog-keyword" href={`/catalog/runs/${run.runId}`}>{run.title}</Link></td>
                <td>{run.accountName}</td>
                <td><span className={`catalog-status is-${statusTone(run.status)}`}>{statusLabel(run.status)}</span></td>
                <td className="catalog-num">{run.scraped}</td>
                <td className="catalog-num">{run.pushed}</td>
                <td className="catalog-num">{run.failed}</td>
                <td className="catalog-when">{startedLabel(run.startedAt)}</td>
                <td className="catalog-actions">
                  <div className="catalog-menu" ref={menuId === run.runId ? menuRef : null}>
                    <button
                      type="button"
                      aria-label={`Actions for ${run.title}`}
                      aria-expanded={menuId === run.runId}
                      onClick={() => setMenuId((current) => (current === run.runId ? '' : run.runId))}
                    >
                      <Icon name="more" />
                    </button>
                    {menuId === run.runId ? (
                      <FloatPop anchorRef={menuRef} popRef={menuPopRef} className="catalog-menu-pop is-float" align="right" role="menu">
                        <Link href={`/catalog/runs/${run.runId}`} role="menuitem">Open run</Link>
                        {run.status === 'pending' || run.status === 'running' ? (
                          <button type="button" role="menuitem" disabled={stopping === run.runId} onClick={() => stopRun(run)}>
                            {stopping === run.runId ? 'Stopping...' : 'Stop run'}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          role="menuitem"
                          disabled={deleting === run.runId || run.status === 'pending' || run.status === 'running'}
                          onClick={() => deleteRun(run)}
                        >
                          {deleting === run.runId ? 'Deleting...' : 'Delete run'}
                        </button>
                      </FloatPop>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {filtered.length > 0 ? (
        <ListPager
          label="Catalog pages"
          page={scroll.currentPage}
          pageCount={scroll.pageCount}
          start={scroll.rangeStart}
          end={scroll.rangeEnd}
          total={scroll.total}
          pageSize={10}
          noun="runs"
          onPage={scroll.goToPage}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog?.title}
        message={dialog?.message}
        confirmLabel={dialog?.confirmLabel}
        tone={dialog?.tone || 'primary'}
        busy={Boolean(stopping || deleting)}
        onConfirm={dialog?.onConfirm}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}
