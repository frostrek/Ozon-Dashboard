'use client';

function getFileMeta(file) {
  if (file.name === 'final.pdf' || /final.*\.pdf$/i.test(file.name)) {
    return {
      label: 'Shipping Labels (PDF)',
      downloadName: 'Shipping_Labels.pdf',
      isPdf: true,
      badgeClass: 'pipe-file-pdf',
    };
  }
  if (file.name === '03_report.xlsx' || /report.*\.xlsx$/i.test(file.name)) {
    return {
      label: 'Shipment Report (Excel)',
      downloadName: 'Shipment_Report.xlsx',
      isPdf: false,
      badgeClass: 'pipe-file-excel',
    };
  }
  const isPdf = /\.pdf$/i.test(file.name);
  return {
    label: file.name,
    downloadName: file.name,
    isPdf,
    badgeClass: isPdf ? 'pipe-file-pdf' : 'pipe-file-excel',
  };
}
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import ListPager from '../components/ListPager';
import TypeSelect from '../components/TypeSelect';
import { FETCH_SIZE, UI_BATCH, useBatchScroll } from '../hooks/useBatchScroll';

function statusLabel(status, cancelled) {
  if (cancelled) return 'Cancelled';
  if (status === 'success') return 'Success';
  if (status === 'running') return 'Running';
  if (status === 'failed') return 'Failed';
  return status || '—';
}

function badgeClass(status, cancelled) {
  if (cancelled) return 'pipe-badge pipe-badge-muted';
  if (status === 'success') return 'pipe-badge pipe-badge-ok';
  if (status === 'running') return 'pipe-badge pipe-badge-run';
  if (status === 'failed') return 'pipe-badge pipe-badge-bad';
  return 'pipe-badge pipe-badge-muted';
}

function localDay(date = new Date()) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return shifted.toISOString().slice(0, 10);
}

