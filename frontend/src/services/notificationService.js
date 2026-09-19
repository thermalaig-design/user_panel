import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

const ALLOWED_AUDIENCE_TYPES = new Set(["all", "role", "users"]);
const ALLOWED_CLICK_ACTIONS = new Set([
  "none",
  "noticeboard",
  "events",
  "gallery",
  "directory",
  "donations",
  "facilities",
  "achievements",
  "executive_body",
  "contact_us"
]);

function normalizeAudienceType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ALLOWED_AUDIENCE_TYPES.has(normalized) ? normalized : "all";
}

function normalizeClickAction(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ALLOWED_CLICK_ACTIONS.has(normalized) ? normalized : "none";
}

function normalizeAudiencePayload(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return { raw: value };
    }
  }
  return {};
}

function toIsoDateTime(value) {
  const clean = String(value || "").trim();
  if (!clean) return null;
  const parsed = new Date(clean);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export async function fetchNotifications(trustId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  const userId = String(localStorage.getItem("userId") || "").trim();
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";
  const payload = await cachedQuery(
    `notifications:list:${trustId}:${userId}`,
    async () => {
      const res = await fetch(`${API_BASE_URL}/notifications${query}`, { headers: getAuthHeaders() });
      const parsed = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(parsed.message || "Failed to fetch notifications");
      }
      return parsed;
    },
    15000
  );

  return {
    data: payload.data || [],
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function createNotification({
  trustId,
  userId,
  title,
  message,
  audienceType,
  audiencePayload,
  clickAction,
  expiresAt
}) {
  const res = await fetch(`${API_BASE_URL}/notifications`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      trustId,
      userId,
      title,
      message,
      audienceType: normalizeAudienceType(audienceType),
      audiencePayload: normalizeAudiencePayload(audiencePayload),
      clickAction: normalizeClickAction(clickAction),
      expiresAt: toIsoDateTime(expiresAt)
    })
  });
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload.message || "Failed to create notification");
  }
  invalidateCache(`notifications:list:${trustId}:`);

  return payload.data;
}

export async function updateNotification(id, {
  trustId,
  userId,
  title,
  message,
  audienceType,
  audiencePayload,
  clickAction,
  expiresAt
}) {
  const res = await fetch(`${API_BASE_URL}/notifications/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      trustId,
      userId,
      title,
      message,
      audienceType: normalizeAudienceType(audienceType),
      audiencePayload: normalizeAudiencePayload(audiencePayload),
      clickAction: normalizeClickAction(clickAction),
      expiresAt: toIsoDateTime(expiresAt)
    })
  });
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload.message || "Failed to update notification");
  }
  invalidateCache(`notifications:list:${trustId}:`);

  return payload.data;
}

export async function deleteNotification(id, trustId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";

  const res = await fetch(`${API_BASE_URL}/notifications/${id}${query}`, {
    method: "DELETE",
    headers: getAuthHeaders()
  });
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload.message || "Failed to delete notification");
  }
  invalidateCache(`notifications:list:${trustId}:`);
}
