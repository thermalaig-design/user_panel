import { supabase } from "../config/supabaseClient.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";

const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";
const MEMBERS_TABLE = process.env.MEMBERS_TABLE || "Members";
const MEMBER_ROLES_TABLE = process.env.MEMBER_ROLES_TABLE || "member_roles";
const MEMBER_TABLE_CANDIDATES = [...new Set([MEMBERS_TABLE, "Members", "members"].filter(Boolean))];
const QUERY_BATCH_SIZE = 100;
const EXECUTIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const EXECUTIVE_FEATURE_KEY = process.env.EXECUTIVE_FEATURE_KEY || "Executive Body";

const ROLE_TYPES = new Set(["committee", "elected"]);

function cleanText(value) {
  return String(value || "").trim();
}

function cleanDisplayText(value) {
  const normalized = cleanText(value);
  if (!normalized) return "";

  const lowered = normalized.toLowerCase();
  if (lowered === "null" || lowered === "undefined") return "";

  return normalized;
}

function pickFirst(row, keys = [], fallback = "") {
  for (const key of keys) {
    if (row?.[key] !== undefined && row?.[key] !== null && String(row[key]).trim() !== "") {
      return row[key];
    }
  }
  return fallback;
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function normalizeMobileValue(value) {
  const normalized = cleanDisplayText(value);
  if (!normalized) return null;

  const digitsOnly = normalized.replace(/[^\d]/g, "");
  return digitsOnly || null;
}

function nullableText(value) {
  const nextValue = cleanText(value);
  return nextValue || null;
}

function normalizeRoleType(value) {
  const normalized = cleanText(value).toLowerCase();
  return ROLE_TYPES.has(normalized) ? normalized : "committee";
}

function normalizeExecutiveStatus(value) {
  const normalized = cleanText(value).toLowerCase();
  return normalized === "inactive" ? "inactive" : "active";
}

function getRegMemberName(row = {}) {
  return cleanDisplayText(
    pickFirst(row, ["Name", "name", "member_name", "full_name", "memberName"])
  );
}

function getRegMemberMobile(row = {}) {
  return normalizeMobileValue(
    pickFirst(row, ["Mobile", "mobile", "contact", "phone", "mobile_no", "mobile_number"])
  ) || "";
}

function isEnumStatusError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("invalid input value for enum status");
}

async function insertMemberRoleWithStatusFallback(baseRow = {}, statusValue = "active") {
  const normalizedStatus = normalizeExecutiveStatus(statusValue);
  const attempts = [
    { ...baseRow, status: normalizedStatus },
    { ...baseRow, status: undefined },
    { ...baseRow, status: null }
  ];

  let lastError = null;
  for (const payload of attempts) {
    const cleanPayload = Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
    const { data, error } = await supabase.from(MEMBER_ROLES_TABLE).insert([cleanPayload]).select("*").single();

    if (!error) {
      return { data, error: null };
    }

    lastError = error;
    if (!isEnumStatusError(error)) break;
  }

  return { data: null, error: lastError };
}

async function updateMemberRoleWithStatusFallback(roleId, payload = {}) {
  const normalizedStatus = normalizeExecutiveStatus(payload.status);
  const attempts = [
    { ...payload, status: normalizedStatus },
    { ...payload, status: undefined },
    { ...payload, status: null }
  ];

  let lastError = null;
  for (const nextPayload of attempts) {
    const cleanPayload = Object.fromEntries(Object.entries(nextPayload).filter(([, value]) => value !== undefined));
    const { data, error } = await supabase.from(MEMBER_ROLES_TABLE).update(cleanPayload).eq("id", roleId).select("*").maybeSingle();

    if (!error) {
      return { data, error: null };
    }

    lastError = error;
    if (!isEnumStatusError(error)) {
      break;
    }
  }

  return { data: null, error: lastError };
}

