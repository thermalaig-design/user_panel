import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

// Must stay in sync with the card `id`s in MenuPage.jsx's menuCards and the
// backend's MENU_FEATURE_KEYS in menuActionsController.js.
const MENU_MODULE_IDS = ["notifications", "contact-us"];
const VISIBILITY_CACHE_TTL_MS = 60 * 1000;
let visibilityCache = { trustId: null, value: true, timestamp: 0 };

export async function fetchMenuActionsByTrust(trustId) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) return {};

  const res = await fetch(`${API_BASE_URL}/menu-actions?trustId=${encodeURIComponent(cleanTrustId)}`, {
    headers: getAuthHeaders()
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.message || "Failed to fetch menu actions");
  }

  return body.data || {};
}

export async function hasVisibleMenuModules(trustId) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) return true;

  const now = Date.now();
  if (visibilityCache.trustId === cleanTrustId && now - visibilityCache.timestamp < VISIBILITY_CACHE_TTL_MS) {
    return visibilityCache.value;
  }

  try {
    const cardStates = await fetchMenuActionsByTrust(cleanTrustId);
    const anyVisible = MENU_MODULE_IDS.some((id) => cardStates[id]?.enabled !== false);
    visibilityCache = { trustId: cleanTrustId, value: anyVisible, timestamp: now };
    return anyVisible;
  } catch {
    return true;
  }
}
