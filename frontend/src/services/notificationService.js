const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

const ALLOWED_AUDIENCES = new Set(["all", "Trustee", "Patron", "Doctor", "Employee"]);
const AUDIENCE_BY_KEY = new Map(
  [...ALLOWED_AUDIENCES].map((audience) => [audience.toLowerCase(), audience])
);

function normalizeType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "vip" ? "vip" : "general";
}

function normalizeAudience(value) {
  const normalized = String(value || "").trim();
  return AUDIENCE_BY_KEY.get(normalized.toLowerCase()) || "all";
}

export async function fetchNotifications(trustId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  const query = params.toString() ? `?${params.toString()}` : "";

  const res = await fetch(`${API_BASE_URL}/notifications${query}`);
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload.message || "Failed to fetch notifications");
  }

  return payload.data || [];
}

export async function createNotification({ trustId, userId, title, message, type, targetAudience, isRead }) {
  const res = await fetch(`${API_BASE_URL}/notifications`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      trustId,
      userId,
      title,
      message,
      type: normalizeType(type),
      targetAudience: normalizeAudience(targetAudience),
      isRead: isRead === true
    })
  });
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload.message || "Failed to create notification");
  }

  return payload.data;
}
