import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function normalizeAchievement(row = {}) {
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

export async function fetchAchievementsByTrust({
  trustId,
  userId = "",
  search = "",
  sortBy = "date_latest",
  status = "all",
  type = "all",
  bypassCache = false
}) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  if (search) params.set("search", search);
  if (sortBy) params.set("sortBy", sortBy);
  if (status) params.set("status", status);
  if (type) params.set("type", type);

  const key = `achievements:list:${trustId}:${userId}:${search}:${sortBy}:${status}:${type}`;
  const queryFn = async () => {
    const res = await fetch(`${API_BASE_URL}/achievements?${params.toString()}`, { headers: getAuthHeaders() });
    return readPayload(res, "Failed to fetch achievements");
  };

  const payload = bypassCache ? await queryFn() : await cachedQuery(key, queryFn, 15000);

  return {
    data: (payload.data || []).map(normalizeAchievement),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function fetchAchievementById(trustId, achievementId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";
  const key = `achievements:detail:${trustId}:${achievementId}:${userId}`;

  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/achievements/${achievementId}${query}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch achievement details");
    },
    15000
  );

  return payload.data ? normalizeAchievement(payload.data) : null;
}

export async function createAchievementEntry({ trustId, userId, name, description, type, status, attachments }) {
  const res = await fetch(`${API_BASE_URL}/achievements`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, name, description, type, status, attachments })
  });

  const payload = await readPayload(res, "Failed to create achievement");
  invalidateCache(`achievements:list:${trustId}:`);
  invalidateCache(`achievements:detail:${trustId}:`);
  return normalizeAchievement(payload.data);
}

export async function updateAchievementEntry(achievementId, { trustId, userId, name, description, type, status, attachments }) {
  const res = await fetch(`${API_BASE_URL}/achievements/${achievementId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, name, description, type, status, attachments })
  });

  const payload = await readPayload(res, "Failed to update achievement");
  invalidateCache(`achievements:list:${trustId}:`);
  invalidateCache(`achievements:detail:${trustId}:`);
  return normalizeAchievement(payload.data);
}

export async function updateAchievementStatusEntry(achievementId, { trustId, userId, status }) {
  const res = await fetch(`${API_BASE_URL}/achievements/${achievementId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, status })
  });

  const payload = await readPayload(res, "Failed to update achievement status");
  invalidateCache(`achievements:list:${trustId}:`);
  invalidateCache(`achievements:detail:${trustId}:`);
  return normalizeAchievement(payload.data);
}

export async function deleteAchievementEntry(achievementId, { trustId, userId }) {
  const res = await fetch(`${API_BASE_URL}/achievements/${achievementId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId })
  });

  await readPayload(res, "Failed to delete achievement");
  invalidateCache(`achievements:list:${trustId}:`);
  invalidateCache(`achievements:detail:${trustId}:`);
}
