import { NextResponse } from 'next/server';
import { prisma } from '../../../../../lib/prisma';
import { COOKIE_NAME, SESSION_MAX_AGE, createSessionToken } from '../../../../../lib/auth';
import { hashInviteToken, hashPassword } from '../../../../../lib/password';
import { recordAuditLog } from '../../../../../lib/audit/recordAuditLog';

export const dynamic = 'force-dynamic';

export async function GET(_request, { params }) {
  const token = String(params?.token || '').trim();
  if (!token) return NextResponse.json({ error: 'Invalid invite link.' }, { status: 400 });

  const invite = await prisma.userInvite.findUnique({
    where: { token_hash: hashInviteToken(token) },
  });

  if (!invite || invite.accepted_at || invite.expires_at < new Date()) {
    return NextResponse.json({ error: 'This invite link is invalid or has expired.' }, { status: 404 });
  }

  const accounts = invite.account_ids.length
    ? await prisma.account.findMany({
      where: { id: { in: invite.account_ids } },
      select: { id: true, name: true },
    })
    : [];

  return NextResponse.json({
    invite: {
      email: invite.email,
      name: invite.name,
      role: invite.role,
      permissions: invite.permissions,
      accounts,
      created_by: invite.created_by || 'Admin',
      expires_at: invite.expires_at,
    },
  });
}

export async function POST(request, { params }) {
  const token = String(params?.token || '').trim();
  if (!token) return NextResponse.json({ error: 'Invalid invite link.' }, { status: 400 });

  const body = await request.json().catch(() => ({}));
  const password = String(body.password || '');
  const nameOverride = String(body.name || '').trim();

  if (password.length < 6) {
    return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
  }

  const tokenHash = hashInviteToken(token);
  const invite = await prisma.userInvite.findUnique({ where: { token_hash: tokenHash } });
  if (!invite || invite.accepted_at || invite.expires_at < new Date()) {
    return NextResponse.json({ error: 'This invite link is invalid or has expired.' }, { status: 404 });
  }

  const existing = await prisma.user.findUnique({ where: { email: invite.email } });
  if (existing) {
    return NextResponse.json({ error: 'An account with this email already exists. Please sign in.' }, { status: 409 });
  }

  const user = await prisma.user.create({
    data: {
      email: invite.email,
      name: nameOverride || invite.name,
      password_hash: hashPassword(password),
      role: invite.role,
      active: true,
      account_ids: invite.account_ids,
      permissions: invite.permissions,
      invited_by: invite.created_by || 'Admin',
      last_login_at: new Date(),
    },
  });

  await prisma.userInvite.update({
    where: { id: invite.id },
    data: { accepted_at: new Date() },
  });

  await recordAuditLog({
    actor: { uid: user.id, name: user.name, email: user.email, role: user.role },
    request,
    category: 'TEAM',
    action: 'Accepted team invite',
    summary: `${user.name} (${user.email}) accepted invite and joined as ${user.role}.`,
    metadata: { permissions: user.permissions, accountIds: user.account_ids },
  });

  const forwardedProto = request.headers.get('x-forwarded-proto') || '';
  const isHttps = forwardedProto.split(',')[0].trim() === 'https' || request.url.startsWith('https://');

  const response = NextResponse.json({ success: true });
  response.cookies.set(COOKIE_NAME, await createSessionToken(user), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });
  return response;
}
