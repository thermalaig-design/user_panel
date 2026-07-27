import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function normalizeFacility(row = {}) {
  const normalizedStatus = String(row.status || "active").trim().toLowerCase();
  const normalizedType = String(row.type || "general").trim().toLowerCase();
  let attachments = row.attachments || [];
  if (typeof attachments === "string") {
    try {
      attachments = JSON.parse(attachments);
    } catch {
      attachments = [attachments];
    }
  }
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    type: normalizedType === "vip" ? "vip" : "general",
    name: row.name || "",
    description: row.description || "",
    attachments: Array.isArray(attachments) ? attachments : [],
    status: normalizedStatus === "inactive" ? "paused" : normalizedStatus,
    created_by: row.created_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
    size: Number.isFinite(Number(row.size)) ? Number(row.size) : null
  };
}

async function readPayload(res, fallbackMessage) {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.message || fallbackMessage);
  }
  return payload;
}

export async function fetchFacilitiesByTrust({ trustId, userId = "", search = "", sortBy = "newest", status = "all", type = "all", bypassCache = false }) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  if (search) params.set("search", search);
  if (sortBy) params.set("sortBy", sortBy);
  if (status) params.set("status", status);
  if (type) params.set("type", type);

  const key = `facilities:list:${trustId}:${userId}:${search}:${sortBy}:${status}:${type}`;
  const payload = bypassCache
    ? await (async () => {
        const res = await fetch(`${API_BASE_URL}/facilities?${params.toString()}`, { headers: getAuthHeaders() });
        return readPayload(res, "Failed to fetch facilities");
      })()
    : await cachedQuery(
        key,
        async () => {
          const res = await fetch(`${API_BASE_URL}/facilities?${params.toString()}`, { headers: getAuthHeaders() });
          return readPayload(res, "Failed to fetch facilities");
        },
        15000
      );

  return {
    data: (payload.data || []).map(normalizeFacility),
    summary: payload.summary || { all: 0, active: 0, paused: 0, general: 0, vip: 0 },
    totalSizeKb: Number.isFinite(Number(payload.totalSizeKb)) ? Number(payload.totalSizeKb) : 0,
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function fetchFacilityById(trustId, facilityId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";
  const key = `facilities:detail:${trustId}:${facilityId}:${userId}`;

  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/facilities/${facilityId}${query}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch facility details");
    },
    15000
  );

  return payload.data ? normalizeFacility(payload.data) : null;
}

export async function createFacilityEntry({ trustId, userId, name, description, type, status, attachments }) {
  const res = await fetch(`${API_BASE_URL}/facilities`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, name, description, type, status, attachments })
  });

  const payload = await readPayload(res, "Failed to create facility");
  invalidateCache(`facilities:list:${trustId}:`);
  invalidateCache(`facilities:detail:${trustId}:`);
  return normalizeFacility(payload.data);
}

export async function updateFacilityEntry(facilityId, { trustId, userId, name, description, type, status, attachments }) {
  const res = await fetch(`${API_BASE_URL}/facilities/${facilityId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, name, description, type, status, attachments })
  });

  const payload = await readPayload(res, "Failed to update facility");
  invalidateCache(`facilities:list:${trustId}:`);
  invalidateCache(`facilities:detail:${trustId}:`);
  return normalizeFacility(payload.data);
}

export async function updateFacilityStatus(facilityId, { trustId, userId, status }) {
  const res = await fetch(`${API_BASE_URL}/facilities/${facilityId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, status })
  });

  const payload = await readPayload(res, "Failed to update facility status");
  invalidateCache(`facilities:list:${trustId}:`);
  invalidateCache(`facilities:detail:${trustId}:`);
  return normalizeFacility(payload.data);
}

export async function deleteFacilityEntry(facilityId, { trustId, userId }) {
  const res = await fetch(`${API_BASE_URL}/facilities/${facilityId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId })
  });

  await readPayload(res, "Failed to delete facility");
  invalidateCache(`facilities:list:${trustId}:`);
  invalidateCache(`facilities:detail:${trustId}:`);
}
