import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const VISIBILITY_CACHE_TTL_MS = 60 * 1000;
let visibilityCache = { trustId: null, value: false, timestamp: 0 };

export async function hasVisibleProductsTab(trustId) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) return false;

  const now = Date.now();
  if (visibilityCache.trustId === cleanTrustId && now - visibilityCache.timestamp < VISIBILITY_CACHE_TTL_MS) {
    return visibilityCache.value;
  }

  try {
    const res = await fetch(`${API_BASE_URL}/products/tab-visibility?trustId=${encodeURIComponent(cleanTrustId)}`, {
      headers: getAuthHeaders()
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || "Failed to fetch products tab visibility");

    const visible = Boolean(body?.visible);
    visibilityCache = { trustId: cleanTrustId, value: visible, timestamp: now };
    return visible;
  } catch {
    return false;
  }
}
