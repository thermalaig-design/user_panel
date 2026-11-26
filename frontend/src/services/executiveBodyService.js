import { cachedQuery, invalidateCache, primeCachedQuery } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const EXECUTIVE_BODY_CACHE_TTL_MS = 30 * 60 * 1000;

function readPayload(res, fallbackMessage) {
  return res.json().catch(() => ({})).then((payload) => {
    if (!res.ok) {
      throw new Error(payload.message || fallbackMessage);
    }
    return payload;
  });
}

function normalizeExecutiveRow(row = {}) {
  return {
    id: row.id || null,
    reg_id: row.reg_id || null,
    role_type: row.role_type || "committee",
    title: row.title || "",
    subtitle: row.subtitle || "",
    priority: row.priority ?? 1,
    privacy: row.privacy !== false,
    status: row.status || "active",
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
    member: {
      name: row.member?.name || "",
      membership_number: row.member?.membership_number || "",
      mobile: row.member?.mobile || "",
      email: row.member?.email || "",
      company_name: row.member?.company_name || "",
      role: row.member?.role || "",
      joined_date: row.member?.joined_date || null,
      is_active: row.member?.is_active !== false,
      members_id: row.member?.members_id || null
    }
  };
}

async function fetchWithDetailedError(url, options) {
  try {
    return await fetch(url, options);
  } catch (error) {
    const detail = String(error?.cause?.message || error?.message || "Unknown fetch error").trim();
    throw new Error(`Executive Body request failed for ${url}: ${detail}`);
  }
}

function normalizeRegisteredMember(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    membership_number: row.membership_number || "",
    role: row.role || "",
    joined_date: row.joined_date || null,
    is_active: row.is_active !== false,
    members_id: row.members_id || null,
    name: row.name || "",
    mobile: row.mobile || "",
    email: row.email || "",
    company_name: row.company_name || ""
  };
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

export async function fetchExecutiveBodyByTrust(trustId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  const userId = getUserId();
  if (userId) params.set("userId", userId);
  const url = `${API_BASE_URL}/executive-body?${params.toString()}`;
  const cacheKey = `executive-body:list:${trustId}`;
  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetchWithDetailedError(url, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch executive body data");
    },
    EXECUTIVE_BODY_CACHE_TTL_MS
  );

  const normalizedPayload = {
    data: (payload.data || []).map(normalizeExecutiveRow),
    registeredMembers: (payload.registeredMembers || []).map(normalizeRegisteredMember),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };

  primeCachedQuery(cacheKey, normalizedPayload, EXECUTIVE_BODY_CACHE_TTL_MS);
  return normalizedPayload;
}

export async function createExecutiveRole(payload = {}) {
  const res = await fetchWithDetailedError(`${API_BASE_URL}/executive-body`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...payload, userId: getUserId() })
  });
  const parsed = await readPayload(res, "Failed to create executive role");
  invalidateCache("executive-body:");
  return normalizeExecutiveRow(parsed.data || {});
}

export async function updateExecutiveRole(roleId, payload = {}) {
  const res = await fetchWithDetailedError(`${API_BASE_URL}/executive-body/${roleId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...payload, userId: getUserId() })
  });
  const parsed = await readPayload(res, "Failed to update executive role");
  invalidateCache("executive-body:");
  return normalizeExecutiveRow(parsed.data || {});
}

export async function deleteExecutiveRole(roleId) {
  const res = await fetchWithDetailedError(`${API_BASE_URL}/executive-body/${roleId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ userId: getUserId() })
  });
  await readPayload(res, "Failed to delete executive role");
  invalidateCache("executive-body:");
  return true;
}
