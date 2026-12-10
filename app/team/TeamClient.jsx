'use client';

import { useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog';

const PERM_OPTIONS = [
  { id: 'orders', label: 'Orders & Labels' },
  { id: 'products', label: 'Inventory / Products' },
  { id: 'scraping', label: 'Product Scraping' },
];

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function TeamClient({ initialUsers = [], initialInvites = [], accounts = [] }) {
  const [users, setUsers] = useState(initialUsers);
  const [invites, setInvites] = useState(initialInvites);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('MEMBER');
  const [selectedAccounts, setSelectedAccounts] = useState(() => (accounts[0]?.id ? [accounts[0].id] : []));
  const [permissions, setPermissions] = useState(['orders', 'products', 'scraping']);
  const [sendEmail, setSendEmail] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [inviteBanner, setInviteBanner] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [editingUser, setEditingUser] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [removingUser, setRemovingUser] = useState(false);

  const accountMap = new Map(accounts.map((a) => [a.id, a.name]));

  const toggleItem = (list, setList, value) => {
    setList((prev) => (prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]));
  };

  async function refreshTeam() {
    const res = await fetch('/api/team', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json().catch(() => ({}));
    if (Array.isArray(data.users)) setUsers(data.users);
    if (Array.isArray(data.invites)) setInvites(data.invites);
  }

  async function handleInvite(event) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    setInviteBanner(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/team/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          email,
          role,
          accountIds: role === 'SUPER_ADMIN' ? [] : selectedAccounts,
          permissions: role === 'SUPER_ADMIN' ? ['orders', 'products', 'scraping'] : permissions,
          sendEmail,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not create invite.');
        return;
      }
      setInviteBanner({
        url: data.inviteUrl,
        email: data.invite?.email || email,
        emailSent: Boolean(data.emailSent),
        emailNote: data.emailNote || '',
      });
      setName('');
      setEmail('');
      await refreshTeam();
    } catch {
      setError('Could not create invite.');
    } finally {
      setSubmitting(false);
    }
  }

  async function revokeInvite(id) {
    await fetch(`/api/team/invite?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    setInvites((prev) => prev.filter((item) => item.id !== id));
  }

  async function toggleUserActive(user) {
    const res = await fetch(`/api/team/${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !user.active }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.user) setUsers((prev) => prev.map((u) => (u.id === user.id ? data.user : u)));
    }
  }

  function deleteUser(user) {
    setConfirmRemove(user);
  }

  async function confirmDeleteUser() {
    if (!confirmRemove || removingUser) return;
    setRemovingUser(true);
    try {
      const res = await fetch(`/api/team/${encodeURIComponent(confirmRemove.id)}`, { method: 'DELETE' });
      if (res.ok) setUsers((prev) => prev.filter((u) => u.id !== confirmRemove.id));
      setConfirmRemove(null);
    } finally {
      setRemovingUser(false);
    }
  }

  async function saveEditUser(event) {
    event.preventDefault();
    if (!editingUser || savingEdit) return;
    setSavingEdit(true);
    setError('');
    try {
      const res = await fetch(`/api/team/${encodeURIComponent(editingUser.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: editingUser.role,
          accountIds: editingUser.role === 'SUPER_ADMIN' ? [] : editingUser.account_ids,
          permissions: editingUser.role === 'SUPER_ADMIN' ? ['orders', 'products', 'scraping'] : editingUser.permissions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not update member.');
        return;
      }
      if (data.user) setUsers((prev) => prev.map((u) => (u.id === data.user.id ? data.user : u)));
      setEditingUser(null);
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="dash" style={{ maxWidth: 1120 }}>
      <header className="dash-header" style={{ marginBottom: 20 }}>
        <div className="dash-header-left">
          <h1 className="dash-heading">Team &amp; Access</h1>
          <p style={{ margin: '4px 0 0', color: '#5A7572', fontSize: 13.5 }}>
            Invite team members and assign them to specific Ozon accounts (e.g. Sunrise Luxury only).
          </p>
        </div>
      </header>

      <section className="dash-card" style={{ padding: 20, marginBottom: 20, background: '#FFFFFF', borderRadius: 14, border: '1px solid #D8E6E4' }}>
        <h2 style={{ margin: '0 0 14px', fontSize: 16, color: '#0F2E2B' }}>Invite Team Member</h2>
        <form onSubmit={handleInvite} style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
              Full Name
              <input
                type="text"
                required
                placeholder="e.g. Rahul Sharma"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13.5 }}
              />
            </label>
            <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
              Email Address
              <input
                type="email"
                required
                placeholder="rahul@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13.5 }}
              />
            </label>
            <label style={{ display: 'grid', gap: 5, fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
              Role
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                style={{ padding: '9px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13.5, background: '#FFFFFF' }}
              >
                <option value="MEMBER">Account Manager (Scoped to selected accounts)</option>
                <option value="SUPER_ADMIN">Super Admin (All accounts + Team &amp; Settings)</option>
              </select>
            </label>
          </div>

          {role !== 'SUPER_ADMIN' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, padding: 14, borderRadius: 10, background: '#F8FBFA', border: '1px solid #E2ECEA' }}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0F2E2B', marginBottom: 8 }}>Assign Ozon Accounts</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {accounts.map((acc) => {
                    const checked = selectedAccounts.includes(acc.id);
                    return (
                      <label
                        key={acc.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 11px',
                          borderRadius: 999,
                          border: `1px solid ${checked ? '#10756F' : '#CBD5E1'}`,
                          background: checked ? '#E6F7F5' : '#FFFFFF',
                          color: checked ? '#0F766E' : '#334155',
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(selectedAccounts, setSelectedAccounts, acc.id)}
                        />
                        {acc.name}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0F2E2B', marginBottom: 8 }}>Allowed Sections</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {PERM_OPTIONS.map((perm) => {
                    const checked = permissions.includes(perm.id);
                    return (
                      <label
                        key={perm.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 11px',
                          borderRadius: 999,
                          border: `1px solid ${checked ? '#10756F' : '#CBD5E1'}`,
                          background: checked ? '#E6F7F5' : '#FFFFFF',
                          color: checked ? '#0F766E' : '#334155',
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItem(permissions, setPermissions, perm.id)}
                        />
                        {perm.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#334155', cursor: 'pointer' }}>
              <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />
              Send invite email via configured Gmail SMTP
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="dash-primary"
              style={{ padding: '9px 18px', borderRadius: 9, border: 'none', background: '#10756F', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
            >
              {submitting ? 'Creating Invite...' : 'Create Invite'}
            </button>
          </div>
        </form>

        {error && <p className="notice notice-error" style={{ marginTop: 12 }}>{error}</p>}

        {inviteBanner && (
          <div style={{ marginTop: 14, padding: 14, borderRadius: 10, background: '#ECFDF5', border: '1px solid #A7F3D0' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#065F46', marginBottom: 6 }}>
              Invite created for {inviteBanner.email}{' '}
              {inviteBanner.emailSent ? '— Email sent!' : `— ${inviteBanner.emailNote || 'Share this link:'}`}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="text"
                readOnly
                value={inviteBanner.url}
                style={{ flex: 1, minWidth: 240, padding: '7px 10px', borderRadius: 7, border: '1px solid #6EE7B7', background: '#FFFFFF', fontSize: 12.5 }}
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(inviteBanner.url);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                style={{ padding: '7px 14px', borderRadius: 7, border: '1px solid #10756F', background: '#10756F', color: '#FFFFFF', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}
              >
                {copiedLink ? 'Copied!' : 'Copy Link'}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="dash-card" style={{ padding: 20, marginBottom: 20, background: '#FFFFFF', borderRadius: 14, border: '1px solid #D8E6E4' }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 16, color: '#0F2E2B' }}>Team Members ({users.length})</h2>
        {users.length === 0 ? (
          <p style={{ color: '#64748B', fontSize: 13 }}>No invited team members yet. Only the .env Super Admin is active.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #E2ECEA', textAlign: 'left', color: '#5A7572', fontSize: 11.5, textTransform: 'uppercase' }}>
                  <th style={{ padding: '8px 10px' }}>Member</th>
                  <th style={{ padding: '8px 10px' }}>Role</th>
                  <th style={{ padding: '8px 10px' }}>Assigned Accounts</th>
                  <th style={{ padding: '8px 10px' }}>Sections</th>
                  <th style={{ padding: '8px 10px' }}>Status</th>
                  <th style={{ padding: '8px 10px' }}>Last Login</th>
                  <th style={{ padding: '8px 10px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                    <td style={{ padding: '10px' }}>
                      <strong style={{ color: '#0F2E2B' }}>{u.name}</strong>
                      <div style={{ fontSize: 11.5, color: '#64748B' }}>{u.email}</div>
                    </td>
                    <td style={{ padding: '10px' }}>
                      <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11.5, fontWeight: 600, background: u.role === 'SUPER_ADMIN' ? '#FEF3C7' : '#E6F7F5', color: u.role === 'SUPER_ADMIN' ? '#92400E' : '#0F766E' }}>
                        {u.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Account Manager'}
                      </span>
                    </td>
                    <td style={{ padding: '10px' }}>
                      {u.role === 'SUPER_ADMIN'
                        ? 'All Accounts'
                        : (u.account_ids || []).map((id) => accountMap.get(id) || id).join(', ') || 'None'}
                    </td>
                    <td style={{ padding: '10px', color: '#475569' }}>
                      {u.role === 'SUPER_ADMIN' ? 'All Sections' : (u.permissions || []).join(', ')}
                    </td>
                    <td style={{ padding: '10px' }}>
                      <span style={{ color: u.active ? '#047857' : '#B91C1C', fontWeight: 600 }}>
                        {u.active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td style={{ padding: '10px', color: '#64748B' }}>{fmtDate(u.last_login_at)}</td>
                    <td style={{ padding: '10px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="dash-outline" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => setEditingUser({ ...u })}>
                        Edit
                      </button>
                      <button type="button" className="dash-outline" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => toggleUserActive(u)}>
                        {u.active ? 'Disable' : 'Enable'}
                      </button>
                      <button type="button" className="prod-delete" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => deleteUser(u)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {invites.length > 0 && (
        <section className="dash-card" style={{ padding: 20, background: '#FFFFFF', borderRadius: 14, border: '1px solid #D8E6E4' }}>
          <h2 style={{ margin: '0 0 12px', fontSize: 16, color: '#0F2E2B' }}>Pending Invites ({invites.length})</h2>
          <div style={{ display: 'grid', gap: 8 }}>
            {invites.map((inv) => (
              <div key={inv.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 9, border: '1px solid #E2ECEA', background: '#F8FBFA', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <strong>{inv.name}</strong> <span style={{ color: '#64748B', fontSize: 12.5 }}>({inv.email})</span>
                  <div style={{ fontSize: 12, color: '#0F766E', marginTop: 2 }}>
                    {inv.role === 'SUPER_ADMIN'
                      ? 'Super Admin'
                      : `Accounts: ${(inv.account_ids || []).map((id) => accountMap.get(id) || id).join(', ')}`} · Expires {fmtDate(inv.expires_at)}
                  </div>
                </div>
                <button type="button" className="prod-delete" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => revokeInvite(inv.id)}>
                  Revoke
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {editingUser && (
        <div className="confirm-backdrop" onClick={() => setEditingUser(null)}>
          <div className="confirm-card" style={{ maxWidth: 480, textAlign: 'left' }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginBottom: 12 }}>Edit Access: {editingUser.name}</h2>
            <form onSubmit={saveEditUser} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 12.5, fontWeight: 600 }}>
                Role
                <select
                  value={editingUser.role}
                  onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value })}
                  style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1' }}
                >
                  <option value="MEMBER">Account Manager</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </select>
              </label>

              {editingUser.role !== 'SUPER_ADMIN' && (
                <>
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Assigned Accounts</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {accounts.map((acc) => {
                        const checked = (editingUser.account_ids || []).includes(acc.id);
                        return (
                          <label key={acc.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const cur = editingUser.account_ids || [];
                                const next = checked ? cur.filter((id) => id !== acc.id) : [...cur, acc.id];
                                setEditingUser({ ...editingUser, account_ids: next });
                              }}
                            />
                            {acc.name}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Allowed Sections</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {PERM_OPTIONS.map((perm) => {
                        const checked = (editingUser.permissions || []).includes(perm.id);
                        return (
                          <label key={perm.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const cur = editingUser.permissions || [];
                                const next = checked ? cur.filter((id) => id !== perm.id) : [...cur, perm.id];
                                setEditingUser({ ...editingUser, permissions: next });
                              }}
                            />
                            {perm.label}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div className="confirm-actions">
                <button type="button" className="dash-outline" onClick={() => setEditingUser(null)}>Cancel</button>
                <button type="submit" disabled={savingEdit} className="dash-primary" style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#10756F', color: '#FFFFFF', fontWeight: 700 }}>
                  {savingEdit ? 'Saving...' : 'Save Access'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmRemove)}
        title="Remove team member?"
        message={confirmRemove ? `Remove ${confirmRemove.name} (${confirmRemove.email}) from Team & Access? They will immediately lose dashboard access.` : ''}
        confirmLabel="Remove Member"
        tone="danger"
        busy={removingUser}
        onConfirm={confirmDeleteUser}
        onClose={() => setConfirmRemove(null)}
      />
    </div>
  );
}
