const CACHE_PREFIX = "module-cache:";
const memoryCache = new Map();

function now() {
  return Date.now();
}

export function readModuleCache(key, maxAgeMs = 5 * 60 * 1000) {
  const memo = memoryCache.get(key);
  if (memo && now() - memo.savedAt <= maxAgeMs) {
    return memo.value;
  }

  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || now() - Number(parsed.savedAt || 0) > maxAgeMs) return null;
    memoryCache.set(key, { value: parsed.value, savedAt: parsed.savedAt });
    return parsed.value;
  } catch {
    return null;
  }
}

export function peekStaleModuleCache(key) {
  const memo = memoryCache.get(key);
  if (memo) {
    return memo.value;
  }

  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.value || null;
  } catch {
    return null;
  }
}

export function writeModuleCache(key, value) {
  const record = { value, savedAt: now() };
  memoryCache.set(key, record);
  try {
    sessionStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(record));
  } catch {
    return;
  }
}

export function removeModuleCache(key) {
  memoryCache.delete(key);
  try {
    sessionStorage.removeItem(`${CACHE_PREFIX}${key}`);
  } catch {
    return;
  }
}

export function clearAllModuleCache() {
  memoryCache.clear();
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(CACHE_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {
    return;
  }
}
