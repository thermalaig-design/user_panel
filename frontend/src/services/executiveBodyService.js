import { cachedQuery, invalidateCache } from "../utils/responseCache";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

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

export async function fetchExecutiveBodyByTrust(trustId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  const payload = await cachedQuery(
    `executive-body:list:${trustId}`,
    async () => {
      const res = await fetch(`${API_BASE_URL}/executive-body?${params.toString()}`);
      return readPayload(res, "Failed to fetch executive body data");
    },
    15000
  );

  return {
    data: (payload.data || []).map(normalizeExecutiveRow),
    registeredMembers: (payload.registeredMembers || []).map(normalizeRegisteredMember)
  };
}

export async function createExecutiveRole(payload = {}) {
  const res = await fetch(`${API_BASE_URL}/executive-body`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const parsed = await readPayload(res, "Failed to create executive role");
  invalidateCache("executive-body:");
  return normalizeExecutiveRow(parsed.data || {});
}

export async function updateExecutiveRole(roleId, payload = {}) {
  const res = await fetch(`${API_BASE_URL}/executive-body/${roleId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const parsed = await readPayload(res, "Failed to update executive role");
  invalidateCache("executive-body:");
  return normalizeExecutiveRow(parsed.data || {});
}
