// Tab-lifetime, trust-scoped cache for per-page data that doesn't change unless
// an admin edits it (theme, app settings, feature toggles, terms, category
// hierarchy, ...). Each page picks its own namespace so unrelated pages never
// collide, while all of them share the same get/set/invalidate shape as
// catalogSnapshotCache.
const cache = new Map();

function makeKey(namespace, trustId) {
  return `${namespace}:${String(trustId)}`;
}

export function getCachedPageData(namespace, trustId) {
  if (!trustId) return null;
  return cache.get(makeKey(namespace, trustId)) ?? null;
}

export function setCachedPageData(namespace, trustId, data) {
  if (!trustId) return;
  cache.set(makeKey(namespace, trustId), data);
}

export function invalidateCachedPageData(namespace, trustId) {
  if (!trustId) return;
  cache.delete(makeKey(namespace, trustId));
}
