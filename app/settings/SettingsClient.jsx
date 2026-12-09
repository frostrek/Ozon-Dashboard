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

  useEffect(() => {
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
    </div>
  );
}
