import { supabase } from "../config/supabaseClient.js";
import { getUserFeaturePermissions } from "../services/permissionService.js";

const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";
const MEMBERS_TABLE = process.env.MEMBERS_TABLE || "Members";
const MEMBER_PROFILES_TABLE = process.env.MEMBER_PROFILES_TABLE || "member_profiles";
const FAMILY_MEMBERS_TABLE = process.env.FAMILY_MEMBERS_TABLE || "family_members";
const MEMBER_TABLE_CANDIDATES = [...new Set([MEMBERS_TABLE, "Members", "members"].filter(Boolean))];
const MEMBER_FEATURE_KEY = process.env.MEMBER_FEATURE_KEY || "User Profile";
const TRUST_TABLE_CANDIDATES = [...new Set([process.env.TRUSTS_TABLE, "Trust", "trusts", "trust", "mst_trusts"].filter(Boolean))];
const REG_MEMBERS_FETCH_BATCH_SIZE = 1000;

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

function rowMatchesIdentifier(row = {}, identifier = "") {
  const cleanIdentifier = cleanText(identifier).toLowerCase();
  if (!cleanIdentifier) return false;
  return [row?.members_id, row?.member_id, row?.memberId, row?.id]
    .map((value) => cleanText(value).toLowerCase())
    .some((value) => value === cleanIdentifier);
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function isMissingColumnError(error, columnName = "") {
  const message = String(error?.message || "").toLowerCase();
  const normalizedColumn = String(columnName || "").toLowerCase();
  return (
    message.includes("could not find the column") ||
    message.includes("column") && message.includes("does not exist") ||
    (normalizedColumn && message.includes(normalizedColumn))
  );
}

function normalizeTrustRow(row = {}) {
  return {
    id: row.id || row.trust_id || null,
    name: cleanDisplayText(pickFirst(row, ["name", "trust_name", "title"])) || "Unnamed Trust"
  };
}

async function fetchTrustNamesByIds(trustIds = []) {
  const normalizedIds = [...new Set(trustIds.map((value) => cleanText(value)).filter(Boolean))];
  if (!normalizedIds.length) return new Map();

  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").in("id", normalizedIds);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }
    const map = new Map();
    for (const row of data || []) {
      const item = normalizeTrustRow(row);
      if (item.id) map.set(cleanText(item.id).toLowerCase(), item.name);
    }
    return map;
  }

  return new Map();
}

function normalizeMemberRow(row = {}) {
  const mobile = normalizeMobileValue(pickFirst(row, [
    "Mobile",
    "mobile",
    "mobile_no",
    "mobile_number",
    "contact",
    "phone",
    "contact_no",
    "contactnumber1"
  ]));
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
    mobile,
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
  const mobile = normalizeMobileValue(pickFirst(row, [
    "Mobile",
    "mobile",
    "mobile_no",
    "mobile_number",
    "contact",
    "phone",
    "contact_no",
    "contactnumber1"
  ]));
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    membership_number: cleanDisplayText(pickFirst(row, ["membership_number", "Membership number", "membershipNo", "membership_no"])),
    role: cleanDisplayText(pickFirst(row, ["role", "member_role"])),
    joined_date: row.joined_date || null,
    is_active: row.is_active !== false,
    members_id: row.members_id || null,
    mobile,
    name: cleanDisplayText(pickFirst(row, ["Name", "name", "member_name", "members_name"]))
  };
}

function getMemberDisplayName(row = {}) {
  return cleanDisplayText(row.Name ?? row.name ?? row.member_name ?? row.members_name ?? "");
}

function getNamePayload(body = {}) {
  const resolvedName = cleanDisplayText(body?.name);
  return {
    Name: resolvedName
  };
}

