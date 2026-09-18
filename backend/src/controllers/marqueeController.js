import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";

const MARQUEE_TABLE = process.env.MARQUEE_UPDATES_TABLE || "marquee_updates";
const ACTIVE_STATUSES = new Set(["true", "1", "yes", "active"]);
const MARQUEE_FEATURE_KEY = process.env.MARQUEE_FEATURE_KEY || "feature_marquee";
const MARQUEE_CACHE_TTL_MS = 60 * 1000;

function parseActive(value, fallback = true) {
  if (typeof value === "boolean") return value;
  if (value == null) return fallback;
  return ACTIVE_STATUSES.has(String(value).trim().toLowerCase());
}

export async function fetchMarqueeUpdates(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "marquee", "Marquee"))) return;
    const permissions = await getUserFeaturePermissions(userId, MARQUEE_FEATURE_KEY);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for marquee" });
    }

    const data = await getOrSetServerCache(
      `marquee:${trustId}`,
      async () => {
        const { data, error } = await supabase
          .from(MARQUEE_TABLE)
          .select("id, trust_id, message, is_active, priority, created_by, updated_by, created_at, updated_at")
          .eq("trust_id", trustId)
          .order("priority", { ascending: true })
          .order("created_at", { ascending: false });

        if (error) {
          throw new Error(error.message);
        }

        return data || [];
      },
      MARQUEE_CACHE_TTL_MS
    );

    return res.status(200).json({
      success: true,
      data,
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createMarqueeUpdate(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const message = String(req.body?.message || "").trim();
    const priority = Number(req.body?.priority);
    const isActive = parseActive(req.body?.isActive, true);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!message) {
      return res.status(400).json({ success: false, message: "message is required" });
    }
    const permissions = await getUserFeaturePermissions(userId, MARQUEE_FEATURE_KEY);
    if (!permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for marquee" });
    }
    if (!Number.isFinite(priority)) {
      return res.status(400).json({ success: false, message: "priority must be a valid number" });
    }

    const { data, error } = await supabase
      .from(MARQUEE_TABLE)
      .insert([{ trust_id: trustId, message, priority, is_active: isActive }])
      .select("id, trust_id, message, is_active, priority, created_by, updated_by, created_at, updated_at")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`marquee:${trustId}`);
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateMarqueeUpdate(req, res) {
  try {
    const id = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const message = String(req.body?.message || "").trim();
    const priority = Number(req.body?.priority);

    if (!id) return res.status(400).json({ success: false, message: "id is required" });
    if (!trustId) return res.status(400).json({ success: false, message: "trustId is required" });
    if (!message) return res.status(400).json({ success: false, message: "message is required" });
    const permissions = await getUserFeaturePermissions(userId, MARQUEE_FEATURE_KEY);
    if (!permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for marquee" });
    }
    if (!Number.isFinite(priority)) {
      return res.status(400).json({ success: false, message: "priority must be a valid number" });
    }

    const { data, error } = await supabase
      .from(MARQUEE_TABLE)
      .update({ message, priority, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("trust_id", trustId)
      .select("id, trust_id, message, is_active, priority, created_by, updated_by, created_at, updated_at")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`marquee:${trustId}`);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function toggleMarqueeUpdateStatus(req, res) {
  try {
    const id = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const isActive = parseActive(req.body?.isActive, false);

    if (!id) return res.status(400).json({ success: false, message: "id is required" });
    if (!trustId) return res.status(400).json({ success: false, message: "trustId is required" });
    const permissions = await getUserFeaturePermissions(userId, MARQUEE_FEATURE_KEY);
    if (!permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for marquee" });
    }

    const { data, error } = await supabase
      .from(MARQUEE_TABLE)
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("trust_id", trustId)
      .select("id, trust_id, message, is_active, priority, created_by, updated_by, created_at, updated_at")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`marquee:${trustId}`);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteMarqueeUpdate(req, res) {
  try {
    const id = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();

    if (!id) return res.status(400).json({ success: false, message: "id is required" });
    if (!trustId) return res.status(400).json({ success: false, message: "trustId is required" });
    const permissions = await getUserFeaturePermissions(userId, MARQUEE_FEATURE_KEY);
    if (!permissions.can_delete) {
      return res.status(403).json({ success: false, message: "You do not have delete access for marquee" });
    }

    const { error } = await supabase.from(MARQUEE_TABLE).delete().eq("id", id).eq("trust_id", trustId);
    if (error) throw new Error(error.message);
    invalidateServerCache(`marquee:${trustId}`);

    return res.status(200).json({ success: true, message: "Marquee update deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
