const responseCache = new Map();

export async function getOrSetServerCache(key, resolver, ttlMs = 30_000) {
  const normalizedKey = String(key || "").trim();
  if (!normalizedKey) {
    return resolver();
  }

  const now = Date.now();
  const cachedEntry = responseCache.get(normalizedKey);

  if (cachedEntry && cachedEntry.expiresAt > now) {
    return cachedEntry.value;
  }

  const value = await resolver();
  responseCache.set(normalizedKey, {
    value,
    expiresAt: now + Math.max(0, Number(ttlMs) || 0)
  });

  return value;
}

export function invalidateServerCache(prefix = "") {
  const normalizedPrefix = String(prefix || "").trim();

  if (!normalizedPrefix) {
    responseCache.clear();
    return;
  }

  for (const key of responseCache.keys()) {
    if (key.startsWith(normalizedPrefix)) {
      responseCache.delete(key);
    }
  }
}