function dumpMemberMobileColumns(row = {}) {
  return {
    id: row.id || null,
    members_id: row.members_id || row.member_id || null,
    Name: row.Name ?? row.name ?? row.member_name ?? null,
    mobile: row.mobile ?? null,
    Mobile: row.Mobile ?? null,
    mobile_no: row.mobile_no ?? null,
    mobile_number: row.mobile_number ?? null,
    contact: row.contact ?? null,
    phone: row.phone ?? null,
    contact_no: row.contact_no ?? null,
    contactnumber1: row.contactnumber1 ?? null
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
  const { data, error } = await supabase.from(MEMBER_PROFILES_TABLE).select("*");
  if (error) throw new Error(error.message);
  const row = (data || []).find((item) => rowMatchesIdentifier(item, memberId));
  return row ? normalizeMemberProfileRow(row) : null;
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
  const rows = [];
  for (let start = 0; ; start += REG_MEMBERS_FETCH_BATCH_SIZE) {
    const { data, error } = await supabase
      .from(REG_MEMBERS_TABLE)
      .select("*")
      .order("joined_date", { ascending: false, nullsFirst: false })
      .range(start, start + REG_MEMBERS_FETCH_BATCH_SIZE - 1);
    if (error) throw new Error(error.message);
    const batch = data || [];
    rows.push(...batch);
    if (batch.length < REG_MEMBERS_FETCH_BATCH_SIZE) break;
  }

  return rows.map(normalizeRegMemberRow).sort((left, right) => cleanText(right.joined_date).localeCompare(cleanText(left.joined_date)));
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

async function fetchMembersByExactMobile(mobileDigits = "", trustId = "") {
  const digits = normalizeMobileValue(mobileDigits);
  if (!digits) return [];

  const matches = [];
  for (const table of MEMBER_TABLE_CANDIDATES) {
    const numericMobile = Number(digits);
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq("Mobile", numericMobile);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    for (const row of data || []) {
      const normalized = normalizeMemberRow(row);
      if (normalizeMobileValue(normalized.mobile) !== digits) continue;
      const memberType = trustId && cleanText(normalized.trust_id).toLowerCase() === cleanText(trustId).toLowerCase()
        ? "my"
        : "others";
      matches.push({
        ...normalized,
        member_type: memberType,
        is_my: memberType === "my",
        is_editable: memberType === "my"
      });
    }

    console.log("[searchMembersByMobile] members table exact query", { table, rows: (data || []).length, mobile: digits });
  }

  return matches;
}

async function fetchMembersByIds(memberIds = []) {
  const normalizedIds = [...new Set((memberIds || []).map((value) => cleanText(value)).filter(Boolean))];
  if (!normalizedIds.length) return [];

  const matches = [];
  for (const table of MEMBER_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").in("members_id", normalizedIds);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }
    for (const row of data || []) {
      matches.push(normalizeMemberRow(row));
    }
    if (matches.length) break;
  }
  return matches;
}

async function fetchRegisteredMembersByExactMobile(mobileDigits = "", trustId = "") {
  const digits = normalizeMobileValue(mobileDigits);
  if (!digits) return [];

  const matches = [];
  const numericMobile = Number(digits);
  const { data, error } = await supabase
    .from(REG_MEMBERS_TABLE)
    .select("*")
    .eq("Mobile", numericMobile);
  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }

  for (const row of data || []) {
    const normalized = normalizeRegMemberRow(row);
    if (normalizeMobileValue(normalized.mobile) !== digits) continue;
    const memberType = trustId && cleanText(normalized.trust_id).toLowerCase() === cleanText(trustId).toLowerCase()
      ? "my"
      : "others";
    matches.push({
      ...normalized,
      member_type: memberType,
      is_my: memberType === "my",
      is_editable: memberType === "my",
      is_registered: true
    });
  }
  console.log("[searchMembersByMobile] reg_members exact query", { rows: (data || []).length, mobile: digits });

  return matches;
}

async function fetchRegisteredMembersByMobileFirst(mobileDigits = "", trustId = "") {
  const digits = normalizeMobileValue(mobileDigits);
  if (!digits) return [];

  const matches = [];
  const numericMobile = Number(digits);
  const { data, error } = await supabase
    .from(REG_MEMBERS_TABLE)
    .select("*")
    .eq("Mobile", numericMobile);
  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }

  for (const row of data || []) {
    const normalized = normalizeRegMemberRow(row);
    if (normalizeMobileValue(normalized.mobile) !== digits) continue;
    const memberType = trustId && cleanText(normalized.trust_id).toLowerCase() === cleanText(trustId).toLowerCase()
      ? "my"
      : "others";
    matches.push({
      ...normalized,
      member_type: memberType,
      is_my: memberType === "my",
      is_editable: memberType === "my",
      is_registered: true
    });
  }
  console.log("[searchMembersByMobile] reg_members first exact query", { rows: (data || []).length, mobile: digits });

  return matches;
}

