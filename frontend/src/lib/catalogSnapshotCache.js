// Tab-lifetime cache for the per-trust catalog snapshot (categories + attributes +
// products), shared across the Products pages so switching between them (or
// alt-tabbing back) doesn't re-trigger a fetch + loading spinner for data we
// already have. Invalidated explicitly wherever a product/category mutation
// happens so stale data never lingers after a real change.
const snapshotCache = new Map();

export function getCachedSnapshot(trustId) {
  if (!trustId) return null;
  return snapshotCache.get(String(trustId)) || null;
}

export function setCachedSnapshot(trustId, data) {
  if (!trustId) return;
  snapshotCache.set(String(trustId), data);
}

export function invalidateSnapshotCache(trustId) {
  if (!trustId) return;
  snapshotCache.delete(String(trustId));
}
