import { NextResponse } from 'next/server';
import { COOKIE_NAME, SESSION_MAX_AGE, checkCredentials, createSessionToken } from '../../../../lib/auth';
import { prisma } from '../../../../lib/prisma';
import { verifyPassword } from '../../../../lib/password';
import { recordAuditLog } from '../../../../lib/audit/recordAuditLog';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const identifier = String(body.username || '').trim();
  const password = String(body.password || '');

  let sessionUser = null;

  if (!checkCredentials(identifier, password)) {
    const email = identifier.toLowerCase();
    const dbUser = email
      ? await prisma.user.findUnique({ where: { email } }).catch(() => null)
      : null;

    if (!dbUser || !dbUser.active || !verifyPassword(password, dbUser.password_hash)) {
      return NextResponse.json({ error: 'Wrong email/username or password.' }, { status: 401 });
    }

    await prisma.user.update({
      where: { id: dbUser.id },
      data: { last_login_at: new Date() },
    }).catch(() => {});

    sessionUser = dbUser;
  }

  const forwardedProto = request.headers.get('x-forwarded-proto') || '';
  const isHttps = forwardedProto.split(',')[0].trim() === 'https' || request.url.startsWith('https://');

  await recordAuditLog({
    actor: sessionUser
      ? { uid: sessionUser.id, name: sessionUser.name, email: sessionUser.email, role: sessionUser.role }
      : { uid: 'env-admin', name: 'Admin', email: process.env.DASHBOARD_USERNAME || 'admin', role: 'SUPER_ADMIN' },
    request,
    category: 'AUTH',
    action: 'Signed in to dashboard',
    summary: `${sessionUser ? sessionUser.name : 'Admin'} (${sessionUser ? sessionUser.email : (process.env.DASHBOARD_USERNAME || 'admin')}) signed in.`,
  });

  const response = NextResponse.json({ success: true });
  response.cookies.set(COOKIE_NAME, await createSessionToken(sessionUser), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });
  return response;
}
