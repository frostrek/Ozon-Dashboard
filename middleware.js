import { NextResponse } from 'next/server';
import { COOKIE_NAME, parseSessionToken, canAccessSection } from './lib/auth';

const OPEN_PATHS = new Set(['/login', '/api/auth/login', '/api/health']);

function requiredSectionForPath(pathname) {
  if (
    pathname.startsWith('/team') ||
    pathname.startsWith('/audit-logs') ||
    pathname.startsWith('/accounts') ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/api/team') ||
    pathname.startsWith('/api/audit-logs') ||
    pathname.startsWith('/api/accounts') ||
    pathname.startsWith('/api/settings') ||
    pathname.startsWith('/api/orders/dispatch')
  ) {
    return 'admin';
  }
  if (
    pathname.startsWith('/orders') ||
    pathname.startsWith('/api/orders') ||
    pathname.startsWith('/api/labels') ||
    pathname.startsWith('/api/notifications')
  ) {
    return 'orders';
  }
  if (
    pathname.startsWith('/products') ||
    pathname.startsWith('/api/products')
  ) {
    return 'products';
  }
  if (
    pathname.startsWith('/catalog') ||
    pathname.startsWith('/api/catalog') ||
    pathname.startsWith('/api/catalog-jobs')
  ) {
    return 'scraping';
  }
  return null;
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/invite/') || pathname.startsWith('/api/auth/invite/')) {
    return NextResponse.next();
  }

  const session = await parseSessionToken(request.cookies.get(COOKIE_NAME)?.value);
  const signedIn = Boolean(session);

  if (pathname === '/login' && signedIn) {
    return NextResponse.redirect(new URL('/', request.url));
  }
  if (OPEN_PATHS.has(pathname)) return NextResponse.next();

  if (!signedIn) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const section = requiredSectionForPath(pathname);
  if (section && !canAccessSection(session, section)) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'You do not have permission for this section.' }, { status: 403 });
    }
    return NextResponse.redirect(new URL('/', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
