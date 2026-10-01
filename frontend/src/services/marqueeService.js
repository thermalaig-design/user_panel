import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

export async function fetchMarqueeUpdates(trustId, userId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";

  const payload = await cachedQuery(
    `marquee:list:${trustId}:${userId}`,
    async () => {
      const res = await fetch(`${API_BASE_URL}/marquee-updates${query}`, { headers: getAuthHeaders() });
      const parsed = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(parsed.message || "Failed to fetch marquee updates");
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

export async function createMarqueeUpdate({ trustId, userId, message, priority, isActive = true }) {
  const res = await fetch(`${API_BASE_URL}/marquee-updates`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, message, priority, isActive })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to create marquee update");
  invalidateCache(`marquee:list:${trustId}:${userId}`);
  return payload.data;
}

export async function updateMarqueeUpdate(id, { trustId, userId, message, priority }) {
  const res = await fetch(`${API_BASE_URL}/marquee-updates/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, message, priority })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to update marquee update");
  invalidateCache(`marquee:list:${trustId}:${userId}`);
  return payload.data;
}

export async function toggleMarqueeUpdateStatus(id, { trustId, userId, isActive }) {
  const res = await fetch(`${API_BASE_URL}/marquee-updates/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, isActive })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to update marquee status");
  invalidateCache(`marquee:list:${trustId}:${userId}`);
  return payload.data;
}

export async function deleteMarqueeUpdate(id, { trustId, userId }) {
  const res = await fetch(`${API_BASE_URL}/marquee-updates/${id}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to delete marquee update");
  invalidateCache(`marquee:list:${trustId}:${userId}`);
  return payload;
}