function buildSearchItemFromRegistration(registration, member = null, trustId = "") {
  const normalizedMember = member ? normalizeMemberRow(member) : null;
  const mobile = cleanText(registration?.mobile || normalizedMember?.mobile || "");
  const name = cleanDisplayText(registration?.name || normalizedMember?.name || "");
  const item = {
    ...(normalizedMember || {}),
    ...(registration || {}),
    id: registration?.id || normalizedMember?.members_id || normalizedMember?.sno || null,
    members_id: registration?.members_id || normalizedMember?.members_id || null,
    name,
    mobile,
    email: cleanDisplayText(normalizedMember?.email || ""),
    address_home: normalizedMember?.address_home || "",
    address_office: normalizedMember?.address_office || "",
    company_name: normalizedMember?.company_name || "",
    resident_landline: normalizedMember?.resident_landline || "",
    office_landline: normalizedMember?.office_landline || "",
    contact: normalizedMember?.contact || "",
    membership_number: registration?.membership_number || "",
    role: registration?.role || "",
    joined_date: registration?.joined_date || null,
    is_active: registration?.is_active !== false,
    is_registered: true
  };

  const rowTrustId = cleanText(registration?.trust_id || normalizedMember?.trust_id || "");
  const memberType = trustId && rowTrustId && rowTrustId.toLowerCase() === cleanText(trustId).toLowerCase() ? "my" : "others";

  return {
    ...item,
    member_type: memberType,
    is_my: memberType === "my",
    is_editable: memberType === "my"
  };
}

