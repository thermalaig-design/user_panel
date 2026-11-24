const responseCache = new Map();
const inflightCache = new Map();
const STORAGE_KEY = "user_panel_response_cache_v1";
let storageLoaded = false;

function canUseStorage() {
  return typeof window !== "undefined" && typeof window.sessionStorage !== "undefined";
}

function hasValidEntry(entry) {
  return Boolean(entry) && entry.expiresAt > Date.now();
}

function loadCacheFromStorage() {
  if (storageLoaded || !canUseStorage()) return;
  storageLoaded = true;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    parsed.forEach(([key, entry]) => {
      if (key && entry) {
        responseCache.set(key, entry);
      }
    });
  } catch {
    return;
  }
}

function persistCacheToStorage() {
  if (!canUseStorage()) return;
  try {
    const serializable = [];
    for (const [key, entry] of responseCache.entries()) {
      if (entry) {
        serializable.push([key, entry]);
      }
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  } catch {
    return;
  }
}

export async function cachedQuery(key, queryFn, ttlMs = 15000) {
  loadCacheFromStorage();
  if (!key || typeof queryFn !== "function") {
    return queryFn();
  }

  const cached = responseCache.get(key);
  if (hasValidEntry(cached)) {
    return cached.value;
  }

  if (inflightCache.has(key)) {
    return inflightCache.get(key);
  }

  const promise = (async () => {
    try {
      const result = await queryFn();
      responseCache.set(key, {
        value: result,
        expiresAt: Date.now() + Math.max(500, Number(ttlMs) || 15000)
      });
      persistCacheToStorage();
      return result;
    } finally {
      inflightCache.delete(key);
    }
  })();

  inflightCache.set(key, promise);
  return promise;
}

export function peekCachedQuery(key) {
  loadCacheFromStorage();
  if (!key) return null;
  const cached = responseCache.get(key);
  return hasValidEntry(cached) ? cached.value : null;
}

export function peekStaleCachedQuery(key) {
  loadCacheFromStorage();
  if (!key) return null;
  const cached = responseCache.get(key);
  return cached?.value || null;
}

export function primeCachedQuery(key, value, ttlMs = 15000) {
  loadCacheFromStorage();
  if (!key) return value;
  responseCache.set(String(key), {
    value,
    expiresAt: Date.now() + Math.max(500, Number(ttlMs) || 15000)
  });
  persistCacheToStorage();
  return value;
}

export function invalidateCache(keyPrefix) {
  loadCacheFromStorage();
  if (!keyPrefix) return;
  const prefix = String(keyPrefix);
  for (const key of responseCache.keys()) {
    if (String(key).startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
  for (const key of inflightCache.keys()) {
    if (String(key).startsWith(prefix)) {
      inflightCache.delete(key);
    }
  }
  persistCacheToStorage();
}

// Drops every cached response (memory, in-flight and sessionStorage copy),
// e.g. when the active trust changes.
export function clearAllCachedQueries() {
  responseCache.clear();
  inflightCache.clear();
  storageLoaded = true;
  if (!canUseStorage()) return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    return;
  }
}
