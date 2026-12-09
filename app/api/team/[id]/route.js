import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { requireApiSession } from '../../../../lib/rbac';
import { ALL_PERMISSIONS } from '../../../../lib/auth';
import { recordAuditLog } from '../../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';

export async function PATCH(request, { params }) {
  const { session, response } = await requireApiSession('admin');
  if (response) return response;

  const id = String(params?.id || '').trim();
  if (!id) return NextResponse.json({ error: 'User id is required.' }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const data = {};

  if (typeof body.name === 'string' && body.name.trim()) {
    data.name = body.name.trim();
  }
  if (typeof body.active === 'boolean') {
    data.active = body.active;
  }
  if (body.role === 'SUPER_ADMIN' || body.role === 'MEMBER') {
    data.role = body.role;
  }
  if (Array.isArray(body.accountIds)) {
    data.account_ids = [...new Set(body.accountIds.map((v) => String(v || '').trim()).filter(Boolean))];
  }
  if (Array.isArray(body.permissions)) {
    const clean = [...new Set(body.permissions.map((p) => String(p || '').trim()).filter((p) => ALL_PERMISSIONS.includes(p)))];
    if (clean.length) data.permissions = clean;
  }

  if (data.role === 'MEMBER' && Array.isArray(data.account_ids) && data.account_ids.length === 0) {
    return NextResponse.json({ error: 'Assign at least one Ozon account for non-admin members.' }, { status: 400 });
  }

  const updated = await prisma.user.update({
    where: { id },
    data,
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      account_ids: true,
      permissions: true,
      last_login_at: true,
      created_at: true,
    },
  });

  await recordAuditLog({
    session,
    request,
    category: 'TEAM',
    action: typeof body.active === 'boolean' && Object.keys(data).length === 1
      ? (body.active ? 'Enabled team member' : 'Disabled team member')
      : 'Updated team member access',
    summary: `Updated ${updated.name} (${updated.email}): role=${updated.role}, active=${updated.active}, permissions=${(updated.permissions || []).join(', ')}.`,
    metadata: { targetUserId: updated.id, accountIds: updated.account_ids, permissions: updated.permissions },
  });

  return NextResponse.json({ user: updated });
}

export async function DELETE(request, { params }) {
  const { session, response } = await requireApiSession('admin');
  if (response) return response;

  const id = String(params?.id || '').trim();
  if (!id) return NextResponse.json({ error: 'User id is required.' }, { status: 400 });
  if (id === session.uid) {
    return NextResponse.json({ error: 'You cannot delete your own account.' }, { status: 400 });
  }

  const deleted = await prisma.user.delete({ where: { id } }).catch(() => null);
  if (deleted) {
    await recordAuditLog({
      session,
      request,
      category: 'TEAM',
      action: 'Removed team member',
      summary: `Removed team member ${deleted.name} (${deleted.email}).`,
    });
  }
  return NextResponse.json({ success: true });
}