function buildMemberInsertPayload(body = {}) {
  return {
    trust_id: cleanText(body?.trustId || body?.trust_id) || null,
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

function buildMembershipNumberPayload(membershipNumber, basePayload = {}) {
  const value = cleanDisplayText(membershipNumber);
  if (!value) return { ...basePayload };

  return {
    ...basePayload,
    "Membership number": value
  };
}

function buildMemberNamePayload(body = {}) {
  const resolvedName = cleanDisplayText(body?.name);
  return {
    Name: resolvedName
  };
}

function buildLowercaseMemberNamePayload(body = {}) {
  const resolvedName = cleanDisplayText(body?.name);
  return {
    name: resolvedName,
    member_name: resolvedName,
    members_name: resolvedName
  };
}

async function getMemberPermissions(userId) {
  const cleanUserId = cleanText(userId);
  if (!cleanUserId) {
    return { can_view: true, can_add: true, can_edit: true, can_delete: true };
  }
  return getUserFeaturePermissions(cleanUserId, MEMBER_FEATURE_KEY);
}

function hasMemberPermission(permissions, action = "view") {
  if (action === "add") return Boolean(permissions?.can_add);
  if (action === "edit") return Boolean(permissions?.can_edit);
  if (action === "delete") return Boolean(permissions?.can_delete);
  return Boolean(permissions?.can_view);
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
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);
    const permissions = await getMemberPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for members" });
    }
    const limit = Number(req.query?.limit || 0);
    const offset = Number(req.query?.offset || 0);
    const items = await fetchAllMembersDirectory(limit > 0 ? limit : null, offset);
    const enrichedItems = trustId
      ? items.map((row) => {
          const rowTrustId = cleanText(row.trust_id || row.trustId || row.primary_trust_id || row["Primary Trust Id"] || row["Trust Id"] || row.trust);
          const memberType = rowTrustId && trustId && rowTrustId.toLowerCase() === trustId.toLowerCase()
            ? "my"
            : "others";
          return {
            ...row,
            member_type: memberType,
            is_my: memberType === "my",
            is_editable: memberType === "my"
          };
        })
      : items;
    return res.status(200).json({ success: true, data: enrichedItems, meta: { limit: limit > 0 ? limit : null, offset }, permissions });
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

    // Step 1: Fetch all reg_members for this trust in batches to avoid row caps
    // reg_members.trust_id (uuid) = current trust's id
    const regMembers = [];
    for (let start = 0; ; start += REG_MEMBERS_FETCH_BATCH_SIZE) {
      let query = supabase
        .from(REG_MEMBERS_TABLE)
        .select("*")
        .order("joined_date", { ascending: false, nullsFirst: false })
        .range(start, start + REG_MEMBERS_FETCH_BATCH_SIZE - 1);
      if (trustId) query = query.eq("trust_id", trustId);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      const batch = (data || []).map(normalizeRegMemberRow);
      regMembers.push(...batch);
      if (batch.length < REG_MEMBERS_FETCH_BATCH_SIZE) break;
    }

    // Step 2: Batch-fetch Members table — only real columns from schema:
    //   members_id (uuid), trust_id (text)
    // Members.trust_id (text) stores the trust UUID as a string — tells us member's original trust
    const memberIds = [...new Set(regMembers.map((r) => cleanText(r.members_id)).filter(Boolean))];
    const memberTrustMap = new Map();
    const memberNameMap = new Map();

    if (memberIds.length > 0 && trustId) {
      for (const table of MEMBER_TABLE_CANDIDATES) {
        // First check if the table exists to avoid querying a non-existent table in chunks
        const { error: testError } = await supabase.from(table).select("members_id").limit(1);
        if (testError && isMissingTableError(testError)) continue;

        // Table exists! Fetch in chunks of 100 to avoid URI too long (fetch failed) error
        const chunkSize = 100;
        for (let i = 0; i < memberIds.length; i += chunkSize) {
          const chunk = memberIds.slice(i, i + chunkSize);
          
          const { data: membersData, error: membersError } = await supabase
            .from(table)
            .select("*")
            .in("members_id", chunk);

          if (membersError) {
            console.error(`[fetchRegisteredMembersDirectory] Members chunk fetch error:`, membersError.message);
            continue;
          }

          for (const row of membersData || []) {
            const mId = cleanText(row.members_id);
            const mTrustId = cleanText(row.trust_id || "").toLowerCase();
            if (mId && !memberTrustMap.has(mId)) {
              memberTrustMap.set(mId, mTrustId);
            }
            if (mId && !memberNameMap.has(mId)) {
              memberNameMap.set(mId, getMemberDisplayName(row));
            }
          }
        }
        break; // Successfully processed the correct table, no need to try others
      }
    }

    // Step 3: Compute member_type by comparing Members.trust_id (text) with current trustId (uuid)
    // Both are UUID values — compare case-insensitively to handle text vs uuid type difference
    const normalizedTrustId = trustId.toLowerCase();
    const originalTrustNames = await fetchTrustNamesByIds([...memberTrustMap.values()]);

    const enrichedMembers = regMembers.map((row) => {
      const memberKey = cleanText(row.members_id);
      const originalTrustId = memberTrustMap.get(memberKey) || "";
      const resolvedName = cleanDisplayText(row.name || memberNameMap.get(memberKey) || "");
      // "my"     → Members.trust_id == current trust  (member originally belongs here)
      // "others" → Members.trust_id != current trust  (member from another trust, registered here)
      const memberType = normalizedTrustId && originalTrustId && originalTrustId === normalizedTrustId
        ? "my"
        : "others";
      return {
        ...row,
        name: resolvedName,
        Name: resolvedName,
        member_name: resolvedName,
        members_name: resolvedName,
        member_original_trust_id: originalTrustId,
        member_original_trust_name: originalTrustNames.get(cleanText(originalTrustId).toLowerCase()) || "",
        member_type: memberType,
        is_my: memberType === "my",
        is_editable: memberType === "my"
      };
    });

    return res.status(200).json({ success: true, data: enrichedMembers, permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function searchMembersByMobile(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);
    const userId = cleanText(req.query?.userId || req.query?.user_id);
    const mobile = normalizeMobileValue(req.query?.mobile || "");
    const permissions = await getMemberPermissions(userId);

    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for members" });
    }

    if (!mobile || mobile.length !== 10) {
      return res.status(400).json({ success: false, message: "A valid 10-digit mobile number is required" });
    }

    const registeredMobileMatches = await fetchRegisteredMembersByMobileFirst(mobile, trustId);
    const memberMatches = await fetchMembersByExactMobile(mobile, trustId);
    console.log("[searchMembersByMobile] trace", {
      mobile,
      trustId,
      memberMatches: memberMatches.length,
      registeredMobileMatches: registeredMobileMatches.length
    });
    const memberIds = [...new Set(registeredMobileMatches.map((item) => cleanText(item.members_id)).filter(Boolean))];
    const linkedMembers = memberIds.length ? await fetchMembersByIds(memberIds) : [];
    const memberById = new Map(linkedMembers.map((item) => [cleanText(item.members_id), item]));
    const memberByMobile = new Map(memberMatches.map((item) => [cleanText(item.mobile), item]));

    const registeredItems = registeredMobileMatches.map((registration) => {
      const member =
        memberById.get(cleanText(registration.members_id)) ||
        memberByMobile.get(cleanText(registration.mobile)) ||
        null;
      return buildSearchItemFromRegistration(registration, member, trustId);
    });

    const standaloneMemberItems = memberMatches
      .filter((member) => !registeredMobileMatches.some((registration) => cleanText(registration.members_id) === cleanText(member.members_id)))
      .map((member) => ({
        ...member,
        id: member.members_id || member.sno || null,
        members_id: member.members_id || null,
        membership_number: "",
        role: "",
        joined_date: null,
        is_active: true,
        is_registered: false,
        member_type: trustId && cleanText(member.trust_id).toLowerCase() === cleanText(trustId).toLowerCase() ? "my" : "others",
        is_my: trustId && cleanText(member.trust_id).toLowerCase() === cleanText(trustId).toLowerCase(),
        is_editable: trustId && cleanText(member.trust_id).toLowerCase() === cleanText(trustId).toLowerCase()
      }));

    const items = [...registeredItems, ...standaloneMemberItems];

    const uniqueItems = [];
    const seenKeys = new Set();
    for (const item of items) {
      const key = cleanText(item.members_id || item.id || item.mobile);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      uniqueItems.push(item);
    }
    console.log("[searchMembersByMobile] uniqueItems", uniqueItems.length, uniqueItems.map((item) => ({
      id: item.id || null,
      members_id: item.members_id || null,
      name: item.name || "",
      mobile: item.mobile || ""
    })));

    return res.status(200).json({
      success: true,
      data: uniqueItems,
      meta: {
        mobile,
        count: uniqueItems.length,
        registeredCount: uniqueItems.filter((item) => item.is_registered).length
      },
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}


export async function registerExistingMember(req, res) {
  try {
    const trustId = cleanText(req.body?.trustId || req.body?.trust_id);
    const memberId = cleanText(req.body?.memberId || req.body?.member_id || req.body?.members_id);
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!trustId) return res.status(400).json({ success: false, message: "trustId is required" });
    if (!memberId) return res.status(400).json({ success: false, message: "memberId is required" });
    if (!hasMemberPermission(permissions, "add")) {
      return res.status(403).json({ success: false, message: "You do not have add access for members" });
    }
    const payload = buildMembershipNumberPayload(req.body?.membership_number, {
      trust_id: trustId,
      members_id: memberId,
      ...getNamePayload(req.body),
      role: cleanDisplayText(req.body?.role),
      joined_date: req.body?.joined_date || null,
      is_active: req.body?.is_active !== false
    });
    const { data: existingRow, error: existingError } = await supabase
      .from(REG_MEMBERS_TABLE)
      .select("*")
      .eq("trust_id", trustId)
      .eq("members_id", memberId)
      .maybeSingle();
    if (existingError) throw new Error(existingError.message);

    let result;
    if (existingRow?.id) {
      result = await supabase.from(REG_MEMBERS_TABLE).update(payload).eq("id", existingRow.id).select("*").maybeSingle();
      if (result.error && isMissingColumnError(result.error, "Membership number")) {
        const fallbackPayload = {
          ...getNamePayload(req.body),
          role: cleanDisplayText(req.body?.role),
          joined_date: req.body?.joined_date || null,
          is_active: req.body?.is_active !== false
        };
        result = await supabase.from(REG_MEMBERS_TABLE).update(fallbackPayload).eq("id", existingRow.id).select("*").maybeSingle();
      }
    } else {
      result = await supabase.from(REG_MEMBERS_TABLE).insert([payload]).select("*").maybeSingle();
      if (result.error && isMissingColumnError(result.error, "Membership number")) {
        const fallbackPayload = {
          trust_id: trustId,
          members_id: memberId,
          ...getNamePayload(req.body),
          role: cleanDisplayText(req.body?.role),
          joined_date: req.body?.joined_date || null,
          is_active: req.body?.is_active !== false
        };
        result = await supabase.from(REG_MEMBERS_TABLE).insert([fallbackPayload]).select("*").maybeSingle();
      }
    }
    const { data, error } = result;
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: normalizeRegMemberRow(data || payload) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateRegisteredMember(req, res) {
  try {
    const regId = cleanText(req.params?.regId);
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!regId) return res.status(400).json({ success: false, message: "regId is required" });
    if (!hasMemberPermission(permissions, "edit")) {
      return res.status(403).json({ success: false, message: "You do not have edit access for members" });
    }
    const payload = buildMembershipNumberPayload(req.body?.membership_number, {
      ...getNamePayload(req.body),
      role: cleanDisplayText(req.body?.role),
      joined_date: req.body?.joined_date || null,
      is_active: req.body?.is_active !== false
    });
    let result = await supabase.from(REG_MEMBERS_TABLE).update(payload).eq("id", regId).select("*").maybeSingle();
    if (result.error && (isMissingColumnError(result.error, "Name") || isMissingColumnError(result.error, "name"))) {
      const fallbackPayload = buildMembershipNumberPayload(req.body?.membership_number, {
        ...buildLowercaseMemberNamePayload(req.body),
        role: cleanDisplayText(req.body?.role),
        joined_date: req.body?.joined_date || null,
        is_active: req.body?.is_active !== false
      });
      result = await supabase.from(REG_MEMBERS_TABLE).update(fallbackPayload).eq("id", regId).select("*").maybeSingle();
    }
    if (result.error && isMissingColumnError(result.error, "Membership number")) {
      const fallbackPayload = {
        ...buildLowercaseMemberNamePayload(req.body),
        role: cleanDisplayText(req.body?.role),
        joined_date: req.body?.joined_date || null,
        is_active: req.body?.is_active !== false
      };
      result = await supabase.from(REG_MEMBERS_TABLE).update(fallbackPayload).eq("id", regId).select("*").maybeSingle();
    }
    const { data, error } = result;
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: normalizeRegMemberRow(data || payload) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteRegisteredMember(req, res) {
  try {
    const regId = cleanText(req.params?.regId);
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!regId) return res.status(400).json({ success: false, message: "regId is required" });
    if (!hasMemberPermission(permissions, "delete")) {
      return res.status(403).json({ success: false, message: "You do not have delete access for members" });
    }

    const { error } = await supabase.from(REG_MEMBERS_TABLE).delete().eq("id", regId);
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: { id: regId } });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createFamilyMember(req, res) {
  try {
    const memberId = cleanText(req.body?.members_id || req.body?.memberId || req.body?.member_id);
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!memberId) return res.status(400).json({ success: false, message: "members_id is required" });
    if (!hasMemberPermission(permissions, "add")) {
      return res.status(403).json({ success: false, message: "You do not have add access for members" });
    }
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
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const permissions = await getMemberPermissions(userId);
    const memberPayload = buildMemberInsertPayload(req.body || {});
    if (!memberPayload.Name) return res.status(400).json({ success: false, message: "name is required" });
    if (!hasMemberPermission(permissions, "add")) {
      return res.status(403).json({ success: false, message: "You do not have add access for members" });
    }

    let createdMember = null;
    let lastError = null;
    for (const table of MEMBER_TABLE_CANDIDATES) {
      let result = await supabase.from(table).insert([memberPayload]).select("*").maybeSingle();
      if (result.error && isMissingColumnError(result.error, "trust_id")) {
        const { trust_id, ...fallbackPayload } = memberPayload;
        result = await supabase.from(table).insert([fallbackPayload]).select("*").maybeSingle();
      }
      const { data, error } = result;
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
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const permissions = await getMemberPermissions(userId);
    if (!memberId) return res.status(400).json({ success: false, message: "memberId is required" });
    if (!hasMemberPermission(permissions, "edit")) {
      return res.status(403).json({ success: false, message: "You do not have edit access for members" });
    }

    const payload = {
      ...buildMemberNamePayload(req.body),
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
      profile_photo_url: cleanDisplayText(req.body?.profile_photo_url) || null,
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
        if (isMissingColumnError(error, "Name") || isMissingColumnError(error, "name")) {
          const fallbackResult = await supabase.from(table).update({
            ...buildLowercaseMemberNamePayload(req.body),
            "Address Home": cleanDisplayText(req.body?.address_home),
            "Company Name": cleanDisplayText(req.body?.company_name),
            "Address Office": cleanDisplayText(req.body?.address_office),
            "Resident Landline": cleanDisplayText(req.body?.resident_landline),
            "Office Landline": cleanDisplayText(req.body?.office_landline),
            "Mobile": cleanText(req.body?.mobile) || null,
            "Email": cleanDisplayText(req.body?.email),
            contact: cleanDisplayText(req.body?.contact)
          }).eq("members_id", memberId).select("*").maybeSingle();
          if (fallbackResult.error) {
            lastError = fallbackResult.error;
            if (isMissingTableError(fallbackResult.error)) continue;
            throw new Error(fallbackResult.error.message);
          }
          if (fallbackResult.data) {
            updated = normalizeMemberRow(fallbackResult.data);
            break;
          }
          continue;
        }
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
