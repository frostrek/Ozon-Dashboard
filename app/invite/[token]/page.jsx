'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';

export default function AcceptInvitePage() {
  const params = useParams();
  const router = useRouter();
  const token = String(params?.token || '');

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/auth/invite/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (!res.ok) {
          setError(data.error || 'This invite link is invalid or expired.');
        } else {
          setInvite(data.invite);
          setName(data.invite?.name || '');
        }
      })
      .catch(() => {
        if (active) setError('Could not verify invite.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  async function onSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/auth/invite/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not accept invite.');
        setSubmitting(false);
        return;
      }
      router.replace('/');
      router.refresh();
    } catch {
      setError('Could not accept invite.');
      setSubmitting(false);
    }
  }

  return (
    <main className="login-screen">
      <form className="login-card" onSubmit={onSubmit}>
        <div className="brand login-brand">
          <span className="brand-mark" aria-hidden="true">Oz</span>
          <div>
            <h2>Ozon</h2>
            <p>Fulfillment</p>
          </div>
        </div>
        <h1>Accept Invite</h1>

        {loading ? (
          <p style={{ color: '#64748B', fontSize: 13.5 }}>Verifying your invite...</p>
        ) : !invite ? (
          <p className="login-error">{error || 'Invite not found.'}</p>
        ) : (
          <>
            <div style={{ padding: '10px 12px', borderRadius: 9, background: '#F0FDFB', border: '1px solid #CCFBF1', fontSize: 12.5, color: '#0F2E2B', marginBottom: 12 }}>
              <div><strong>Email:</strong> {invite.email}</div>
              <div style={{ marginTop: 3 }}>
                <strong>Assigned Accounts:</strong>{' '}
                {invite.role === 'SUPER_ADMIN'
                  ? 'All Accounts (Super Admin)'
                  : (invite.accounts || []).map((a) => a.name).join(', ') || 'None'}
              </div>
            </div>

            <label>
              Your Name
              <input value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <label>
              Create Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
            </label>
            <label>
              Confirm Password
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={6} />
            </label>
            {error ? <p className="login-error">{error}</p> : null}
            <button type="submit" disabled={submitting}>
              {submitting ? 'Setting up account...' : 'Join Dashboard'}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
