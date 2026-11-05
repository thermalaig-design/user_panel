import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

// Must stay in sync with the card `id`s in QuickAccessModuleCards.jsx's
// quickActionCards and the backend's QUICK_ACTION_FEATURE_KEYS in
// quickActionsController.js.
const QUICK_ACTION_MODULE_IDS = [
  "noticeboard",
  "events",
  "facilities",
  "achievements",
  "donations",
  "executive-bodies",
  "directory-display"
];
const VISIBILITY_CACHE_TTL_MS = 60 * 1000;
let visibilityCache = { trustId: null, value: true, timestamp: 0 };
// Last card states per trust, so the Quick Actions page can paint instantly on
// revisits and refresh in the background.
const cardStatesCache = new Map();

export function getCachedQuickActions(trustId) {
  return cardStatesCache.get(String(trustId || "").trim()) || null;
}

export async function fetchQuickActionsByTrust(trustId) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) return {};

  const res = await fetch(`${API_BASE_URL}/quick-actions?trustId=${encodeURIComponent(cleanTrustId)}`, {
    headers: getAuthHeaders()
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.message || "Failed to fetch quick actions");
  }

  const data = body.data || {};
  cardStatesCache.set(cleanTrustId, data);
  return data;
}

export async function hasVisibleQuickActionsModules(trustId, { force = false } = {}) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) return true;

  const now = Date.now();
  if (!force && visibilityCache.trustId === cleanTrustId && now - visibilityCache.timestamp < VISIBILITY_CACHE_TTL_MS) {
    return visibilityCache.value;
  }

  try {
    const cardStates = await fetchQuickActionsByTrust(cleanTrustId);
    const anyVisible = QUICK_ACTION_MODULE_IDS.some((id) => cardStates[id]?.enabled !== false);
    visibilityCache = { trustId: cleanTrustId, value: anyVisible, timestamp: now };
    return anyVisible;
  } catch {
    return true;
  }
}
