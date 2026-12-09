import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';
import { requireApiSession } from '../../../../lib/rbac';
import { ALL_PERMISSIONS } from '../../../../lib/auth';
import { generateInviteToken, hashInviteToken } from '../../../../lib/password';
import { sendInviteEmail } from '../../../../lib/team/sendInviteEmail';
import { recordAuditLog } from '../../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';

function buildBaseUrl(request) {
  const envUrl = String(process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || 'localhost:3000';
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
    || (request.url.startsWith('https://') ? 'https' : 'http');
  return `${proto}://${host}`;
}

export async function POST(request) {
  const { session, response } = await requireApiSession('admin');
  if (response) return response;

  const body = await request.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const role = body.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'MEMBER';
  const accountIds = Array.isArray(body.accountIds)
    ? [...new Set(body.accountIds.map((id) => String(id || '').trim()).filter(Boolean))]
    : [];
  const rawPerms = Array.isArray(body.permissions)
    ? body.permissions.map((p) => String(p || '').trim()).filter((p) => ALL_PERMISSIONS.includes(p))
    : [];
  const permissions = rawPerms.length ? [...new Set(rawPerms)] : [...ALL_PERMISSIONS];
  const sendEmail = body.sendEmail !== false;

  if (!email || !email.includes('@')) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  }
  if (!name) {
    return NextResponse.json({ error: 'Enter the team member name.' }, { status: 400 });
  }
  if (role !== 'SUPER_ADMIN' && accountIds.length === 0) {
    return NextResponse.json({ error: 'Select at least one Ozon account to assign.' }, { status: 400 });
  }

  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) {
    return NextResponse.json({ error: 'A user with this email already exists.' }, { status: 409 });
  }

  const accounts = accountIds.length
    ? await prisma.account.findMany({ where: { id: { in: accountIds } }, select: { id: true, name: true } })
    : [];

  // Invalidate any previous unaccepted invites for this email
  await prisma.userInvite.deleteMany({
    where: { email, accepted_at: null },
  });

  const token = generateInviteToken();
  const tokenHash = hashInviteToken(token);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const invite = await prisma.userInvite.create({
    data: {
      token_hash: tokenHash,
      email,
      name,
      role,
      account_ids: role === 'SUPER_ADMIN' ? [] : accounts.map((a) => a.id),
      permissions: role === 'SUPER_ADMIN' ? [...ALL_PERMISSIONS] : permissions,
      expires_at: expiresAt,
      created_by: session.email || session.name || 'Admin',
    },
  });

  const inviteUrl = `${buildBaseUrl(request)}/invite/${token}`;
  let emailResult = { sent: false, reason: 'Email skipped' };
  if (sendEmail) {
    emailResult = await sendInviteEmail({
      to: email,
      name,
      inviteUrl,
      accountNames: accounts.map((a) => a.name),
      permissions: invite.permissions,
    });
  }

  await recordAuditLog({
    session,
    request,
    category: 'TEAM',
    action: 'Invited team member',
    summary: `Invited ${name} (${email}) as ${role === 'SUPER_ADMIN' ? 'Super Admin' : 'Account Manager'} for ${accounts.map((a) => a.name).join(', ') || 'All Accounts'}.`,
    accountName: accounts.map((a) => a.name).join(', ') || 'All Accounts',
    metadata: { email, role, permissions: invite.permissions, emailSent: emailResult.sent },
  });

  return NextResponse.json({
    invite: {
      id: invite.id,
      email: invite.email,
      name: invite.name,
      role: invite.role,
      account_ids: invite.account_ids,
      permissions: invite.permissions,
      expires_at: invite.expires_at,
    },
    inviteUrl,
    emailSent: emailResult.sent,
    emailNote: emailResult.reason || '',
  });
}

export async function DELETE(request) {
  const { session, response } = await requireApiSession('admin');
  if (response) return response;

  const url = new URL(request.url);
  const id = String(url.searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'Invite id is required.' }, { status: 400 });

  const deleted = await prisma.userInvite.delete({ where: { id } }).catch(() => null);
  if (deleted) {
    await recordAuditLog({
      session,
      request,
      category: 'TEAM',
      action: 'Revoked team invite',
      summary: `Revoked pending invite for ${deleted.name} (${deleted.email}).`,
    });
  }

  return NextResponse.json({ success: true });
}
