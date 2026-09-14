import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function normalizeNotice(row = {}) {
  const normalizedStatus = String(row.status || "active").trim().toLowerCase();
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
    type: String(row.type || "general").trim().toLowerCase() === "gen" ? "general" : String(row.type || "general").trim().toLowerCase(),
    name: row.name || "",
    description: row.description || "",
    attachments: Array.isArray(attachments) ? attachments : [],
    start_date: row.start_date || null,
    end_date: row.end_date || null,
    status: normalizedStatus === "inactive" ? "paused" : normalizedStatus,
    created_at: row.created_at || row.start_date || null,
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

export async function fetchNoticeboard({ trustId, userId, search = "", sortBy = "newest" }) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  if (search) params.set("search", search);
  if (sortBy) params.set("sortBy", sortBy);

  const key = `noticeboard:list:${trustId}:${userId}:${search}:${sortBy}`;

  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/noticeboard?${params.toString()}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch notices");
    },
    15000
  );

  return {
    data: (payload.data || []).map(normalizeNotice),
    totalSizeKb: Number.isFinite(Number(payload.totalSizeKb)) ? Number(payload.totalSizeKb) : 0,
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function fetchNoticeById(trustId, noticeId, userId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";
  const key = `noticeboard:detail:${trustId}:${noticeId}:${userId}`;

  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/noticeboard/${noticeId}${query}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch notice details");
    },
    15000
  );

  return payload.data ? normalizeNotice(payload.data) : null;
}

export async function createNoticeboardEntry({ trustId, userId, name, description, type, status, startDate, endDate, attachments }) {
  const res = await fetch(`${API_BASE_URL}/noticeboard`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      trustId,
      userId,
      name,
      description,
      type,
      status,
      startDate,
      endDate,
      attachments
    })
  });

  const payload = await readPayload(res, "Failed to create notice");
  invalidateCache(`noticeboard:list:${trustId}:`);
  invalidateCache(`noticeboard:detail:${trustId}:`);
  return normalizeNotice(payload.data);
}

export async function updateNoticeboardEntry(noticeId, { trustId, userId, name, description, type, status, startDate, endDate, attachments }) {
  const res = await fetch(`${API_BASE_URL}/noticeboard/${noticeId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      trustId,
      userId,
      name,
      description,
      type,
      status,
      startDate,
      endDate,
      attachments
    })
  });

  const payload = await readPayload(res, "Failed to update notice");
  invalidateCache(`noticeboard:list:${trustId}:`);
  invalidateCache(`noticeboard:detail:${trustId}:`);
  return normalizeNotice(payload.data);
}

export async function updateNoticeboardStatus(noticeId, { trustId, userId, status }) {
  const res = await fetch(`${API_BASE_URL}/noticeboard/${noticeId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, status })
  });

  const payload = await readPayload(res, "Failed to update notice status");
  invalidateCache(`noticeboard:list:${trustId}:`);
  invalidateCache(`noticeboard:detail:${trustId}:`);
  return normalizeNotice(payload.data);
}

export async function deleteNoticeboardEntry(noticeId, { trustId, userId }) {
  const res = await fetch(`${API_BASE_URL}/noticeboard/${noticeId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId })
  });

  await readPayload(res, "Failed to delete notice");
  invalidateCache(`noticeboard:list:${trustId}:`);
  invalidateCache(`noticeboard:detail:${trustId}:`);
}
