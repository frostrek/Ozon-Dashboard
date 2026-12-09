import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { COOKIE_NAME, parseSessionToken, canAccessSection, ALL_PERMISSIONS } from './auth';
import { prisma } from './prisma';

/**
 * Resolves the current authenticated session on the server (Server Components & API routes).
 * Re-validates DB users against MongoDB so deactivated/edited users take effect immediately.
 */
export async function getServerSession() {
  const token = cookies().get(COOKIE_NAME)?.value;
  const parsed = await parseSessionToken(token);
  if (!parsed) return null;

  if (parsed.uid === 'env-admin') {
    return {
      ...parsed,
      isAdmin: true,
      allowedAccountIds: null, // null = unrestricted (all accounts)
      permissions: ALL_PERMISSIONS,
    };
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: parsed.uid },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      active: true,
      account_ids: true,
      permissions: true,
    },
  });

  if (!dbUser || !dbUser.active) return null;

  const isAdmin = dbUser.role === 'SUPER_ADMIN';
  return {
    uid: dbUser.id,
    email: dbUser.email,
    name: dbUser.name,
    role: dbUser.role,
    isAdmin,
    accountIds: dbUser.account_ids || [],
    allowedAccountIds: isAdmin ? null : (dbUser.account_ids || []),
    permissions: isAdmin ? ALL_PERMISSIONS : (dbUser.permissions || []),
  };
}

/**
 * Checks whether the session may access a section ('orders' | 'products' | 'scraping' | 'admin').
 */
export function hasSectionAccess(session, section) {
  return canAccessSection(session, section);
}

/**
 * Checks whether the session may access a specific Ozon seller account ID.
 */
export function canAccessAccount(session, accountId) {
  if (!session) return false;
  if (session.isAdmin || session.allowedAccountIds === null) return true;
  if (!accountId) return false;
  return session.allowedAccountIds.includes(String(accountId));
}

/**
 * Resolves a requested account filter ('all' or specific id) into a safe Prisma account_id filter.
 * Returns { ok: true, filter: string | { in: string[] } | undefined, accountParam: string }
 * or { ok: false, status: 403, error: string } when the user requests an unassigned account.
 */
export function resolveAccountScope(session, requestedAccount = 'all') {
  const req = String(requestedAccount || '').trim();
  if (!session) {
    return { ok: false, status: 401, error: 'Sign in required.' };
  }
  if (session.isAdmin || session.allowedAccountIds === null) {
    const filter = req && req !== 'all' ? req : undefined;
    return { ok: true, filter, accountParam: req || 'all' };
  }

  const allowed = session.allowedAccountIds;
  if (!allowed.length) {
    return { ok: true, filter: { in: [] }, accountParam: 'all', empty: true };
  }

  if (req && req !== 'all') {
    if (!allowed.includes(req)) {
      return { ok: false, status: 403, error: 'You do not have access to this Ozon account.' };
    }
    return { ok: true, filter: req, accountParam: req };
  }

  if (allowed.length === 1) {
    return { ok: true, filter: allowed[0], accountParam: allowed[0] };
  }

  return { ok: true, filter: { in: allowed }, accountParam: 'all' };
}

/**
 * Convenience guard for API route handlers.
 * Returns { session } on success or { response: NextResponse } on 401/403.
 */
export async function requireApiSession(section = null) {
  const session = await getServerSession();
  if (!session) {
    return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) };
  }
  if (section && !hasSectionAccess(session, section)) {
    return { response: NextResponse.json({ error: 'You do not have permission for this section.' }, { status: 403 }) };
  }
  return { session };
}
