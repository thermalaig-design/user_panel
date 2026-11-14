import { cachedQuery, invalidateCache, peekCachedQuery, primeCachedQuery } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const MEMBER_PROFILE_CACHE_TTL_MS = 15 * 60 * 1000;
const MEMBER_DETAILS_CACHE_TTL_MS = 5 * 60 * 1000;

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function readPayload(res, fallbackMessage) {
  return res.json().catch(() => ({})).then((payload) => {
    if (!res.ok) {
      throw new Error(payload.message || fallbackMessage);
    }
    return payload;
  });
}

function normalizeMembership(row = {}) {
  const displayName = row.name || row.Name || row.member_name || row.members_name || "";
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    membership_number: row.membership_number || row["Membership number"] || "",
    role: row.role || "",
    joined_date: row.joined_date || null,
    is_active: row.is_active !== false,
    members_id: row.members_id || null,
    mobile: row.mobile || "",
    name: displayName,
    // My/Others fields computed by backend — preserve as-is
    member_type: row.member_type || "",
    member_original_trust_id: row.member_original_trust_id || "",
    member_original_trust_name: row.member_original_trust_name || "",
    is_my: row.is_my === true,
    is_editable: row.is_editable === true
  };
}

function normalizeFamilyMember(row = {}) {
  return {
    id: row.id || null,
    members_id: row.members_id || null,
    name: row.name || "",
    relation: row.relation || "",
    gender: row.gender || "",
    age: row.age ?? "",
    blood_group: row.blood_group || "",
    contact_no: row.contact_no || "",
    email: row.email || "",
    address: row.address || ""
  };
}

function normalizeMember(row = {}) {
  const memberType = String(row.member_type || "").trim().toLowerCase();
  const displayName = row.name || row.Name || row.member_name || row.members_name || "";
  return {
    members_id: row.members_id || null,
    sno: row.sno || null,
    trust_id: row.trust_id || row.trustId || row.primary_trust_id || null,
    trust_name: row.trust_name || row.trustName || row.trust_title || "",
    name: displayName,
    address_home: row.address_home || "",
    address_office: row.address_office || "",
    company_name: row.company_name || "",
    resident_landline: row.resident_landline || "",
    office_landline: row.office_landline || "",
    mobile: row.mobile || "",
    email: row.email || "",
    contact: row.contact || "",
    member_type: memberType,
    is_my: row.is_my === true || memberType === "my",
    is_editable: row.is_editable === true || memberType === "my"
  };
}

function normalizeProfile(row = {}) {
  return {
    id: row.id || null,
    members_id: row.members_id || null,
    profile_photo_url: row.profile_photo_url || "",
    gender: row.gender || "",
    date_of_birth: row.date_of_birth || null,
    blood_group: row.blood_group || "",
    marital_status: row.marital_status || "",
    nationality: row.nationality || "",
    aadhaar_id: row.aadhaar_id || "",
    emergency_contact_name: row.emergency_contact_name || "",
    emergency_contact_number: row.emergency_contact_number || "",
    spouse_name: row.spouse_name || "",
    spouse_contact: row.spouse_contact || "",
    no_of_children: Number.isFinite(Number(row.no_of_children)) ? Number(row.no_of_children) : 0,
    facebook: row.facebook || "",
    twitter: row.twitter || "",
    instagram: row.instagram || "",
    linkedin: row.linkedin || "",
    whatsapp: row.whatsapp || "",
    size: row.size ?? null
  };
}

function toArray(value) {
  if (Array.isArray(value)) return value;
  if (Array.isArray(value?.data)) return value.data;
  if (Array.isArray(value?.items)) return value.items;
  if (Array.isArray(value?.rows)) return value.rows;
  if (Array.isArray(value?.result)) return value.result;
  return [];
}

