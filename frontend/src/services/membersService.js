import { cachedQuery, invalidateCache, peekCachedQuery, primeCachedQuery } from "../utils/responseCache";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const MEMBER_PROFILE_CACHE_TTL_MS = 15 * 60 * 1000;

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

export async function fetchMemberProfileView({ regId = "", memberId = "" } = {}) {
  const params = new URLSearchParams();
  if (regId) params.set("regId", regId);
  if (memberId) params.set("memberId", memberId);
  const cacheKey = `member-profile:${regId || memberId}`;
  const cached = peekCachedQuery(cacheKey);

  const payload = await cachedQuery(
    cacheKey,
    async () => {
      const res = await fetch(`${API_BASE_URL}/member-profile?${params.toString()}`);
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
      const res = await fetch(`${API_BASE_URL}/member-profile/list`);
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
      const res = await fetch(`${API_BASE_URL}/member-profile/directory?${params.toString()}`);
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
      const res = await fetch(`${API_BASE_URL}/member-profile/members-directory${params.toString() ? `?${params.toString()}` : ""}`);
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

export async function searchMembersByMobile({ mobile = "", trustId = "", userId = "" } = {}) {
  const params = new URLSearchParams();
  if (mobile) params.set("mobile", String(mobile || "").trim());
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const res = await fetch(`${API_BASE_URL}/member-profile/search-by-mobile?${params.toString()}`, {
    cache: "no-store"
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
  const res = await fetch(`${API_BASE_URL}/member-profile/${memberId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to update member profile");
  invalidateCache("member-profile:");
  return {
    member: payload.data?.member ? normalizeMember(payload.data.member) : null,
    profile: payload.data?.profile ? normalizeProfile(payload.data.profile) : null
  };
}

export async function updateRegisteredMember(registrationId, body = {}) {
  const res = await fetch(`${API_BASE_URL}/member-profile/registered/${registrationId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to update registered member");
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  return payload.data ? normalizeMembership(payload.data) : null;
}

export async function deleteRegisteredMember(registrationId) {
  const res = await fetch(`${API_BASE_URL}/member-profile/registered/${registrationId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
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
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to register member");
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  return payload.data ? normalizeMembership(payload.data) : null;
}

export async function createFamilyMember(body = {}) {
  const res = await fetch(`${API_BASE_URL}/member-profile/family`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to create family member");
  invalidateCache("member-profile:");
  return payload.data ? normalizeFamilyMember(payload.data) : null;
}

export async function createMember(body = {}) {
  const res = await fetch(`${API_BASE_URL}/member-profile/create-member`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, userId: getUserId() })
  });
  const payload = await readPayload(res, "Failed to create member");
  invalidateCache("member-profile:");
  invalidateCache("members-directory:");
  return payload.data ? normalizeMember(payload.data) : null;
}