function shiftDay(iso, days) {
  const [year, month, day] = String(iso).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatWhen(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function clock(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', { hour12: false });
}

function parseLogLine(line) {
  const bracket = line.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (bracket) {
    const text = bracket[2] || line;
    return { time: clock(bracket[1]), level: levelFromText(text), text };
  }
  if (line.startsWith('{')) {
    try {
      const entry = JSON.parse(line);
      const text = typeof entry.msg === 'string' ? entry.msg : line;
      let level = 'info';
      if (typeof entry.level === 'number') {
        if (entry.level >= 50) level = 'error';
        else if (entry.level >= 40) level = 'warn';
        else if (entry.level >= 30) level = 'info';
        else level = 'debug';
      }
      return { time: entry.time ? clock(entry.time) : '', level: levelFromText(text) === 'error' ? 'error' : level, text };
    } catch {
      return { time: '', level: 'plain', text: line };
    }
  }
  return { time: '', level: levelFromText(line), text: line };
}

function levelFromText(text) {
  const lower = text.toLowerCase();
  if (lower.includes('fail') || lower.includes('error')) return 'error';
  if (lower.includes('limit') || lower.includes('warn') || lower.includes('paus')) return 'warn';
  return 'info';
}

function ErrorDetails({ run, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="confirm-backdrop" onClick={onClose}>
      <div
        className="confirm-card pipe-error-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="run-error-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="run-error-title">Run error</h2>
        <p>{run.account_name || '—'} · {formatWhen(run.start_time)}</p>
        <pre className="pipe-error-full">{run.error_message}</pre>
        <div className="confirm-actions">
          <button ref={closeRef} type="button" className="dash-outline" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export default function PipelineClient({ accounts, initialAccountId }) {
  const [accountId, setAccountId] = useState(initialAccountId || '');
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  const [historyState, setHistoryState] = useState('loading');
  const [historyError, setHistoryError] = useState('');
  const [activeRunId, setActiveRunId] = useState('');
  const [logs, setLogs] = useState('');
  const [copied, setCopied] = useState(false);
  const [orderPicture, setOrderPicture] = useState(null);
  const [lastRun, setLastRun] = useState(null);
  const [lastSuccess, setLastSuccess] = useState(null);
  const [runningRun, setRunningRun] = useState(null);
  const [dateFrom, setDateFrom] = useState(() => shiftDay(localDay(), -2));
  const [dateTo, setDateTo] = useState(() => localDay());
  const [timeFrom, setTimeFrom] = useState('00:00');
  const [timeTo, setTimeTo] = useState('23:59');
  const [orderStatus, setOrderStatus] = useState('awaiting_packaging');
  const [preset, setPreset] = useState('3days');
  const [errorRun, setErrorRun] = useState(null);
  const [downloadingMap, setDownloadingMap] = useState({});

  async function handleFileDownload(e, file, runId) {
    const isPdf = /\.pdf$/i.test(file.name);
    if (isPdf) return;
    e.preventDefault();
    const key = `${runId}_${file.name}`;
    if (downloadingMap[key]) return;

    setDownloadingMap((prev) => ({ ...prev, [key]: true }));
    const meta = getFileMeta(file);
    try {
      const res = await fetch(file.url);
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = meta.downloadName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
    } catch (err) {
      console.error('File download failed:', err);
      alert(`Could not download ${file.name}. Please try again.`);
    } finally {
      setDownloadingMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  function applyPreset(type) {
    setPreset(type);
    const today = localDay();
    if (type === '10am') {
      setDateFrom(today);
      setTimeFrom('10:00');
      setDateTo(shiftDay(today, 1));
      setTimeTo('10:00');
    } else if (type === 'today') {
      setDateFrom(today);
      setTimeFrom('00:00');
      setDateTo(today);
      setTimeTo('23:59');
    } else if (type === '3days') {
      setDateFrom(shiftDay(today, -2));
      setTimeFrom('00:00');
      setDateTo(today);
      setTimeTo('23:59');
    } else if (type === '7days') {
      setDateFrom(shiftDay(today, -6));
      setTimeFrom('00:00');
      setDateTo(today);
      setTimeTo('23:59');
    } else if (type === '30days') {
      setDateFrom(shiftDay(today, -29));
      setTimeFrom('00:00');
      setDateTo(today);
      setTimeTo('23:59');
    }
  }
  const [outcome, setOutcome] = useState(null);
  const logRef = useRef(null);
  const sourceRef = useRef(null);
  const accountRef = useRef(accountId);
  const pendingFinishRunId = useRef('');
  accountRef.current = accountId;

  function applyRunMeta(data) {
    setLastRun(data.lastRun || null);
    setLastSuccess(data.lastSuccess || null);
    setRunningRun(data.running || null);
    setLogs((current) => current || data.running?.log_excerpt || data.lastRun?.log_excerpt || '');
    const finishedId = pendingFinishRunId.current;
    if (finishedId && data.lastRun?.id === finishedId) {
      setOutcome(data.lastRun);
      pendingFinishRunId.current = '';
    }
    setHistoryState('ready');
    setHistoryError('');
  }

  const scroll = useBatchScroll({
    initialItems: [],
    initialTotal: 0,
    resetKey: accountId,
    itemKey: 'id',
    pageMode: true,
    loadPage: async (page) => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '15',
      });
      if (accountRef.current) params.set('accountId', accountRef.current);
      const res = await fetch(`/api/pipeline/runs?${params}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not load run history.');
      if (page === 1) applyRunMeta(data);
      return { items: data.runs || [], total: Number(data.total) || 0 };
    },
  });

  async function refreshHistory() {
    try {
      setHistoryState('loading');
      await scroll.refresh();
    } catch (err) {
      setHistoryState('error');
      setHistoryError(err.message || 'Could not load run history.');
    }
  }

  useEffect(() => {
    if (scroll.loading && scroll.items.length === 0) setHistoryState('loading');
    if (!scroll.loading && scroll.error && scroll.items.length === 0) {
      setHistoryState('error');
      setHistoryError(scroll.error);
    }
  }, [scroll.loading, scroll.error, scroll.items.length]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs]);

  useEffect(() => {
    if (!activeRunId) return undefined;
    const timer = setInterval(() => {
      scroll.refresh().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [activeRunId]);

  useEffect(() => () => {
    if (sourceRef.current) sourceRef.current.close();
  }, []);

  function watchRun(runId) {
    if (sourceRef.current) sourceRef.current.close();
    setActiveRunId(runId);
    setOrderPicture(null);
    setOutcome(null);
    const source = new EventSource(`/api/pipeline/stream?runId=${encodeURIComponent(runId)}`);
    sourceRef.current = source;

    source.addEventListener('hello', () => {});
    source.addEventListener('log', (event) => {
      const payload = JSON.parse(event.data);
      const line = payload.line || '';
      const marker = 'ORDER_PICTURE ';
      const markerAt = line.indexOf(marker);
      if (markerAt !== -1) {
        try {
          setOrderPicture(JSON.parse(line.slice(markerAt + marker.length)));
        } catch {
          setLogs((current) => `${current}${line}\n`);
        }
        return;
      }
      setLogs((current) => `${current}${line}\n`);
    });
    source.addEventListener('done', () => {
      source.close();
      if (sourceRef.current === source) sourceRef.current = null;
      setActiveRunId('');
      pendingFinishRunId.current = runId;
      scroll.refresh().catch(() => {});
    });
    source.addEventListener('error', (event) => {
      if (!event.data) return;
      try {
        const payload = JSON.parse(event.data);
        setError(payload.message || 'Log stream failed');
      } catch {
        setError('Log stream failed');
      }
    });
  }

  const runningForAccount = runningRun && runningRun.account_id === accountId ? runningRun : null;
  const stopRunId = runningForAccount?.id || '';

  useEffect(() => {
    if (stopRunId && !sourceRef.current) watchRun(stopRunId);
  }, [stopRunId]);

  async function stopPipeline(runId) {
    if (!runId) return;
    setStopping(true);
    setError('');
    try {
      const res = await fetch('/api/pipeline/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not stop the pipeline');
      if (sourceRef.current) {
        sourceRef.current.close();
        sourceRef.current = null;
      }
      setActiveRunId('');
      if (data.message) setError(data.message);
      await scroll.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setStopping(false);
    }
  }

  async function startPipeline() {
    if (!accountId) return;
    setStarting(true);
    setError('');
    try {
      const sinceDate = dateFrom ? new Date(`${dateFrom}T${timeFrom || '00:00'}:00`) : null;
      const toDate = dateTo ? new Date(`${dateTo}T${timeTo || '23:59'}:59.999`) : null;
      const sinceIso = sinceDate && !Number.isNaN(sinceDate.getTime()) ? sinceDate.toISOString() : '';
      const toIso = toDate && !Number.isNaN(toDate.getTime()) ? toDate.toISOString() : '';
      const res = await fetch('/api/pipeline/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, dateFrom, dateTo, sinceIso, toIso, orderStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start the pipeline');
      watchRun(data.runId);
      await scroll.refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  }

  async function copyLogs() {
    if (!logs) return;
    try {
      await navigator.clipboard.writeText(logs);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('Could not copy the log.');
    }
  }

  const logLines = logs ? logs.split('\n').filter((line) => line.length > 0) : [];
  const liveState = starting || activeRunId || runningForAccount ? 'running' : 'idle';
  const selected = accounts.find((account) => account.id === accountId);
  const settled = liveState === 'running' || outcome?.account_id !== accountId ? null : outcome;
  const settledError = settled ? (scroll.loaded.find((run) => run.id === settled.id)?.error_message || '') : '';
  return (
    <div className="pipe-page">
      <header className="pipe-head">
        <h1>Order Pipeline</h1>
      </header>

      <section className="stat-card pipe-control">
        <div className="pipe-start pipe-single-row">
          {/* Shrunken Account Selector */}
          <label className="field pipe-account-field">
            <span className="field-label">Select Account</span>
            <div className="pipe-account-select-wrap">
              <svg className="pipe-account-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3 4 7l8 4 8-4-8-4Z" />
                <path d="m4 12 8 4 8-4" />
                <path d="m4 17 8 4 8-4" />
              </svg>
              <TypeSelect
                label="Account"
                value={accountId}
                options={accounts.length === 0 ? [{ id: '', label: 'No accounts yet' }] : accounts.map((account) => ({ id: account.id, label: account.name }))}
                onChange={setAccountId}
              />
            </div>
          </label>

          {/* Quick Range Options right next to FROM */}
          <div className="field pipe-quick-col">
            <span className="field-label">Quick Range</span>
            <div className="pipe-shortcuts" role="group" aria-label="Date range shortcuts">
              <button
                type="button"
                className={`pipe-preset-btn ${preset === '10am' ? 'is-active' : ''}`}
                onClick={() => applyPreset('10am')}
              >
                10 AM → 10 AM
              </button>
              <button
                type="button"
                className={`pipe-preset-btn ${preset === 'today' ? 'is-active' : ''}`}
                onClick={() => applyPreset('today')}
              >
                Today
              </button>
              <button
                type="button"
                className={`pipe-preset-btn ${preset === '3days' ? 'is-active' : ''}`}
                onClick={() => applyPreset('3days')}
              >
                3 Days
              </button>
              <button
                type="button"
                className={`pipe-preset-btn ${preset === '7days' ? 'is-active' : ''}`}
                onClick={() => applyPreset('7days')}
              >
                7 Days
              </button>
              <button
                type="button"
                className={`pipe-preset-btn ${preset === '30days' ? 'is-active' : ''}`}
                onClick={() => applyPreset('30days')}
              >
                30 Days
              </button>
            </div>
          </div>

          {/* FROM Date & Time */}
          <label className="field pipe-date-field" htmlFor="pipeline-from">
            <span className="field-label">FROM</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                id="pipeline-from"
                type="date"
                value={dateFrom}
                onChange={(event) => {
                  setDateFrom(event.target.value);
                  setPreset('custom');
                }}
              />
              <input
                aria-label="From time"
                type="time"
                value={timeFrom}
                onChange={(event) => {
                  setTimeFrom(event.target.value);
                  setPreset('custom');
                }}
              />
            </div>
          </label>

          {/* TO Date & Time */}
          <label className="field pipe-date-field" htmlFor="pipeline-to">
            <span className="field-label">TO</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                id="pipeline-to"
                type="date"
                value={dateTo}
                onChange={(event) => {
                  setDateTo(event.target.value);
                  setPreset('custom');
                }}
              />
              <input
                aria-label="To time"
                type="time"
                value={timeTo}
                onChange={(event) => {
                  setTimeTo(event.target.value);
                  setPreset('custom');
                }}
              />
            </div>
          </label>

          {/* Order Status Source */}
          <label className="field pipe-date-field" htmlFor="pipeline-status">
            <span className="field-label">Order Source</span>
            <select
              id="pipeline-status"
              value={orderStatus}
              onChange={(event) => setOrderStatus(event.target.value)}
            >
              <option value="awaiting_packaging">Awaiting Packaging (Normal)</option>
              <option value="awaiting_deliver">Awaiting Shipping (Historical)</option>
            </select>
          </label>

          {/* Start/Stop Button */}
          <div className="pipe-action-inline">
            {liveState === 'running' && stopRunId ? (
              <button
                type="button"
                className="dash-outline pipe-stop-btn"
                onClick={() => stopPipeline(stopRunId)}
                disabled={stopping}
                style={{ borderColor: '#ef4444', color: '#ef4444' }}
              >
                {stopping ? 'Stopping...' : 'Stop Pipeline'}
              </button>
            ) : (
              <button
                type="button"
                className="dash-primary pipe-start-btn"
                onClick={startPipeline}
                disabled={starting || stopping || !accountId}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" className="pipe-btn-play"><polygon points="6,4 20,12 6,20" /></svg>
                <span>{starting ? 'Starting...' : 'Start Pipeline'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {error && <p className="notice notice-error" role="alert">{error}</p>}

      {orderPicture && (
        <section className="stat-card order-picture" aria-live="polite">
          <div className="order-picture-head">
            <h2 className="section-title">
              Order Snapshot · {(() => {
                if (preset === 'today') return 'Today';
                if (preset === '3days') return 'Last 3 Days';
                if (preset === '7days') return 'Last 7 Days';
                if (preset === '30days') return 'Last 30 Days';
                if (orderPicture?.days) return `Last ${orderPicture.days} Day${orderPicture.days === 1 ? '' : 's'}`;
                return 'Selected Window';
              })()}
            </h2>
            <span className="order-picture-store">{orderPicture.account}</span>
          </div>
          <div className="metric-grid order-picture-grid">
            {orderPicture.rows.map((row) => (
              <article
                key={row.status}
                className={`metric-tile order-tile${row.status === 'awaiting_packaging' ? ' is-action' : ''}${row.count === 0 ? ' is-zero' : ''}`}
              >
                <p>{row.label}</p>
                <strong>{row.count}</strong>
                <span>{row.detail}</span>
              </article>
            ))}
          </div>
        </section>
      )}



      <section className="stat-card pipe-history">
        <div className="pipe-live-head">
          <div className="pipe-title-wrap">
            <h2>Run history</h2>
          </div>
          <div className="pipe-status-line" aria-live="polite">
            <div className="pipe-stat-badge">
              <span className={`pipe-dot ${liveState === 'running' ? 'is-run' : 'is-idle'}`} />
              <span className="pipe-stat-label">Status:</span>
              <strong className="pipe-stat-val">{historyState === 'loading' ? 'Checking' : (liveState === 'running' ? 'Running' : 'Idle')}</strong>
              <span className="pipe-stat-sub">({liveState === 'running' ? (runningForAccount?.stage || 'In progress') : 'Not running'})</span>
            </div>
            <div className="pipe-stat-badge">
              <span className="pipe-stat-label">Last run:</span>
              <strong className="pipe-stat-val">{historyState === 'loading' ? '…' : (lastRun ? statusLabel(lastRun.status, lastRun.cancelled) : '—')}</strong>
              <span className="pipe-stat-sub">{lastRun ? formatWhen(lastRun.start_time) : 'No runs yet'}</span>
            </div>
            <div className="pipe-stat-badge">
              <span className="pipe-stat-label">Last sync:</span>
              <strong className="pipe-stat-val">{historyState === 'loading' ? '…' : (lastSuccess ? 'Success' : '—')}</strong>
              <span className="pipe-stat-sub">{lastSuccess ? formatWhen(lastSuccess.end_time || lastSuccess.start_time) : 'Never synced'}</span>
            </div>
          </div>
        </div>
        {historyState === 'error' && <p className="notice notice-error" role="alert">{historyError}</p>}
        <div className="table-wrap">
          <table className="data-table pipe-table">
            <thead>
              <tr>
                <th>Started</th>
                <th>Account</th>
                <th>Status</th>
                <th>Stage</th>
                <th>Duration</th>
                <th>Orders</th>
                <th>Files</th>
                <th>Error</th>
              </tr>
            </thead>
            <tbody>
              {historyState === 'loading' && (
                <tr><td colSpan="8" className="empty-cell">Loading runs...</td></tr>
              )}
              {historyState === 'ready' && scroll.items.length === 0 && (
                <tr><td colSpan="8" className="empty-cell">No runs yet. Start a pipeline to see history here.</td></tr>
              )}
              {historyState === 'error' && scroll.items.length === 0 && (
                <tr><td colSpan="8" className="empty-cell">Run history could not be loaded.</td></tr>
              )}
              {scroll.items.map((run) => {
                const message = run.error_message || '';
                const short = message.length > 72 ? `${message.slice(0, 72)}…` : message;
                return (
                  <tr key={run.id}>
                    <td>{formatWhen(run.start_time)}</td>
                    <td>{run.account_name || '—'}</td>
                    <td><span className={badgeClass(run.status, run.cancelled)}>{statusLabel(run.status, run.cancelled)}</span></td>
                    <td>{run.stage || '—'}</td>
                    <td>{run.duration || '—'}</td>
                    <td>{run.orders_processed == null ? '—' : run.orders_processed}</td>
                    <td>
                      {(() => {
                        const visibleFiles = (run.files || []).filter((file) =>
                          file.name === 'final.pdf' ||
                          file.name === '03_report.xlsx' ||
                          /final/i.test(file.name) ||
                          /report/i.test(file.name)
                        );
                        if (visibleFiles.length === 0) return '—';
                        return (
                          <div className="pipe-files-wrap">
                            {visibleFiles.map((file) => {
                              const meta = getFileMeta(file);
                              const fileKey = `${run.id}_${file.name}`;
                              const isDownloading = Boolean(downloadingMap[fileKey]);

                              if (meta.isPdf) {
                                return (
                                  <a
                                    key={file.name}
                                    href={file.url}
                                    className={`file-link pipe-file ${meta.badgeClass}`}
                                    title="Open Shipping Labels PDF in new tab"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <svg className="pipe-file-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                      <polyline points="14 2 14 8 20 8" />
                                    </svg>
                                    <span>{meta.label}</span>
                                  </a>
                                );
                              }

                              return (
                                <button
                                  key={file.name}
                                  type="button"
                                  className={`file-link pipe-file ${meta.badgeClass} ${isDownloading ? 'is-downloading' : ''}`}
                                  title={isDownloading ? 'Downloading shipment spreadsheet...' : 'Download Shipment Report Excel'}
                                  disabled={isDownloading}
                                  onClick={(e) => handleFileDownload(e, file, run.id)}
                                >
                                  {isDownloading ? (
                                    <>
                                      <span className="file-link-spinner" aria-hidden="true" />
                                      <span>Downloading...</span>
                                    </>
                                  ) : (
                                    <>
                                      <svg className="pipe-file-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <rect x="3" y="3" width="18" height="18" rx="2" />
                                        <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
                                      </svg>
                                      <span>{meta.label}</span>
                                    </>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="pipe-error-cell">
                      {message ? (
                        <>
                          <span title={message}>{short}</span>
                          {message.length > 72 && (
                            <button type="button" className="pipe-details" onClick={() => setErrorRun(run)}>Details</button>
                          )}
                        </>
                      ) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {scroll.error ? <p className="notice notice-error" role="alert">{scroll.error} <button type="button" className="dash-outline" onClick={scroll.retry}>Retry</button></p> : null}
        {historyState === 'ready' && scroll.total > 0 && (
          <ListPager
            label="Run history pages"
            page={scroll.currentPage}
            pageCount={scroll.pageCount}
            start={scroll.rangeStart}
            end={scroll.rangeEnd}
            total={scroll.total}
            pageSize={UI_BATCH}
            noun="runs"
            onPage={scroll.goToPage}
          />
        )}
      </section>

      {errorRun && <ErrorDetails run={errorRun} onClose={() => setErrorRun(null)} />}
    </div>
  );
}