function chunkArray(values = [], size = QUERY_BATCH_SIZE) {
  const chunks = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

async function getExecutivePermissions(userId) {
  const cleanUserId = cleanText(userId);
  if (!cleanUserId) {
    return { can_view: true, can_add: true, can_edit: true, can_delete: true };
  }
  return getUserFeaturePermissions(cleanUserId, EXECUTIVE_FEATURE_KEY);
}

function normalizeMemberRow(row = {}) {
  return {
    members_id: row.members_id || row.member_id || row.id || null,
    trust_id: pickFirst(row, ["trust_id", "trustId", "primary_trust_id", "Primary Trust Id", "Trust Id", "trust"]),
    trust_name: cleanDisplayText(pickFirst(row, ["trust_name", "trustName", "trust_title", "Trust Name"])),
    name: cleanDisplayText(pickFirst(row, ["Name", "name", "member_name"])),
    membership_number: "",
    mobile: normalizeMobileValue(pickFirst(row, ["Mobile", "mobile", "contact", "phone"])) || "",
    email: cleanDisplayText(pickFirst(row, ["Email", "email", "email_id"])),
    company_name: cleanDisplayText(pickFirst(row, ["Company Name", "company_name", "company"])),
    role: "",
    address_home: cleanDisplayText(pickFirst(row, ["Address Home", "address_home", "home_address"])),
    address_office: cleanDisplayText(pickFirst(row, ["Address Office", "address_office", "office_address"]))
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
    mobile: getRegMemberMobile(row),
    name: getRegMemberName(row)
  };
}

function normalizeMemberRoleRow(row = {}) {
  const rawPriority = row.priority;
  const normalizedPriority =
    rawPriority === null || rawPriority === undefined || String(rawPriority).trim() === ""
      ? null
      : Number.isFinite(Number(rawPriority))
        ? Number(rawPriority)
        : null;

  return {
    id: row.id || null,
    reg_id: row.reg_id || null,
    role_type: normalizeRoleType(row.role_type),
    title: row.title || "",
    subtitle: row.subtitle || "",
    name: cleanDisplayText(row.name),
    mobile: normalizeMobileValue(row.mobile || row.Mobile || "") || "",
    priority: normalizedPriority,
    privacy: Boolean(row.privacy),
    status: cleanText(row.status).toLowerCase() || "active",
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

function mapExecutiveRoles(roleRows = [], regMembers = [], members = []) {
  const regById = new Map(regMembers.map((item) => [item.id, item]));
  const membersById = new Map(members.map((item) => [item.members_id, item]));

  return roleRows.map((item) => {
    const regMember = regById.get(item.reg_id) || null;
    const memberRecord = regMember?.members_id ? membersById.get(regMember.members_id) || null : null;
    const member = {
      members_id: regMember?.members_id || memberRecord?.members_id || null,
      name: regMember?.name || memberRecord?.name || item.name || "",
      membership_number: regMember?.membership_number || "",
      mobile: regMember?.mobile || memberRecord?.mobile || item.mobile || "",
      email: memberRecord?.email || "",
      company_name: memberRecord?.company_name || "",
      role: regMember?.role || "",
      joined_date: regMember?.joined_date || null,
      is_active: regMember?.is_active !== false
    };

    return {
      ...item,
      member
    };
  });
}

function mapRegisteredMembers(regMembers = [], members = []) {
  const membersById = new Map(members.map((item) => [item.members_id, item]));
  return regMembers.map((item) => {
    const memberRecord = item.members_id ? membersById.get(item.members_id) || null : null;
    return {
      id: item.id,
      trust_id: item.trust_id,
      membership_number: item.membership_number,
      role: item.role,
      joined_date: item.joined_date,
      is_active: item.is_active,
      members_id: item.members_id,
      name: item.name || memberRecord?.name || "",
      mobile: item.mobile || memberRecord?.mobile || "",
      email: memberRecord?.email || "",
      company_name: memberRecord?.company_name || ""
    };
  });
}

async function fetchRegisteredMembersForTrust(trustId) {
  const { data, error } = await supabase
    .from(REG_MEMBERS_TABLE)
    .select("*")
    .eq("trust_id", trustId);

  if (error) throw new Error(error.message);
  return (data || [])
    .map(normalizeRegMemberRow)
    .sort((left, right) => cleanText(left.joined_date).localeCompare(cleanText(right.joined_date)));
}

async function fetchMembersByIds(memberIds = []) {
  if (!memberIds.length) return [];

  let lastError = null;

  for (const table of MEMBER_TABLE_CANDIDATES) {
    const combinedRows = [];
    let tableFailed = false;

    for (const idBatch of chunkArray(memberIds)) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .in("members_id", idBatch);

      if (error) {
        lastError = error;
        tableFailed = true;
        break;
      }

      combinedRows.push(...(data || []));
    }

    if (tableFailed) continue;
    return combinedRows.map(normalizeMemberRow);
  }

  throw new Error(
    `Unable to fetch members from ${MEMBER_TABLE_CANDIDATES.join(", ")}. ${String(lastError?.message || "Unknown error")}`
  );
}

async function fetchRoleRowsByRegIds(regIds = []) {
  if (!regIds.length) return [];

  const combinedRows = [];

  for (const idBatch of chunkArray(regIds)) {
    const { data, error } = await supabase
      .from(MEMBER_ROLES_TABLE)
      .select("*")
      .in("reg_id", idBatch);

    if (error) throw new Error(error.message);
    combinedRows.push(...(data || []));
  }

  return combinedRows
    .map(normalizeMemberRoleRow)
    .sort((left, right) => cleanText(right.created_at).localeCompare(cleanText(left.created_at)));
}

export async function fetchExecutiveBody(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);
    const userId = cleanText(req.query?.userId || req.query?.user_id);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "executive-bodies", "Executive Bodies"))) return;
    const permissions = await getExecutivePermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for executive body" });
    }

    const payload = await getOrSetServerCache(
      `executive-body:${trustId}`,
      async () => {
        const regMembers = await fetchRegisteredMembersForTrust(trustId);
        const regIds = regMembers.map((item) => item.id).filter(Boolean);
        const memberIds = [...new Set(regMembers.map((item) => item.members_id).filter(Boolean))];
        let members = [];
        try {
          members = await fetchMembersByIds(memberIds);
        } catch (error) {
          console.error("Executive body members fetch failed, falling back to reg_members only:", {
            trustId,
            memberIds,
            message: error?.message,
            stack: error?.stack
          });
        }
        let roleRows = [];
        try {
          roleRows = await fetchRoleRowsByRegIds(regIds);
        } catch (error) {
          if (!isMissingTableError(error)) throw error;
        }

        return {
          data: mapExecutiveRoles(roleRows, regMembers, members),
          registeredMembers: mapRegisteredMembers(regMembers, members)
        };
      },
      EXECUTIVE_CACHE_TTL_MS
    );

    return res.status(200).json({
      success: true,
      ...payload,
      permissions
    });
  } catch (error) {
    console.error("Executive body fetch failed:", {
      trustId: req.query?.trustId || req.query?.trust_id || null,
      message: error?.message,
      stack: error?.stack
    });
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createExecutiveRole(req, res) {
  try {
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const regId = cleanText(req.body?.reg_id || req.body?.regId);
    const roleType = normalizeRoleType(req.body?.role_type || req.body?.roleType);
    const title = cleanText(req.body?.title);
    const subtitle = nullableText(req.body?.subtitle);
    const rawPriority = String(req.body?.priority ?? "").trim();
    const priorityValue = rawPriority === "" ? null : Number(rawPriority);
    const privacyValue = req.body?.privacy;
    const statusValue = normalizeExecutiveStatus(req.body?.status);

    const permissions = await getExecutivePermissions(userId);
    if (!permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for executive body" });
    }

    if (!regId) {
      return res.status(400).json({ success: false, message: "reg_id is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }
    if (priorityValue !== null && (!Number.isInteger(priorityValue) || priorityValue < 1)) {
      return res.status(400).json({ success: false, message: "priority must be 1 or above" });
    }
    if (typeof privacyValue !== "boolean") {
      return res.status(400).json({ success: false, message: "privacy must be true or false" });
    }
    const { data: regMemberRow, error: regMemberError } = await supabase
      .from(REG_MEMBERS_TABLE)
      .select("*")
      .eq("id", regId)
      .maybeSingle();

    if (regMemberError) throw new Error(regMemberError.message);
    if (!regMemberRow) {
      return res.status(404).json({ success: false, message: "Registered member not found" });
    }

    console.log("Executive body create reg member lookup:", {
      regId,
      regMemberRow: {
        id: regMemberRow.id || null,
        Name: regMemberRow.Name ?? null,
        name: regMemberRow.name ?? null,
        member_name: regMemberRow.member_name ?? null,
        full_name: regMemberRow.full_name ?? null,
        Mobile: regMemberRow.Mobile ?? null,
        mobile: regMemberRow.mobile ?? null,
        mobile_no: regMemberRow.mobile_no ?? null,
        mobile_number: regMemberRow.mobile_number ?? null
      },
      resolvedName: getRegMemberName(regMemberRow),
      resolvedMobile: getRegMemberMobile(regMemberRow)
    });

    const { data, error } = await insertMemberRoleWithStatusFallback({
      reg_id: regId,
      role_type: roleType,
      title,
      subtitle,
      priority: priorityValue,
      privacy: privacyValue,
      name: getRegMemberName(regMemberRow) || null,
      Mobile: getRegMemberMobile(regMemberRow) || null,
      updated_at: new Date().toISOString()
    }, "active");

    console.log("Executive body create payload:", {
      reg_id: regId,
      role_type: roleType,
      title,
      subtitle,
      priority: priorityValue,
      privacy: privacyValue,
      status: "active",
      name: getRegMemberName(regMemberRow) || null,
      Mobile: getRegMemberMobile(regMemberRow) || null
    });

    if (error) throw new Error(error.message);

    invalidateServerCache("executive-body:");

    return res.status(201).json({
      success: true,
      data: normalizeMemberRoleRow(data)
    });
  } catch (error) {
    console.error("Executive body create failed:", {
      body: req.body || null,
      message: error?.message,
      stack: error?.stack
    });
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateExecutiveRole(req, res) {
  try {
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const roleId = cleanText(req.params?.id);
    const roleType = normalizeRoleType(req.body?.role_type || req.body?.roleType);
    const title = cleanText(req.body?.title);
    const subtitle = nullableText(req.body?.subtitle);
    const rawPriority = String(req.body?.priority ?? "").trim();
    const priorityValue = rawPriority === "" ? null : Number(rawPriority);
    const privacyValue = req.body?.privacy;
    const statusValue = normalizeExecutiveStatus(req.body?.status);

    const permissions = await getExecutivePermissions(userId);
    if (!permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for executive body" });
    }

    if (!roleId) {
      return res.status(400).json({ success: false, message: "role id is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }
    if (priorityValue !== null && (!Number.isInteger(priorityValue) || priorityValue < 1)) {
      return res.status(400).json({ success: false, message: "priority must be 1 or above" });
    }
    if (typeof privacyValue !== "boolean") {
      return res.status(400).json({ success: false, message: "privacy must be true or false" });
    }
    const { data, error } = await updateMemberRoleWithStatusFallback(roleId, {
      role_type: roleType,
      title,
      subtitle,
      priority: priorityValue,
      privacy: privacyValue,
      updated_at: new Date().toISOString(),
      status: "active"
    });

    if (error) throw new Error(error.message);
    if (!data) {
      return res.status(404).json({ success: false, message: "Executive role not found" });
    }

    invalidateServerCache("executive-body:");

    return res.status(200).json({
      success: true,
      data: normalizeMemberRoleRow(data)
    });
  } catch (error) {
    console.error("Executive body update failed:", {
      roleId: req.params?.id || null,
      body: req.body || null,
      message: error?.message,
      stack: error?.stack
    });
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteExecutiveRole(req, res) {
  try {
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const roleId = cleanText(req.params?.id);

    const permissions = await getExecutivePermissions(userId);
    if (!permissions.can_delete) {
      return res.status(403).json({ success: false, message: "You do not have delete access for executive body" });
    }

    if (!roleId) {
      return res.status(400).json({ success: false, message: "role id is required" });
    }

    const { data, error } = await supabase
      .from(MEMBER_ROLES_TABLE)
      .delete()
      .eq("id", roleId)
      .select("id")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) {
      return res.status(404).json({ success: false, message: "Executive role not found" });
    }

    invalidateServerCache("executive-body:");

    return res.status(200).json({ success: true, message: "Executive role deleted" });
  } catch (error) {
    console.error("Executive body delete failed:", {
      roleId: req.params?.id || null,
      body: req.body || null,
      message: error?.message,
      stack: error?.stack
    });
    return res.status(500).json({ success: false, message: error.message });
  }
}
