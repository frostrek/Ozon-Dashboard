export const COOKIE_NAME = 'ozon_session';
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

export const ALL_PERMISSIONS = ['orders', 'products', 'scraping'];

function secret() {
  return process.env.AUTH_SECRET || '';
}

function safeEqual(left, right) {
  const a = String(left ?? '');
  const b = String(right ?? '');
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function encodeBytes(bytes) {
  let text = '';
  bytes.forEach((value) => {
    text += String.fromCharCode(value);
  });
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeJson(obj) {
  return encodeBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

function decodeJson(b64url) {
  const normalized = String(b64url || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 ? '='.repeat(4 - (normalized.length % 4)) : '';
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function sign(value) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return encodeBytes(new Uint8Array(signature));
}

export function checkCredentials(username, password) {
  const expectedUser = process.env.DASHBOARD_USERNAME || '';
  const expectedPass = process.env.DASHBOARD_PASSWORD || '';
  if (!expectedUser || !expectedPass || !secret()) return false;
  return safeEqual(username, expectedUser) && safeEqual(password, expectedPass);
}

export async function createSessionToken(user = null) {
  const exp = Date.now() + SESSION_MAX_AGE * 1000;
  if (!user) {
    const payload = {
      v: 2,
      exp,
      uid: 'env-admin',
      role: 'SUPER_ADMIN',
      name: 'Admin',
      email: process.env.DASHBOARD_USERNAME || 'admin',
      accountIds: [],
      permissions: ALL_PERMISSIONS,
    };
    const body = `v2.${encodeJson(payload)}`;
    return `${body}.${await sign(body)}`;
  }

  const payload = {
    v: 2,
    exp,
    uid: String(user.id),
    role: user.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'MEMBER',
    name: String(user.name || user.email || 'Member'),
    email: String(user.email || ''),
    accountIds: Array.isArray(user.account_ids) ? user.account_ids.map(String) : [],
    permissions: Array.isArray(user.permissions) && user.permissions.length
      ? user.permissions.map(String)
      : ALL_PERMISSIONS,
  };
  const body = `v2.${encodeJson(payload)}`;
  return `${body}.${await sign(body)}`;
}

export async function parseSessionToken(token) {
  if (!token || !secret()) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;

  if (parts[0] === 'v1') {
    const expires = Number(parts[1]);
    if (!Number.isFinite(expires) || expires < Date.now()) return null;
    const body = `${parts[0]}.${parts[1]}`;
    if (!safeEqual(await sign(body), parts[2])) return null;
    return {
      uid: 'env-admin',
      role: 'SUPER_ADMIN',
      name: 'Admin',
      email: process.env.DASHBOARD_USERNAME || 'admin',
      accountIds: [],
      permissions: ALL_PERMISSIONS,
      isAdmin: true,
    };
  }

  if (parts[0] !== 'v2') return null;
  const body = `${parts[0]}.${parts[1]}`;
  if (!safeEqual(await sign(body), parts[2])) return null;
  try {
    const payload = decodeJson(parts[1]);
    if (!payload || !Number.isFinite(Number(payload.exp)) || Number(payload.exp) < Date.now()) {
      return null;
    }
    const role = payload.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'MEMBER';
    return {
      uid: String(payload.uid || ''),
      role,
      name: String(payload.name || 'User'),
      email: String(payload.email || ''),
      accountIds: Array.isArray(payload.accountIds) ? payload.accountIds.map(String) : [],
      permissions: Array.isArray(payload.permissions) ? payload.permissions.map(String) : ALL_PERMISSIONS,
      isAdmin: role === 'SUPER_ADMIN',
    };
  } catch {
    return null;
  }
}

export async function verifySessionToken(token) {
  return Boolean(await parseSessionToken(token));
}

export function canAccessSection(session, section) {
  if (!session) return false;
  if (session.isAdmin || session.role === 'SUPER_ADMIN') return true;
  if (section === 'admin') return false;
  if (!section) return true;
  return Array.isArray(session.permissions) && session.permissions.includes(section);
}
