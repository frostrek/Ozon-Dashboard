import { NextResponse } from 'next/server';
import { COOKIE_NAME, SESSION_MAX_AGE, checkCredentials, createSessionToken } from '../../../../lib/auth';

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  if (!checkCredentials(body.username, body.password)) {
    return NextResponse.json({ error: 'Wrong username or password.' }, { status: 401 });
  }

  const forwardedProto = request.headers.get('x-forwarded-proto') || '';
  const isHttps = forwardedProto.split(',')[0].trim() === 'https' || request.url.startsWith('https://');

  const response = NextResponse.json({ success: true });
  response.cookies.set(COOKIE_NAME, await createSessionToken(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: SESSION_MAX_AGE,
  });
  return response;
}
