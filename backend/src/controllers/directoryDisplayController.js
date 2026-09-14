import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";

const DIRECTORY_TABLE = process.env.DIRECTORY_VIEW_ROLES_TABLE || "directory_view_roles";
const DIRECTORY_FEATURE_KEY = process.env.DIRECTORY_FEATURE_KEY || "feature_directory";
const FULL_ACCESS = { can_view: true, can_add: true, can_edit: true, can_delete: true };

function cleanText(value) {
  return String(value || "").trim();
}

function normalizeStatus(value) {
  const normalized = cleanText(value).toLowerCase();
  return normalized === "inactive" ? "inactive" : "active";
}

function normalizeDirectoryRole(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    role: row.role || "",
    status: normalizeStatus(row.status),
    created_at: row.created_at || null
  };
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

async function getDirectoryPermissions(userId) {
  const cleanUserId = cleanText(userId);
  if (!cleanUserId) return FULL_ACCESS;
  try {
    return await getUserFeaturePermissions(cleanUserId, DIRECTORY_FEATURE_KEY);
  } catch {
    return FULL_ACCESS;
  }
}

export async function fetchDirectoryDisplayRoles(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.query?.trust_id);
    const userId = cleanText(req.query?.userId || req.query?.user_id);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "directory-display", "Directory Display"))) return;

    const permissions = await getDirectoryPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for directory display" });
    }

    const { data, error } = await supabase
      .from(DIRECTORY_TABLE)
      .select("*")
      .eq("trust_id", trustId)
      .order("created_at", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        return res.status(200).json({ success: true, data: [], permissions });
      }
      throw new Error(error.message);
    }

    return res.status(200).json({
      success: true,
      data: (data || []).map(normalizeDirectoryRole),
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createDirectoryDisplayRole(req, res) {
  try {
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const trustId = cleanText(req.body?.trustId || req.body?.trust_id);
    const role = cleanText(req.body?.role);
    const status = normalizeStatus(req.body?.status);

    const permissions = await getDirectoryPermissions(userId);
    if (!permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for directory display" });
    }

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!role) {
      return res.status(400).json({ success: false, message: "role is required" });
    }

    const { data, error } = await supabase
      .from(DIRECTORY_TABLE)
      .insert([{ trust_id: trustId, role, status }])
      .select("*")
      .single();

    if (error) throw new Error(error.message);

    return res.status(201).json({ success: true, data: normalizeDirectoryRole(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateDirectoryDisplayRole(req, res) {
  try {
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const roleId = cleanText(req.params?.id);
    const role = cleanText(req.body?.role);
    const status = normalizeStatus(req.body?.status);

    const permissions = await getDirectoryPermissions(userId);
    if (!permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for directory display" });
    }
    if (!roleId) {
      return res.status(400).json({ success: false, message: "id is required" });
    }
    if (!role) {
      return res.status(400).json({ success: false, message: "role is required" });
    }

    const { data, error } = await supabase
      .from(DIRECTORY_TABLE)
      .update({ role, status })
      .eq("id", roleId)
      .select("*")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) {
      return res.status(404).json({ success: false, message: "Directory role not found" });
    }

    return res.status(200).json({ success: true, data: normalizeDirectoryRole(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteDirectoryDisplayRole(req, res) {
  try {
    const userId = cleanText(req.body?.userId || req.body?.user_id);
    const roleId = cleanText(req.params?.id);

    const permissions = await getDirectoryPermissions(userId);
    if (!permissions.can_delete) {
      return res.status(403).json({ success: false, message: "You do not have delete access for directory display" });
    }
    if (!roleId) {
      return res.status(400).json({ success: false, message: "id is required" });
    }

    const { error } = await supabase.from(DIRECTORY_TABLE).delete().eq("id", roleId);
    if (error) throw new Error(error.message);

    return res.status(200).json({ success: true, message: "Directory role deleted successfully" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
