import { cachedQuery, invalidateCache, primeCachedQuery } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const DIRECTORY_CACHE_TTL_MS = 30 * 60 * 1000;

function readPayload(res, fallbackMessage) {
  return res.json().catch(() => ({})).then((payload) => {
    if (!res.ok) {
      throw new Error(payload.message || fallbackMessage);
    }
    return payload;
  });
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

export async function fetchDirectoryDisplayRoles(trustId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  const userId = getUserId();
  if (userId) params.set("userId", userId);
  const cacheKey = `directory-display:list:${trustId}`;
  const url = `${API_BASE_URL}/directory-display?${params.toString()}`;

  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(url, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch directory display data");
    },
    DIRECTORY_CACHE_TTL_MS
  );

  const normalized = {
    data: (payload.data || []).map((row) => ({
      id: row.id || null,
      trust_id: row.trust_id || null,
      role: row.role || "",
      status: row.status || "active",
      created_at: row.created_at || null
    })),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };

  primeCachedQuery(cacheKey, normalized, DIRECTORY_CACHE_TTL_MS);
  return normalized;
}

export async function createDirectoryDisplayRole(payload = {}) {
  const res = await fetch(`${API_BASE_URL}/directory-display`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...payload, userId: getUserId() })
  });
  const parsed = await readPayload(res, "Failed to create directory display role");
  invalidateCache("directory-display:");
  return parsed.data;
}

export async function updateDirectoryDisplayRole(roleId, payload = {}) {
  const res = await fetch(`${API_BASE_URL}/directory-display/${roleId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...payload, userId: getUserId() })
  });
  const parsed = await readPayload(res, "Failed to update directory display role");
  invalidateCache("directory-display:");
  return parsed.data;
}

export async function deleteDirectoryDisplayRole(roleId) {
  const res = await fetch(`${API_BASE_URL}/directory-display/${roleId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ userId: getUserId() })
  });
  await readPayload(res, "Failed to delete directory display role");
  invalidateCache("directory-display:");
  return true;
}
