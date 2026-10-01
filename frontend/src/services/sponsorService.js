import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

export async function fetchSponsors(trustId, userId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const payload = await cachedQuery(
    `sponsors:list:${trustId}:${userId}`,
    async () => {
      const res = await fetch(`${API_BASE_URL}/sponsors?${params.toString()}`, { headers: getAuthHeaders() });
      const parsed = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(parsed.message || "Failed to fetch sponsors");
      return parsed;
    },
    15000
  );
  return {
    data: payload.data || [],
    summary: payload.summary || { total: 0, my: 0, others: 0, active: 0, inactive: 0 },
    permissions: payload.permissions || { can_view: false, can_add: false, can_edit: false, can_delete: false }
  };
}

export async function uploadSponsorImage(value, { trustId, userId, name = "" } = {}) {
  const res = await fetch(`${API_BASE_URL}/sponsors/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ value, trustId, userId, name })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to upload sponsor image");
  return payload.data;
}

export async function createSponsor(sponsor) {
  const res = await fetch(`${API_BASE_URL}/sponsors`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(sponsor)
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to create sponsor");
  invalidateCache(`sponsors:list:${sponsor?.trustId}:`);
  return payload.data;
}

export async function updateSponsor(id, sponsor) {
  const res = await fetch(`${API_BASE_URL}/sponsors/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(sponsor)
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to update sponsor");
  invalidateCache(`sponsors:list:${sponsor?.trustId}:`);
  return payload.data;
}

export async function updateSponsorFlash(id, flash) {
  const res = await fetch(`${API_BASE_URL}/sponsors/${id}/flash`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(flash)
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to update sponsor flash");
  invalidateCache(`sponsors:list:${flash?.trustId}:`);
  return payload.data;
}

export async function removeSponsorFlash(id, trustId, userId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE_URL}/sponsors/${id}/flash${suffix}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to remove sponsor flash");
  invalidateCache(`sponsors:list:${trustId}:`);
  return payload.data;
}
