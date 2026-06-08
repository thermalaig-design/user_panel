import { supabase } from "../config/supabaseClient.js";
import { getUserFeaturePermissions } from "../services/permissionService.js";

const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";
const MEMBERS_TABLE = process.env.MEMBERS_TABLE || "Members";
const MEMBER_PROFILES_TABLE = process.env.MEMBER_PROFILES_TABLE || "member_profiles";
const FAMILY_MEMBERS_TABLE = process.env.FAMILY_MEMBERS_TABLE || "family_members";
const MEMBER_TABLE_CANDIDATES = [...new Set([MEMBERS_TABLE, "Members", "members"].filter(Boolean))];
const MEMBER_FEATURE_KEY = process.env.MEMBER_FEATURE_KEY || "members";

function cleanText(value) {
  return String(value || "").trim();
}

function cleanDisplayText(value) {
  const normalized = cleanText(value);
  if (!normalized) return "";
  const lowered = normalized.toLowerCase();
  return lowered === "null" || lowered === "undefined" ? "" : normalized;
}

function normalizeMobileValue(value) {
  const normalized = cleanDisplayText(value);
  if (!normalized) return "";
  return normalized.replace(/[^\d]/g, "");
}

function pickFirst(row = {}, keys = []) {
  for (const key of keys) {
    if (row?.[key] !== undefined && row?.[key] !== null && String(row[key]).trim() !== "") return row[key];
  }
  return "";
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function normalizeMemberRow(row = {}) {
  return {
    members_id: row.members_id || row.member_id || row.id || null,
    sno: row["S.No."] ?? row.sno ?? null,
    trust_id: pickFirst(row, ["trust_id", "trustId", "primary_trust_id", "Primary Trust Id", "Trust Id", "trust"]),
    trust_name: cleanDisplayText(pickFirst(row, ["trust_name", "trustName", "trust_title", "Trust Name"])),
    name: cleanDisplayText(pickFirst(row, ["Name", "name", "member_name"])),
    address_home: cleanDisplayText(pickFirst(row, ["Address Home", "address_home", "home_address"])),
    address_office: cleanDisplayText(pickFirst(row, ["Address Office", "address_office", "office_address"])),
    company_name: cleanDisplayText(pickFirst(row, ["Company Name", "company_name", "company"])),
    resident_landline: cleanDisplayText(pickFirst(row, ["Resident Landline", "resident_landline"])),
    office_landline: cleanDisplayText(pickFirst(row, ["Office Landline", "office_landline"])),
    mobile: normalizeMobileValue(pickFirst(row, ["Mobile", "mobile", "contact", "phone"])),
    email: cleanDisplayText(pickFirst(row, ["Email", "email", "email_id"])),
    contact: cleanDisplayText(pickFirst(row, ["contact", "Contact"]))
  };
}

function normalizeMemberProfileRow(row = {}) {
  return {
    id: row.id || null,
    members_id: row.members_id || null,
    profile_photo_url: cleanDisplayText(row.profile_photo_url),
    gender: cleanDisplayText(row.gender),
    date_of_birth: row.date_of_birth || null,
    blood_group: cleanDisplayText(row.blood_group),
    marital_status: cleanDisplayText(row.marital_status),
    nationality: cleanDisplayText(row.nationality),
    aadhaar_id: cleanDisplayText(row.aadhaar_id),
    emergency_contact_name: cleanDisplayText(row.emergency_contact_name),
    emergency_contact_number: cleanDisplayText(row.emergency_contact_number),
    spouse_name: cleanDisplayText(row.spouse_name),
    spouse_contact: cleanDisplayText(row.spouse_contact),
    no_of_children: Number.isFinite(Number(row.no_of_children)) ? Number(row.no_of_children) : 0,
    facebook: cleanDisplayText(row.facebook),
    twitter: cleanDisplayText(row.twitter),
    instagram: cleanDisplayText(row.instagram),
    linkedin: cleanDisplayText(row.linkedin),
    whatsapp: cleanDisplayText(row.whatsapp),
    size: row.size ?? null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

function normalizeRegMemberRow(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    membership_number: cleanDisplayText(pickFirst(row, ["Membership number", "membership_number", "membershipNo", "member_no"])),
    role: cleanDisplayText(pickFirst(row, ["role", "member_role"])),
    joined_date: row.joined_date || null,
    is_active: row.is_active !== false,
    members_id: row.members_id || null,
    mobile: normalizeMobileValue(pickFirst(row, ["Mobile", "mobile", "contact", "phone"])),
    name: cleanDisplayText(pickFirst(row, ["Name", "name", "member_name"]))
  };
}

async function fetchMemberById(memberId) {
  let lastError = null;
  for (const table of MEMBER_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").eq("members_id", memberId).maybeSingle();
    if (error) {
      lastError = error;
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }
    if (data) return normalizeMemberRow(data);
  }
  if (lastError && !isMissingTableError(lastError)) throw new Error(lastError.message);
  return null;
}

async function fetchRegMemberById(regId) {
  const { data, error } = await supabase.from(REG_MEMBERS_TABLE).select("*").eq("id", regId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? normalizeRegMemberRow(data) : null;
}

async function fetchMemberProfileByMemberId(memberId) {
  const { data, error } = await supabase.from(MEMBER_PROFILES_TABLE).select("*").eq("members_id", memberId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? normalizeMemberProfileRow(data) : null;
}

async function fetchOtherMemberships(memberId, currentRegId = "") {
  const { data, error } = await supabase.from(REG_MEMBERS_TABLE).select("*").eq("members_id", memberId);
  if (error) throw new Error(error.message);
  return (data || [])
    .map(normalizeRegMemberRow)
    .filter((item) => String(item.id) !== String(currentRegId))
    .sort((left, right) => String(right.joined_date || "").localeCompare(String(left.joined_date || "")));
}

async function fetchFamilyMembers(memberId) {
  const { data, error } = await supabase.from(FAMILY_MEMBERS_TABLE).select("*").eq("members_id", memberId).order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({
    id: row.id || null,
    members_id: row.members_id || null,
    name: cleanDisplayText(row.name),
    relation: cleanDisplayText(row.relation),
    gender: cleanDisplayText(row.gender),
    age: row.age ?? "",
    blood_group: cleanDisplayText(row.blood_group),
    contact_no: cleanDisplayText(row.contact_no),
    email: cleanDisplayText(row.email),
    address: cleanDisplayText(row.address),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  }));
}

async function fetchAllRegisteredMembers() {
  const { data, error } = await supabase.from(REG_MEMBERS_TABLE).select("*");
  if (error) throw new Error(error.message);
  return (data || []).map(normalizeRegMemberRow).sort((left, right) => cleanText(right.joined_date).localeCompare(cleanText(left.joined_date)));
}

async function fetchAllMembersDirectory(limit = null, offset = 0) {
  for (const table of MEMBER_TABLE_CANDIDATES) {
    let query = supabase.from(table).select("*");
    if (Number.isFinite(Number(limit)) && Number(limit) > 0) {
      const start = Math.max(0, Number(offset) || 0);
      query = query.range(start, start + Number(limit) - 1);
    }
    const { data, error } = await query;
    if (error) continue;
    return (data || []).map(normalizeMemberRow);
  }
  return [];
}

function buildMemberInsertPayload(body = {}) {
  return {
    Name: cleanDisplayText(body?.name),
    "Address Home": cleanDisplayText(body?.address_home),
    "Address Office": cleanDisplayText(body?.address_office),
    "Company Name": cleanDisplayText(body?.company_name),
    "Resident Landline": cleanDisplayText(body?.resident_landline),
    "Office Landline": cleanDisplayText(body?.office_landline),
    Mobile: cleanText(body?.mobile) || null,
    Email: cleanDisplayText(body?.email),
    contact: cleanDisplayText(body?.contact)
  };
}

async function getMemberPermissions(userId) {
  const cleanUserId = cleanText(userId);
  if (!cleanUserId) {
    return { can_view: true, can_add: true, can_edit: true, can_delete: true };
  }
  return getUserFeaturePermissions(cleanUserId, MEMBER_FEATURE_KEY);
}

export async function fetchMemberProfile(req, res) {
  try {
    const userId = cleanText(req.query?.userId || req.query?.user_id);
    const regId = cleanText(req.query?.regId || req.query?.reg_id);
    const memberId = cleanText(req.query?.memberId || req.query?.members_id || req.query?.member_id);
    const permissions = await getMemberPermissions(userId);

    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for members" });
    }

    let regMember = null;
    if (regId) regMember = await fetchRegMemberById(regId);

    const resolvedMemberId = memberId || regMember?.members_id || "";
    const member = resolvedMemberId ? await fetchMemberById(resolvedMemberId) : null;
    const profile = resolvedMemberId ? await fetchMemberProfileByMemberId(resolvedMemberId) : null;
    const otherMemberships = resolvedMemberId ? await fetchOtherMemberships(resolvedMemberId, regMember?.id || regId) : [];
    const familyMembers = resolvedMemberId ? await fetchFamilyMembers(resolvedMemberId) : [];

    return res.status(200).json({
      success: true,
      data: {
        regMember,
        member,
        profile,
        otherMemberships,
        familyMembers
      },
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchMemberProfileList(req, res) {
  try {
    const userId = cleanText(req.query?.userId || req.query?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for members" });
    }
    const items = await fetchAllRegisteredMembers();
    return res.status(200).json({
      success: true,
      data: items,
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchMembersDirectory(req, res) {
  try {
    const userId = cleanText(req.query?.userId || req.query?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for members" });
    }
    const limit = Number(req.query?.limit || 0);
    const offset = Number(req.query?.offset || 0);
    const items = await fetchAllMembersDirectory(limit > 0 ? limit : null, offset);
    return res.status(200).json({ success: true, data: items, meta: { limit: limit > 0 ? limit : null, offset }, permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchRegisteredMembersDirectory(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);
    const userId = cleanText(req.query?.userId || req.query?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for members" });
    }
    let query = supabase.from(REG_MEMBERS_TABLE).select("*").order("joined_date", { ascending: false, nullsFirst: false });
    if (trustId) query = query.eq("trust_id", trustId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: (data || []).map(normalizeRegMemberRow), permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function registerExistingMember(req, res) {
  try {
    const trustId = cleanText(req.body?.trustId || req.body?.trust_id);
    const memberId = cleanText(req.body?.memberId || req.body?.member_id || req.body?.members_id);
    if (!trustId) return res.status(400).json({ success: false, message: "trustId is required" });
    if (!memberId) return res.status(400).json({ success: false, message: "memberId is required" });
    const payload = {
      trust_id: trustId,
      members_id: memberId,
      membership_number: cleanDisplayText(req.body?.membership_number),
      role: cleanDisplayText(req.body?.role),
      joined_date: req.body?.joined_date || null,
      is_active: req.body?.is_active !== false
    };
    const { data, error } = await supabase.from(REG_MEMBERS_TABLE).upsert(payload, { onConflict: "trust_id,members_id" }).select("*").maybeSingle();
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: normalizeRegMemberRow(data || payload) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateRegisteredMember(req, res) {
  try {
    const regId = cleanText(req.params?.regId);
    if (!regId) return res.status(400).json({ success: false, message: "regId is required" });
    const payload = {
      membership_number: cleanDisplayText(req.body?.membership_number),
      role: cleanDisplayText(req.body?.role),
      joined_date: req.body?.joined_date || null,
      is_active: req.body?.is_active !== false
    };
    const { data, error } = await supabase.from(REG_MEMBERS_TABLE).update(payload).eq("id", regId).select("*").maybeSingle();
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: normalizeRegMemberRow(data || payload) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createFamilyMember(req, res) {
  try {
    const memberId = cleanText(req.body?.members_id || req.body?.memberId || req.body?.member_id);
    if (!memberId) return res.status(400).json({ success: false, message: "members_id is required" });
    const payload = {
      members_id: memberId,
      name: cleanDisplayText(req.body?.name),
      relation: cleanDisplayText(req.body?.relation),
      gender: cleanDisplayText(req.body?.gender),
      age: req.body?.age === "" || req.body?.age == null ? null : Number(req.body.age),
      blood_group: cleanDisplayText(req.body?.blood_group),
      contact_no: cleanDisplayText(req.body?.contact_no),
      email: cleanDisplayText(req.body?.email),
      address: cleanDisplayText(req.body?.address)
    };
    const { data, error } = await supabase.from(FAMILY_MEMBERS_TABLE).insert([payload]).select("*").single();
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: data ? {
      id: data.id || null,
      members_id: data.members_id || null,
      name: cleanDisplayText(data.name),
      relation: cleanDisplayText(data.relation),
      gender: cleanDisplayText(data.gender),
      age: data.age ?? "",
      blood_group: cleanDisplayText(data.blood_group),
      contact_no: cleanDisplayText(data.contact_no),
      email: cleanDisplayText(data.email),
      address: cleanDisplayText(data.address)
    } : payload });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createMember(req, res) {
  try {
    const memberPayload = buildMemberInsertPayload(req.body || {});
    if (!memberPayload.Name) return res.status(400).json({ success: false, message: "name is required" });

    let createdMember = null;
    let lastError = null;
    for (const table of MEMBER_TABLE_CANDIDATES) {
      const { data, error } = await supabase.from(table).insert([memberPayload]).select("*").maybeSingle();
      if (error) {
        lastError = error;
        if (isMissingTableError(error)) continue;
        throw new Error(error.message);
      }
      if (data) {
        createdMember = normalizeMemberRow(data);
        break;
      }
    }

    if (!createdMember && lastError && !isMissingTableError(lastError)) throw new Error(lastError.message);
    if (!createdMember) throw new Error("Unable to create member");
    return res.status(200).json({ success: true, data: createdMember });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateRegisteredMembership(req, res) {
  return updateRegisteredMember(req, res);
}

export async function updateMemberProfile(req, res) {
  try {
    const memberId = cleanText(req.params?.memberId);
    if (!memberId) return res.status(400).json({ success: false, message: "memberId is required" });

    const payload = {
      "Name": cleanDisplayText(req.body?.name),
      "Address Home": cleanDisplayText(req.body?.address_home),
      "Company Name": cleanDisplayText(req.body?.company_name),
      "Address Office": cleanDisplayText(req.body?.address_office),
      "Resident Landline": cleanDisplayText(req.body?.resident_landline),
      "Office Landline": cleanDisplayText(req.body?.office_landline),
      "Mobile": cleanText(req.body?.mobile) || null,
      "Email": cleanDisplayText(req.body?.email),
      contact: cleanDisplayText(req.body?.contact)
    };
    const profilePayload = {
      gender: cleanDisplayText(req.body?.gender) || null,
      date_of_birth: req.body?.date_of_birth || null,
      blood_group: cleanDisplayText(req.body?.blood_group) || null,
      marital_status: cleanDisplayText(req.body?.marital_status) || null,
      nationality: cleanDisplayText(req.body?.nationality) || null,
      aadhaar_id: cleanDisplayText(req.body?.aadhaar_id) || null,
      emergency_contact_name: cleanDisplayText(req.body?.emergency_contact_name) || null,
      emergency_contact_number: cleanDisplayText(req.body?.emergency_contact_number) || null,
      spouse_name: cleanDisplayText(req.body?.spouse_name) || null,
      spouse_contact: cleanDisplayText(req.body?.spouse_contact) || null,
      no_of_children: Number.isFinite(Number(req.body?.no_of_children)) ? Number(req.body.no_of_children) : 0,
      facebook: cleanDisplayText(req.body?.facebook) || null,
      twitter: cleanDisplayText(req.body?.twitter) || null,
      instagram: cleanDisplayText(req.body?.instagram) || null,
      linkedin: cleanDisplayText(req.body?.linkedin) || null,
      whatsapp: cleanDisplayText(req.body?.whatsapp) || null,
      updated_at: new Date().toISOString()
    };

    let updated = null;
    let lastError = null;
    for (const table of MEMBER_TABLE_CANDIDATES) {
      const { data, error } = await supabase.from(table).update(payload).eq("members_id", memberId).select("*").maybeSingle();
      if (error) {
        lastError = error;
        if (isMissingTableError(error)) continue;
        throw new Error(error.message);
      }
      if (data) {
        updated = normalizeMemberRow(data);
        break;
      }
    }

    if (!updated && lastError && !isMissingTableError(lastError)) throw new Error(lastError.message);
    if (!updated) return res.status(404).json({ success: false, message: "Member not found" });
    const { error: profileError } = await supabase.from(MEMBER_PROFILES_TABLE).upsert({
      members_id: memberId,
      ...profilePayload
    }, { onConflict: "members_id" });
    if (profileError) throw new Error(profileError.message);

    const profile = await fetchMemberProfileByMemberId(memberId);
    return res.status(200).json({ success: true, data: { member: updated, profile } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
