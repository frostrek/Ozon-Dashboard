'use client';

import { useEffect, useState } from 'react';

const EMPTY_DISPATCH = {
  enabled: false,
  gmail_user: '',
  gmail_app_password_set: false,
  gmail_app_password_masked: '',
  recipients: '',
  send_time: '10:35',
  window_from_time: '10:30',
  window_to_time: '10:30',
};

export default function SettingsClient() {
  const [form, setForm] = useState(EMPTY_DISPATCH);
  const [logs, setLogs] = useState([]);
  const [appPassword, setAppPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [scraperKeys, setScraperKeys] = useState([]);
  const [selectedKeyId, setSelectedKeyId] = useState('auto');
  const [loadingCredits, setLoadingCredits] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  async function loadScraperKeys() {
    setLoadingCredits(true);
    try {
      const res = await fetch('/api/settings/scraper-keys', { cache: 'no-store' });
      const data = await res.json();
      if (Array.isArray(data?.keys)) setScraperKeys(data.keys);
      if (data?.selectedKeyId) setSelectedKeyId(data.selectedKeyId);
    } catch {
      // ignore
    } finally {
      setLoadingCredits(false);
    }
  }

  async function selectScraperKey(id) {
    setSelectedKeyId(id);
    setMessage('');
    setError('');
    try {
      const res = await fetch('/api/settings/scraper-keys', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedKeyId: id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not select ScraperAPI key.');
      setMessage(id === 'auto' ? 'Auto-rotate enabled for all ScraperAPI keys.' : 'Selected ScraperAPI key will be used first.');
    } catch (err) {
      setError(err.message || 'Could not select ScraperAPI key.');
    }
  }

  useEffect(() => {
    loadScraperKeys();
    fetch('/api/orders/dispatch', { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (data?.error) throw new Error(data.error);
        if (data?.settings) setForm({ ...EMPTY_DISPATCH, ...data.settings });
        if (Array.isArray(data?.logs)) setLogs(data.logs);
      })
      .catch((err) => setError(err.message || 'Could not load settings.'))
      .finally(() => setLoading(false));
  }, []);

  async function saveSettings(event) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const res = await fetch('/api/orders/dispatch', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: form.enabled,
          gmail_user: form.gmail_user,
          gmail_app_password: appPassword || undefined,
          recipients: form.recipients,
          send_time: form.send_time,
          window_from_time: form.window_from_time,
          window_to_time: form.window_to_time,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save settings.');
      if (data.settings) setForm({ ...EMPTY_DISPATCH, ...data.settings });
      setAppPassword('');
      setMessage('Morning Dispatch settings saved.');
      setTimeout(() => setMessage(''), 4000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function sendDispatchNow() {
    if (dispatching) return;
    setDispatching(true);
    setMessage('');
    setError('');
    try {
      const res = await fetch('/api/orders/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: true, trigger: 'manual' }),
      });
      const data = await res.json();
      if (Array.isArray(data.logs)) setLogs(data.logs);
      if (!res.ok) throw new Error(data.error || 'Could not send dispatch email.');
      const count = data.result?.orderCount ?? 0;
      setMessage(`Dispatch email sent (${count} orders verified & attached).`);
      setTimeout(() => setMessage(''), 6000);
    } catch (err) {
      setError(err.message);
    } finally {
      setDispatching(false);
    }
  }

  if (loading) {
    return (
      <div className="settings-page">
        <header className="settings-hero">
          <div>
            <h1>Settings</h1>
            <p className="page-lead">Loading Morning Dispatch configuration...</p>
          </div>
        </header>
      </div>
    );
  }

  async function addScraperKey(event) {
    event.preventDefault();
    if (!newKey.trim()) return;
    setSavingKey(true);
    setMessage('');
    setError('');
    try {
      const res = await fetch('/api/settings/scraper-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: newKey.trim(), label: newKeyLabel.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not add ScraperAPI key.');
      setNewKey('');
      setNewKeyLabel('');
      setMessage('ScraperAPI key added. New scraping runs will use it automatically.');
      await loadScraperKeys();
    } catch (err) {
      setError(err.message || 'Could not add ScraperAPI key.');
    } finally {
      setSavingKey(false);
    }
  }

  async function removeScraperKey(id) {
    setMessage('');
    setError('');
    try {
      const res = await fetch(`/api/settings/scraper-keys?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not remove ScraperAPI key.');
      setMessage('ScraperAPI key removed.');
      await loadScraperKeys();
    } catch (err) {
      setError(err.message || 'Could not remove ScraperAPI key.');
    }
  }

  return (
    <div className="settings-page" style={{ maxWidth: 1120 }}>
      <header className="settings-hero" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ margin: 0 }}>Settings</h1>
          <p className="page-lead" style={{ margin: '4px 0 0' }}>
            Automated daily Morning Packing Dispatch via Gmail (separate verified files per active store).
          </p>
        </div>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 14px',
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 700,
            background: form.enabled ? '#ECFDF5' : '#F1F5F9',
            color: form.enabled ? '#065F46' : '#475569',
            border: form.enabled ? '1px solid #A7F3D0' : '1px solid #CBD5E1',
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: form.enabled ? '#10B981' : '#94A3B8' }} />
          {form.enabled ? `Auto-Dispatch On · ${form.send_time} IST` : 'Auto-Dispatch Paused'}
        </span>
      </header>

      <form onSubmit={saveSettings}>
        <div className="catalog-new-layout" style={{ alignItems: 'start' }}>
          <div className="catalog-new-main">
            {/* Schedule & Window */}
            <section className="catalog-card">
              <div className="catalog-card-head">
                <div>
                  <h2>1. Schedule &amp; Order Window (IST)</h2>
                  <p className="settings-help" style={{ margin: '4px 0 0' }}>
                    Choose when the email is sent and the yesterday &rarr; today order cutoff window.
                  </p>
                </div>
                <label className="settings-toggle-switch" title="Enable daily morning dispatch">
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                  />
                  <span className="settings-toggle-slider" />
                </label>
              </div>

              <div className="catalog-grid-3">
                <label className="field">
                  <span className="field-label">Daily Send Time (IST)</span>
                  <input
                    type="time"
                    value={form.send_time}
                    onChange={(e) => setForm({ ...form, send_time: e.target.value })}
                    required
                  />
                </label>
                <label className="field">
                  <span className="field-label">Yesterday From (IST)</span>
                  <input
                    type="time"
                    value={form.window_from_time}
                    onChange={(e) => setForm({ ...form, window_from_time: e.target.value })}
                    required
                  />
                </label>
                <label className="field">
                  <span className="field-label">Today To (IST)</span>
                  <input
                    type="time"
                    value={form.window_to_time}
                    onChange={(e) => setForm({ ...form, window_to_time: e.target.value })}
                    required
                  />
                </label>
              </div>
            </section>

            {/* Gmail Credentials */}
            <section className="catalog-card">
              <div className="catalog-card-head" style={{ marginBottom: 14 }}>
                <h2>2. Gmail Sender &amp; Recipients</h2>
              </div>

              <div className="catalog-grid-2">
                <label className="field">
                  <span className="field-label">Gmail Address</span>
                  <input
                    type="email"
                    placeholder="ops@gmail.com"
                    value={form.gmail_user}
                    onChange={(e) => setForm({ ...form, gmail_user: e.target.value })}
                  />
                </label>

                <label className="field">
                  <span className="field-label">Gmail App Password</span>
                  <div className="settings-input-wrap">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder={form.gmail_app_password_set ? form.gmail_app_password_masked : '16-character App Password'}
                      value={appPassword}
                      onChange={(e) => setAppPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      className="settings-eye-btn"
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </label>
              </div>

              <label className="field" style={{ marginTop: 14 }}>
                <span className="field-label">Recipient Emails (comma-separated)</span>
                <input
                  type="text"
                  placeholder="warehouse@company.com, manager@company.com"
                  value={form.recipients}
                  onChange={(e) => setForm({ ...form, recipients: e.target.value })}
                />
              </label>
            </section>
          </div>

          {/* Right Summary & Actions */}
          <aside className="catalog-new-side">
            <section className="catalog-card catalog-launch-card">
              <h3>Included Per Active Account</h3>
              <ul style={{ margin: '0 0 16px', paddingLeft: 18, color: '#334155', fontSize: 13.5, lineHeight: 1.75 }}>
                <li><strong>Shipment Excel</strong> (<code>.xlsx</code>, translated)</li>
                <li><strong>Ozon Product List PDF</strong> (translated)</li>
                <li><strong>Manifest PDF</strong> (1 order per page)</li>
                <li><strong>4&times;6 Thermal Labels PDF</strong> (Awaiting Shipping)</li>
              </ul>
              <p className="field-help" style={{ margin: '0 0 16px' }}>
                Window: <strong>Yesterday {form.window_from_time}</strong> &rarr; <strong>Today {form.window_to_time} IST</strong>. Every file is verified for row &amp; page counts before emailing.
              </p>

              {message ? <p className="notice notice-ok" role="status" style={{ marginBottom: 12 }}>{message}</p> : null}
              {error ? <p className="notice notice-error" role="alert" style={{ marginBottom: 12 }}>{error}</p> : null}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <button type="submit" className="dash-primary catalog-launch-btn" disabled={saving || dispatching}>
                  {saving ? 'Saving...' : 'Save Settings'}
                </button>
                <button
                  type="button"
                  className="dash-outline catalog-launch-btn"
                  onClick={sendDispatchNow}
                  disabled={saving || dispatching}
                >
                  {dispatching ? 'Syncing & Sending...' : 'Send Test Dispatch Now'}
                </button>
              </div>
            </section>
          </aside>
        </div>
      </form>

      {logs.length > 0 && (
        <section className="catalog-card" style={{ marginTop: 18 }}>
          <h3 style={{ margin: '0 0 12px' }}>Recent Dispatch History</h3>
          <div className="table-wrap">
            <table style={{ width: '100%', fontSize: 13 }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Trigger</th>
                  <th>Status</th>
                  <th>Orders</th>
                  <th>Per-Account Verification</th>
                  <th>Sent At</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td><strong>{log.dateKey}</strong></td>
                    <td>{log.trigger}</td>
                    <td>
                      <span style={{ color: log.status === 'sent' ? '#059669' : '#DC2626', fontWeight: 700 }}>
                        {log.status === 'sent' ? 'Sent' : 'Failed'}
                      </span>
                    </td>
                    <td>{log.orderCount}</td>
                    <td style={{ fontSize: 12, color: '#475569' }}>
                      {log.status === 'sent' && log.verified
                        ? (log.verified.excel
                          ? `Excel ${log.verified.excel.rows}r · Manifest ${log.verified.manifest?.pages || 0}p · List ${log.verified.productList?.pages || 0}p`
                          : Object.entries(log.verified)
                              .filter(([, v]) => v?.orders > 0)
                              .map(([name, v]) => `${name}: ${v.orders} (E:${v.excel?.rows || 0}, M:${v.manifest?.pages || 0}p${v.thermal ? `, T:${v.thermal.pages}p` : ''})`)
                              .join(' · ') || '0 orders')
                        : (log.error || '—')}
                    </td>
                    <td style={{ fontSize: 12, color: '#64748B' }}>
                      {log.createdAt ? new Date(log.createdAt).toLocaleString('en-IN') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card" style={{ padding: 24, borderRadius: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 700, margin: 0, color: '#0F172A' }}>ScraperAPI Keys</h2>
            <p style={{ fontSize: 13, color: '#64748B', margin: '4px 0 0' }}>
              Add your own ScraperAPI key, check remaining credits, and choose which key to use first.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => selectScraperKey('auto')}
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                border: selectedKeyId === 'auto' ? '1px solid #047857' : '1px solid #CBD5E1',
                background: selectedKeyId === 'auto' ? '#ECFDF5' : '#FFFFFF',
                color: selectedKeyId === 'auto' ? '#047857' : '#334155',
              }}
            >
              {selectedKeyId === 'auto' ? '✓ Auto-rotate all' : 'Auto-rotate all'}
            </button>
            <button
              type="button"
              onClick={loadScraperKeys}
              disabled={loadingCredits}
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#334155',
              }}
            >
              {loadingCredits ? 'Checking...' : 'Refresh Credits'}
            </button>
          </div>
        </div>

        <div
          style={{
            marginBottom: 16,
            padding: '12px 14px',
            borderRadius: 10,
            background: '#F0FDF4',
            border: '1px solid #BBF7D0',
            fontSize: 13,
            color: '#14532D',
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 6 }}>How to get a new ScraperAPI key:</div>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <li>
              Open{' '}
              <a href="https://www.scraperapi.com" target="_blank" rel="noreferrer" style={{ color: '#047857', fontWeight: 600 }}>
                scraperapi.com
              </a>{' '}
              and click <strong>Start Free Trial</strong> (free plan includes 5,000 API credits).
            </li>
            <li>Sign up with your email and verify your account.</li>
            <li>Log in to the <strong>ScraperAPI Dashboard</strong> — your <strong>API Key</strong> is displayed at the top of the Home page.</li>
            <li>Copy the key, paste it below, add a label (e.g. <em>Team Key 2</em>), and click <strong>Add Key</strong>.</li>
          </ol>
        </div>

        <form onSubmit={addScraperKey} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
          <input
            type="text"
            value={newKeyLabel}
            onChange={(e) => setNewKeyLabel(e.target.value)}
            placeholder="Label (e.g. Team Key 1)"
            style={{ flex: '1 1 180px', padding: '8px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
          />
          <input
            type="text"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="Paste ScraperAPI key..."
            required
            style={{ flex: '2 1 280px', padding: '8px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, fontFamily: 'monospace' }}
          />
          <button
            type="submit"
            disabled={savingKey || !newKey.trim()}
            className="btn btn-primary"
            style={{ padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 600 }}
          >
            {savingKey ? 'Adding...' : 'Add Key'}
          </button>
        </form>

        {scraperKeys.length === 0 ? (
          <p style={{ fontSize: 13, color: '#64748B', margin: 0 }}>No ScraperAPI keys configured.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {scraperKeys.map((item) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: '1px solid #E2E8F0',
                  background: '#F8FAFC',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, fontSize: 13, color: '#0F172A' }}>{item.label}</span>
                  <code style={{ fontSize: 12, color: '#475569', background: '#E2E8F0', padding: '2px 8px', borderRadius: 6 }}>
                    {item.masked}
                  </code>
                  <span style={{ fontSize: 11, color: item.source === 'ui' ? '#059669' : '#64748B', fontWeight: 600 }}>
                    {item.source === 'ui' ? 'Added in UI' : 'Server .env'}
                  </span>
                  {item.credits && item.credits.remaining !== null ? (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: item.credits.remaining > 0 ? '#DCFCE7' : '#FEE2E2',
                        color: item.credits.remaining > 0 ? '#166534' : '#991B1B',
                      }}
                    >
                      {item.credits.remaining.toLocaleString()} / {item.credits.limit.toLocaleString()} left
                    </span>
                  ) : item.credits?.error ? (
                    <span style={{ fontSize: 11, color: '#94A3B8' }}>Credits: {item.credits.error}</span>
                  ) : null}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => selectScraperKey(item.id)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: selectedKeyId === item.id ? '1px solid #047857' : '1px solid #CBD5E1',
                      background: selectedKeyId === item.id ? '#ECFDF5' : '#FFFFFF',
                      color: selectedKeyId === item.id ? '#047857' : '#334155',
                    }}
                  >
                    {selectedKeyId === item.id ? '✓ Active' : 'Use This Key'}
                  </button>
                  {item.source === 'ui' && (
                    <button
                      type="button"
                      onClick={() => removeScraperKey(item.id)}
                      style={{
                        background: 'transparent',
                        border: '1px solid #FCA5A5',
                        color: '#DC2626',
                        borderRadius: 6,
                        padding: '4px 10px',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
