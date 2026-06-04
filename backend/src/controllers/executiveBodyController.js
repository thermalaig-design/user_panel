import { supabase } from "../config/supabaseClient.js";

const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";
const MEMBERS_TABLE = process.env.MEMBERS_TABLE || "Members";
const MEMBER_ROLES_TABLE = process.env.MEMBER_ROLES_TABLE || "member_roles";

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

function normalizeMemberRow(row = {}) {
  return {
    members_id: row.members_id || null,
    name: cleanDisplayText(row.Name),
    membership_number: "",
    mobile: normalizeMobileValue(row.Mobile || row.contact || "") || "",
    email: row.Email || "",
    company_name: row["Company Name"] || "",
    role: "",
    address_home: row["Address Home"] || "",
    address_office: row["Address Office"] || ""
  };
}

function normalizeRegMemberRow(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    membership_number: row["Membership number"] || "",
    role: row.role || "",
    joined_date: row.joined_date || null,
    is_active: row.is_active !== false,
    members_id: row.members_id || null,
    mobile: normalizeMobileValue(row.Mobile || "") || "",
    name: cleanDisplayText(row.Name)
  };
}

function normalizeMemberRoleRow(row = {}) {
  return {
    id: row.id || null,
    reg_id: row.reg_id || null,
    role_type: normalizeRoleType(row.role_type),
    title: row.title || "",
    subtitle: row.subtitle || "",
    name: cleanDisplayText(row.name),
    mobile: normalizeMobileValue(row.mobile || "") || "",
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
    .select('id, trust_id, "Membership number", role, joined_date, is_active, members_id, "Mobile", "Name"')
    .eq("trust_id", trustId)
    .order("joined_date", { ascending: true, nullsFirst: false });

  if (error) throw new Error(error.message);
  return (data || []).map(normalizeRegMemberRow);
}

async function fetchMembersByIds(memberIds = []) {
  if (!memberIds.length) return [];

  const { data, error } = await supabase
    .from(MEMBERS_TABLE)
    .select('members_id, "Name", "Mobile", "Email", "Company Name", contact, "Address Home", "Address Office"')
    .in("members_id", memberIds);

  if (error) throw new Error(error.message);
  return (data || []).map(normalizeMemberRow);
}

async function fetchRoleRowsByRegIds(regIds = []) {
  if (!regIds.length) return [];

  const { data, error } = await supabase
    .from(MEMBER_ROLES_TABLE)
    .select("id, reg_id, role_type, title, subtitle, name, mobile, created_at, updated_at")
    .in("reg_id", regIds)
    .order("created_at", { ascending: false, nullsFirst: false });

  if (error) throw new Error(error.message);
  return (data || []).map(normalizeMemberRoleRow);
}

export async function fetchExecutiveBody(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const regMembers = await fetchRegisteredMembersForTrust(trustId);
    const regIds = regMembers.map((item) => item.id).filter(Boolean);
    const memberIds = [...new Set(regMembers.map((item) => item.members_id).filter(Boolean))];
    const members = await fetchMembersByIds(memberIds);
    const roleRows = await fetchRoleRowsByRegIds(regIds);

    return res.status(200).json({
      success: true,
      data: mapExecutiveRoles(roleRows, regMembers, members),
      registeredMembers: mapRegisteredMembers(regMembers, members)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createExecutiveRole(req, res) {
  try {
    const regId = cleanText(req.body?.reg_id || req.body?.regId);
    const roleType = normalizeRoleType(req.body?.role_type || req.body?.roleType);
    const title = cleanText(req.body?.title);
    const subtitle = nullableText(req.body?.subtitle);

    if (!regId) {
      return res.status(400).json({ success: false, message: "reg_id is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }

    const { data: regMemberRow, error: regMemberError } = await supabase
      .from(REG_MEMBERS_TABLE)
      .select('id, members_id, "Mobile", "Name"')
      .eq("id", regId)
      .maybeSingle();

    if (regMemberError) throw new Error(regMemberError.message);
    if (!regMemberRow) {
      return res.status(404).json({ success: false, message: "Registered member not found" });
    }

    const { data, error } = await supabase
      .from(MEMBER_ROLES_TABLE)
      .insert([
        {
          reg_id: regId,
          role_type: roleType,
          title,
          subtitle,
          name: cleanDisplayText(regMemberRow?.Name) || null,
          mobile: normalizeMobileValue(regMemberRow?.Mobile),
          updated_at: new Date().toISOString()
        }
      ])
      .select("id, reg_id, role_type, title, subtitle, name, mobile, created_at, updated_at")
      .single();

    if (error) throw new Error(error.message);

    return res.status(201).json({
      success: true,
      data: normalizeMemberRoleRow(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateExecutiveRole(req, res) {
  try {
    const roleId = cleanText(req.params?.id);
    const roleType = normalizeRoleType(req.body?.role_type || req.body?.roleType);
    const title = cleanText(req.body?.title);
    const subtitle = nullableText(req.body?.subtitle);

    if (!roleId) {
      return res.status(400).json({ success: false, message: "role id is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }

    const { data, error } = await supabase
      .from(MEMBER_ROLES_TABLE)
      .update({
        role_type: roleType,
        title,
        subtitle,
        updated_at: new Date().toISOString()
      })
      .eq("id", roleId)
      .select("id, reg_id, role_type, title, subtitle, name, mobile, created_at, updated_at")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) {
      return res.status(404).json({ success: false, message: "Executive role not found" });
    }

    return res.status(200).json({
      success: true,
      data: normalizeMemberRoleRow(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
