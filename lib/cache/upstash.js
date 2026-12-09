// High-speed Node.js in-memory cache (no external Redis dependency)
const nodeMemoryCache = new Map();
const MAX_MEM_ITEMS = 500;

function cleanMemoryCache() {
  const now = Date.now();
  for (const [k, v] of nodeMemoryCache.entries()) {
    if (v.expiresAt <= now) nodeMemoryCache.delete(k);
  }
}

export function redisConfigured() {
  return false;
}

export async function cacheGet(key) {
  const now = Date.now();
  const hit = nodeMemoryCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.value;
  }
  if (hit) nodeMemoryCache.delete(key);
  return null;
}

export async function cacheSet(key, value, ttlSeconds = 60) {
  const ttl = Math.max(1, Number(ttlSeconds) || 60);
  const now = Date.now();
  if (nodeMemoryCache.size >= MAX_MEM_ITEMS) {
    cleanMemoryCache();
    if (nodeMemoryCache.size >= MAX_MEM_ITEMS) {
      const firstKey = nodeMemoryCache.keys().next().value;
      if (firstKey) nodeMemoryCache.delete(firstKey);
    }
  }
  nodeMemoryCache.set(key, { value, expiresAt: now + (ttl * 1000) });
}

export async function withCache(key, ttlSeconds, loader) {
  const hit = await cacheGet(key);
  if (hit != null) return hit;
  const value = await loader();
  await cacheSet(key, value, ttlSeconds);
  return value;
}

export function invalidateCachePrefix(prefix) {
  for (const key of nodeMemoryCache.keys()) {
    if (key.startsWith(prefix)) {
      nodeMemoryCache.delete(key);
    }
  }
}
