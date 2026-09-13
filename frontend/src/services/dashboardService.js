import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function parseResponse(res, fallbackMessage) {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.message || fallbackMessage);
  }
  return payload;
}

function normalizeList(items = []) {
  return Array.isArray(items) ? items : [];
}

export async function fetchDashboard(trustId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);

  const key = `dashboard:${trustId}:${userId}`;
  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/dashboard?${params.toString()}`, { headers: getAuthHeaders() });
      return parseResponse(res, "Failed to fetch dashboard");
    },
    15000
  );

  return {
    data: {
      trust_id: payload.data?.trust_id || trustId || null,
      total_members: Number(payload.data?.total_members || 0),
      panel_users: Number(payload.data?.panel_users || 0),
      live_events: Number(payload.data?.live_events || 0),
      elected_members: Number(payload.data?.elected_members || 0),
      committee_members: Number(payload.data?.committee_members || 0),
      gallery_uploads: Number(payload.data?.gallery_uploads || 0),
      announcements_sent: Number(payload.data?.announcements_sent || 0),
      updated_at: payload.data?.updated_at || null,
      recent_notices: normalizeList(payload.data?.recent_notices),
      upcoming_events: normalizeList(payload.data?.upcoming_events)
    },
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export function invalidateDashboardCache(trustId = "", userId = "") {
  invalidateCache(`dashboard:${trustId}:${userId}`);
  invalidateCache("dashboard:");
  invalidateCache(`dashboard:app-downloads:${trustId}`);
}

export function getAppDownloadsCacheKey(trustId = "") {
  return `dashboard:app-downloads:${String(trustId || "").trim()}`;
}

export async function fetchAppDownloadsSummary(trustId = "") {
  const resolvedTrustId = String(trustId || "").trim();
  const params = new URLSearchParams();
  if (resolvedTrustId) params.set("trustId", resolvedTrustId);
  const cacheKey = getAppDownloadsCacheKey(resolvedTrustId);

  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/dashboard/app-downloads?${params.toString()}`, {
        headers: getAuthHeaders()
      });
      return parseResponse(res, "Failed to fetch app downloads");
    },
    15000
  );

  return payload;
}

export async function fetchProductsOverview(trustId = "") {
  const resolvedTrustId = String(trustId || "").trim();
  if (!resolvedTrustId) {
    return {
      total_products: 0,
      orders_this_month: 0,
      most_sold_product: null
    };
  }

  const cacheKey = `dashboard:products-overview:${resolvedTrustId}`;
  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/dashboard/products-overview?trustId=${encodeURIComponent(resolvedTrustId)}`, {
        headers: getAuthHeaders()
      });
      return parseResponse(res, "Failed to fetch products overview");
    },
    15000
  );

  return {
    total_products: Number(payload.data?.total_products || 0),
    orders_this_month: Number(payload.data?.orders_this_month || 0),
    most_sold_product: payload.data?.most_sold_product || null
  };
}

export async function downloadAppDownloadsCsv(group) {
  const trust = (() => {
    try {
      const raw = localStorage.getItem("selectedTrust");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  })();

  const params = new URLSearchParams();
  params.set("group", group);
  if (trust?.id) params.set("trustId", trust.id);

  const res = await fetch(`${API_BASE_URL}/dashboard/app-downloads/export?${params.toString()}`, {
    headers: getAuthHeaders()
  });

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(payload.message || "Failed to download CSV");
  }

  return res.blob();
}