export async function fetchMemberProfileView({ regId = "", memberId = "" } = {}) {
  const params = new URLSearchParams();
  if (regId) params.set("regId", regId);
  if (memberId) params.set("memberId", memberId);
  const cacheKey = `member-profile:${regId || memberId}`;
  const cached = peekCachedQuery(cacheKey);

  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/member-profile?${params.toString()}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch member profile");
    },
    MEMBER_PROFILE_CACHE_TTL_MS
  );

  const normalized = {
    regMember: payload.data?.regMember ? normalizeMembership(payload.data.regMember) : null,
    member: payload.data?.member ? normalizeMember(payload.data.member) : null,
    profile: payload.data?.profile ? normalizeProfile(payload.data.profile) : null,
    otherMemberships: (payload.data?.otherMemberships || []).map(normalizeMembership),
    familyMembers: (payload.data?.familyMembers || []).map(normalizeFamilyMember),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };

  primeCachedQuery(cacheKey, { data: normalized }, MEMBER_PROFILE_CACHE_TTL_MS);
  return normalized;
}

export async function fetchMemberProfileList() {
  const cacheKey = "member-profile:list:all";
  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/member-profile/list`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch member list");
    },
    MEMBER_PROFILE_CACHE_TTL_MS
  );

  const normalized = (payload.data || []).map(normalizeMembership);
  primeCachedQuery(cacheKey, { data: normalized }, MEMBER_PROFILE_CACHE_TTL_MS);
  return normalized;
}

export async function fetchRegisteredMembersDirectory(trustId = "", userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const cacheKey = `member-profile:directory:${trustId}:${userId}`;
  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/member-profile/directory?${params.toString()}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch registered member directory");
    },
    MEMBER_PROFILE_CACHE_TTL_MS
  );
  return {
    // normalizeMembership now preserves member_type / is_my / is_editable from backend
    items: (payload.data || []).map(normalizeMembership),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function fetchMembersDirectory({ limit = 0, offset = 0, userId = "", trustId = "" } = {}) {
  const params = new URLSearchParams();
  if (Number(limit) > 0) params.set("limit", String(limit));
  if (Number(offset) > 0) params.set("offset", String(offset));
  if (userId) params.set("userId", userId);
  if (trustId) params.set("trustId", trustId);
  const cacheKey = `members-directory:${Number(limit) || 0}:${Number(offset) || 0}:${trustId}`;
  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/member-profile/members-directory${params.toString() ? `?${params.toString()}` : ""}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch members directory");
    },
    MEMBER_PROFILE_CACHE_TTL_MS
  );
  return {
    items: (payload.data || []).map(normalizeMember),
    meta: payload.meta || {},
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

// Server-side paginated/filtered list for the Member Details page (lightweight rows only).
export async function fetchMembersPage({
  trustId = "",
  limit = 50,
  offset = 0,
  search = "",
  role = "all",
  status = "all",
  scope = "all",
  sortBy = "name_asc",
  signal
} = {}) {
  const params = new URLSearchParams({ trustId, limit: String(limit), offset: String(offset), sortBy, scope });
  if (String(search || "").trim()) params.set("search", String(search).trim());
  if (role && role !== "all") params.set("role", role);
  if (status && status !== "all") params.set("status", status);
  const res = await fetch(`${API_BASE_URL}/member-profile/members-page?${params.toString()}`, {
    cache: "no-store",
    headers: getAuthHeaders(),
    signal
  });
  const payload = await readPayload(res, "Failed to fetch members");
  return {
    items: payload.data || [],
    meta: payload.meta || {},
    permissions: payload.permissions || {}
  };
}

// Trust-wide counts (my/others/active/inactive) and role options for the filters.
export async function fetchMembersPageFacets(trustId = "", { signal } = {}) {
  const params = new URLSearchParams({ trustId });
  const res = await fetch(`${API_BASE_URL}/member-profile/members-page-facets?${params.toString()}`, {
    cache: "no-store",
    headers: getAuthHeaders(),
    signal
  });
  const payload = await readPayload(res, "Failed to fetch member filters");
  return {
    counts: { all: 0, my: 0, others: 0, active: 0, inactive: 0, ...(payload.data?.counts || {}) },
    roles: payload.data?.roles || []
  };
}

// Full details for one selected member, shaped like the fields the details panel reads.
export async function fetchMemberDetail({ regId = "", memberId = "", trustId = "", signal } = {}) {
  const params = new URLSearchParams();
  if (regId) params.set("regId", regId);
  if (memberId) params.set("memberId", memberId);
  if (trustId) params.set("trustId", trustId);
  const res = await fetch(`${API_BASE_URL}/member-profile?${params.toString()}`, {
    cache: "no-store",
    headers: getAuthHeaders(),
    signal
  });
  const payload = await readPayload(res, "Failed to fetch member details");
  const reg = payload.data?.regMember || {};
  const member = payload.data?.member || {};
  const profile = payload.data?.profile || {};
  return {
    name: reg.name || member.name || "",
    mobile: reg.mobile || member.mobile || "",
    email: member.email || "",
    home_address: member.address_home || "",
    office_address: member.address_office || "",
    company_name: member.company_name || "",
    resident_landline: member.resident_landline || "",
    office_landline: member.office_landline || "",
    gender: profile.gender || "",
    dob: profile.date_of_birth || null,
    blood_group: profile.blood_group || "",
    marital_status: profile.marital_status || "",
    nationality: profile.nationality || "",
    aadhaar_id: profile.aadhaar_id || "",
    whatsapp: profile.whatsapp || "",
    instagram: profile.instagram || "",
    linkedin: profile.linkedin || "",
    facebook: profile.facebook || "",
    twitter: profile.twitter || "",
    emergency_name: profile.emergency_contact_name || "",
    emergency_number: profile.emergency_contact_number || "",
    spouse_name: profile.spouse_name || "",
    spouse_contact: profile.spouse_contact || "",
    no_of_children: profile.no_of_children ?? "",
    profile_photo_url: profile.profile_photo_url || ""
  };
}

export async function searchMembersByMobile({ mobile = "", trustId = "", userId = "" } = {}) {
  const params = new URLSearchParams();
  if (mobile) params.set("mobile", String(mobile || "").trim());
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const res = await fetch(`${API_BASE_URL}/member-profile/search-by-mobile?${params.toString()}`, {
    cache: "no-store",
    headers: getAuthHeaders()
  });
  const payload = await readPayload(res, "Failed to search members by mobile");
  return {
    items: (payload.data || []).map((item) => ({
      ...normalizeMember(item),
      id: item.id || item.members_id || null,
      membership_number: item.membership_number || "",
      role: item.role || "",
      joined_date: item.joined_date || null,
      is_active: item.is_active !== false,
      is_registered: item.is_registered === true,
      member_original_trust_name: item.member_original_trust_name || ""
    })),
    meta: payload.meta || {},
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function updateMemberProfile(memberId, body = {}) {
  if (import.meta.env?.MODE !== "production") {
    console.log("[membersService.updateMemberProfile] request", {
      memberId,
      body
    });
  }
  const res = await fetch(`${API_BASE_URL}/member-profile/${memberId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to update member profile");
  if (import.meta.env?.MODE !== "production") {
    console.log("[membersService.updateMemberProfile] response", {
      memberId,
      ok: res.ok,
      status: res.status,
      hasMember: Boolean(payload.data?.member),
      hasProfile: Boolean(payload.data?.profile),
      message: payload.message || ""
    });
  }
  invalidateCache("member-profile:");
  invalidateCache("member-details:");
  return {
    member: payload.data?.member ? normalizeMember(payload.data.member) : null,
    profile: payload.data?.profile ? normalizeProfile(payload.data.profile) : null
  };
}

export async function updateRegisteredMember(registrationId, body = {}) {
  if (import.meta.env?.MODE !== "production") {
    console.log("[membersService.updateRegisteredMember] request", {
      registrationId,
      body
    });
  }
  const res = await fetch(`${API_BASE_URL}/member-profile/registered/${registrationId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to update registered member");
  if (import.meta.env?.MODE !== "production") {
    console.log("[membersService.updateRegisteredMember] response", {
      registrationId,
      ok: res.ok,
      status: res.status,
      hasData: Boolean(payload.data),
      message: payload.message || ""
    });
  }
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  invalidateCache("member-details:");
  return payload.data ? normalizeMembership(payload.data) : null;
}

export async function deleteRegisteredMember(registrationId) {
  const res = await fetch(`${API_BASE_URL}/member-profile/registered/${registrationId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to delete registered member");
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  return payload.data || null;
}

export async function registerExistingMember(body = {}) {
  const res = await fetch(`${API_BASE_URL}/member-profile/register-existing`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to register member");
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  invalidateCache("member-details:");
  return payload.data ? normalizeMembership(payload.data) : null;
}

export async function createFamilyMember(body = {}) {
  const res = await fetch(`${API_BASE_URL}/member-profile/family`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to create family member");
  invalidateCache("member-profile:");
  return payload.data ? normalizeFamilyMember(payload.data) : null;
}

export async function createMember(body = {}) {
  const res = await fetch(`${API_BASE_URL}/member-profile/create-member`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to create member");
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  return payload.data ? normalizeMember(payload.data) : null;
}

export async function createMemberFull(body = {}) {
  const res = await fetch(`${API_BASE_URL}/member-profile/create-full`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to create member");
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  invalidateCache("member-details:");
  return {
    member: payload.data?.member ? normalizeMember(payload.data.member) : null,
    regMember: payload.data?.regMember ? normalizeMembership(payload.data.regMember) : null,
    profile: payload.data?.profile ? normalizeProfile(payload.data.profile) : null
  };
}

export async function fetchMembersFullDetailsByTrustId(trustId = "") {
  const normalizedTrustId = String(trustId || "").trim();
  const cacheKey = `member-details:${normalizedTrustId}`;
  const params = new URLSearchParams();
  if (normalizedTrustId) params.set("trust_id", normalizedTrustId);

  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/member-profile/get_members_full_details_by_trust_id?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
        headers: getAuthHeaders()
      });
      return readPayload(res, "Failed to fetch member details");
    },
    MEMBER_DETAILS_CACHE_TTL_MS
  );

  const sourceItems = toArray(payload.data) || toArray(payload.items) || toArray(payload);
  const items = sourceItems.map((row) => ({
    member_id: row.member_id || row.members_id || row.id || "",
    reg_id: row.reg_id || row.registration_id || "",
    trust_id: row.trust_id || row.member_table_trust_id || row.members_trust_id || row.reg_members_trust_id || "",
    member_trust_id: row.member_trust_id || row.members_trust_id || row.member_table_trust_id || row.trust_id || row.reg_members_trust_id || "",
    reg_members_trust_id: row.reg_members_trust_id || row.trust_id || "",
    member_table_trust_id: row.member_table_trust_id || row.members_trust_id || row.trust_id || "",
    members_trust_id: row.members_trust_id || row.member_table_trust_id || row.trust_id || "",
    base_trust_id: row.member_trust_id || row.members_trust_id || row.member_table_trust_id || row.trust_id || row.reg_members_trust_id || "",
    name: row.name || row.member_name || row.Name || "",
    mobile: row.mobile || row.Mobile || row.phone || row.phone_no || row.mobile_no || "",
    membership_no: row.membership_number || row.membership_no || row.membership_number || "",
    member_role: row.member_role || row.role || "",
    joined_date: row.joined_date || null,
    created_at: row.created_at || null,
    is_active: row.is_active !== false,
    gender: row.gender || "",
    blood_group: row.blood_group || "",
    marital_status: row.marital_status || "",
    home_address: row.home_address || row.address_home || row.address || "",
    office_address: row.office_address || row.address_office || "",
    company_name: row.company_name || "",
    resident_landline: row.resident_landline || "",
    office_landline: row.office_landline || "",
    email: row.email || "",
    nationality: row.nationality || "",
    aadhaar_id: row.aadhaar_id || "",
    whatsapp: row.whatsapp || row.whatsapp_no || "",
    instagram: row.instagram || "",
    linkedin: row.linkedin || "",
    facebook: row.facebook || "",
    twitter: row.twitter || "",
    emergency_name: row.emergency_contact_name || row.emergency_name || "",
    emergency_number: row.emergency_contact_number || row.emergency_number || "",
    spouse_name: row.spouse_name || "",
    spouse_contact: row.spouse_contact || "",
    no_of_children: row.no_of_children ?? "",
    profile_photo_url: row.profile_photo_url || "",
    member_type: row.member_type || "",
    is_my: row.is_my === true || String(row.member_type || "").trim().toLowerCase() === "my",
    is_editable: row.is_editable === true || row.is_my === true || String(row.member_type || "").trim().toLowerCase() === "my",
    dob: row.dob || row.date_of_birth || row.DOB || null
  }));

  const normalized = { items, permissions: payload.permissions || {} };
  primeCachedQuery(cacheKey, { data: normalized }, MEMBER_DETAILS_CACHE_TTL_MS);
  return normalized;
}
