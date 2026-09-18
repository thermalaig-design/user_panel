import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";
import {
  prepareAchievementAttachments,
  serializeStoredAchievementAttachment
} from "../utils/achievementsAttachmentStorage.js";

const ACHIEVEMENTS_TABLE = process.env.ACHIEVEMENTS_TABLE || "achievements";
const ACHIEVEMENTS_BUCKET =
  process.env.ACHIEVEMENTS_STORAGE_BUCKET ||
  process.env.VITE_ACHIEVEMENTS_BUCKET ||
  "achievements";
const ACHIEVEMENTS_CACHE_TTL_MS = 60 * 1000;

function normalizeAchievementType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "vip") return "vip";
  if (normalized === "general" || normalized === "gen") return "general";
  return "general";
}

function toDbAchievementType(value) {
  return String(value || "").trim().toLowerCase() === "vip" ? "vip" : "gen";
}

function toDbAchievementStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "paused" || normalized === "inactive" ? "inactive" : "active";
}

function toUiAchievementStatus(value) {
  return String(value || "").trim().toLowerCase() === "inactive" ? "paused" : "active";
}

function normalizeAttachments(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item) return null;
      if (typeof item === "string") {
        const clean = item.trim();
        if (!clean) return null;
        if (clean.startsWith("{") && clean.endsWith("}")) {
          try {
            const parsed = JSON.parse(clean);
            return parsed && typeof parsed === "object" ? parsed : null;
          } catch {
            return { url: clean, value: clean };
          }
        }
        return { url: clean, value: clean };
      }
      if (typeof item === "object") {
        const nested = [item.value, item.url].find(
          (entry) => typeof entry === "string" && entry.trim().startsWith("{") && entry.trim().endsWith("}")
        );

        if (nested) {
          try {
            const parsed = JSON.parse(nested);
            if (parsed && typeof parsed === "object") return { ...item, ...parsed };
          } catch {
            // keep original object
          }
        }

        return item;
      }
      return null;
    })
    .filter(Boolean);
}

function extractAchievementStoragePath(url = "") {
  const cleanUrl = String(url || "").trim();
  if (!cleanUrl) return null;

  try {
    const parsed = new URL(cleanUrl);
    const marker = `/object/public/${ACHIEVEMENTS_BUCKET}/`;
    const index = parsed.pathname.indexOf(marker);
    if (index >= 0) {
      return decodeURIComponent(parsed.pathname.slice(index + marker.length)).trim() || null;
    }

    const pathPart = parsed.pathname.replace(/^\/+/, "");
    const bucketPrefix = `${ACHIEVEMENTS_BUCKET}/`;
    const bucketIndex = pathPart.indexOf(bucketPrefix);
    if (bucketIndex >= 0) {
      return decodeURIComponent(pathPart.slice(bucketIndex + bucketPrefix.length)).trim() || null;
    }
  } catch {
    // fallback below
  }

  const marker = `${ACHIEVEMENTS_BUCKET}/`;
  const index = cleanUrl.indexOf(marker);
  if (index >= 0) {
    return cleanUrl.slice(index + marker.length).split("?")[0].trim() || null;
  }

  return null;
}

function normalizeAchievement(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    type: normalizeAchievementType(row.type),
    name: row.name || "",
    description: row.description || "",
    attachments: normalizeAttachments(row.attachments),
    status: toUiAchievementStatus(row.status),
    created_by: row.created_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
    size: Number.isFinite(Number(row.size)) ? Number(row.size) : null
  };
}

async function ensurePermissions(userId, action = "view") {
  const permissions = await getUserFeaturePermissions(userId, "achievements");
  if (action === "add") return permissions.can_add;
  if (action === "edit") return permissions.can_edit;
  if (action === "delete") return permissions.can_delete;
  return permissions.can_view;
}

export async function fetchAchievements(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const search = String(req.query?.search || "").trim();
    const status = String(req.query?.status || "all").trim().toLowerCase();
    const type = String(req.query?.type || "all").trim().toLowerCase();
    const sortBy = String(req.query?.sortBy || "date_latest").trim().toLowerCase();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "achievements", "Achievements"))) return;

    const permissions = userId
      ? await getUserFeaturePermissions(userId, "achievements")
      : { can_view: true, can_add: true, can_edit: true, can_delete: true };

    if (userId) {
      if (!permissions.can_view) {
        return res.status(403).json({ success: false, message: "You do not have view access for achievements" });
      }
    }

    let query = supabase.from(ACHIEVEMENTS_TABLE).select("*").eq("trust_id", trustId);

    if (status === "active") query = query.eq("status", "active");
    if (status === "paused" || status === "inactive") query = query.eq("status", "inactive");
    if (type === "general" || type === "gen") query = query.eq("type", "gen");
    if (type === "vip") query = query.eq("type", "vip");

    if (search) {
      const escaped = search.replaceAll(",", " ");
      query = query.or(`name.ilike.%${escaped}%,description.ilike.%${escaped}%`);
    }

    if (sortBy === "name") {
      query = query.order("name", { ascending: true });
    } else if (sortBy === "date_oldest") {
      query = query.order("created_at", { ascending: true, nullsFirst: false });
    } else {
      query = query.order("created_at", { ascending: false, nullsFirst: false });
    }

    const data = await getOrSetServerCache(
      `achievements:list:${trustId}:${search}:${status}:${type}:${sortBy}`,
      async () => {
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return data || [];
      },
      ACHIEVEMENTS_CACHE_TTL_MS
    );

    return res.status(200).json({ success: true, data: data.map(normalizeAchievement), permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchAchievementById(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const achievementId = String(req.params?.id || "").trim();

    if (!trustId || !achievementId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canView = await ensurePermissions(userId, "view");
      if (!canView) {
        return res.status(403).json({ success: false, message: "You do not have view access for achievements" });
      }
    }

    const data = await getOrSetServerCache(
      `achievements:item:${trustId}:${achievementId}`,
      async () => {
        const { data, error } = await supabase
          .from(ACHIEVEMENTS_TABLE)
          .select("*")
          .eq("trust_id", trustId)
          .eq("id", achievementId)
          .maybeSingle();

        if (error) throw new Error(error.message);
        return data ? normalizeAchievement(data) : null;
      },
      ACHIEVEMENTS_CACHE_TTL_MS
    );
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createAchievement(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }

    if (userId) {
      const canAdd = await ensurePermissions(userId, "add");
      if (!canAdd) {
        return res.status(403).json({ success: false, message: "You do not have add access for achievements" });
      }
    }

    const { data: created, error: createError } = await supabase
      .from(ACHIEVEMENTS_TABLE)
      .insert([
        {
          trust_id: trustId,
          type: toDbAchievementType(req.body?.type),
          name,
          description: String(req.body?.description || "").trim() || null,
          attachments: [],
          status: toDbAchievementStatus(req.body?.status),
          created_by: null,
          size: null
        }
      ])
      .select("*")
      .single();

    if (createError) throw new Error(createError.message);

    const uploadedAttachments = await prepareAchievementAttachments({ attachments, trustId, achievementId: created.id });
    const serializedAttachments = uploadedAttachments.map(serializeStoredAchievementAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(ACHIEVEMENTS_TABLE)
      .update({
        attachments: serializedAttachments,
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null
      })
      .eq("id", created.id)
      .eq("trust_id", trustId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`achievements:list:${trustId}:`);
    invalidateServerCache(`achievements:item:${trustId}:`);
    return res.status(201).json({ success: true, data: normalizeAchievement(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateAchievement(req, res) {
  try {
    const achievementId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId || !achievementId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }

    if (userId) {
      const canEdit = await ensurePermissions(userId, "edit");
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for achievements" });
      }
    }

    const uploadedAttachments = await prepareAchievementAttachments({ attachments, trustId, achievementId });
    const serializedAttachments = uploadedAttachments.map(serializeStoredAchievementAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(ACHIEVEMENTS_TABLE)
      .update({
        type: toDbAchievementType(req.body?.type),
        name,
        description: String(req.body?.description || "").trim() || null,
        attachments: serializedAttachments,
        status: toDbAchievementStatus(req.body?.status),
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null,
        updated_at: new Date().toISOString()
      })
      .eq("trust_id", trustId)
      .eq("id", achievementId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`achievements:list:${trustId}:`);
    invalidateServerCache(`achievements:item:${trustId}:`);
    return res.status(200).json({ success: true, data: normalizeAchievement(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateAchievementStatus(req, res) {
  try {
    const achievementId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();

    if (!trustId || !achievementId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canEdit = await ensurePermissions(userId, "edit");
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for achievements" });
      }
    }

    const { data, error } = await supabase
      .from(ACHIEVEMENTS_TABLE)
      .update({ status: toDbAchievementStatus(req.body?.status), updated_at: new Date().toISOString() })
      .eq("trust_id", trustId)
      .eq("id", achievementId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`achievements:list:${trustId}:`);
    invalidateServerCache(`achievements:item:${trustId}:`);
    return res.status(200).json({ success: true, data: normalizeAchievement(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteAchievement(req, res) {
  try {
    const achievementId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.query?.trustId || "").trim();
    const userId = String(req.body?.userId || req.query?.userId || "").trim();

    if (!trustId || !achievementId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canDelete = await ensurePermissions(userId, "delete");
      if (!canDelete) {
        return res.status(403).json({ success: false, message: "You do not have delete access for achievements" });
      }
    }

    const { data: existingAchievement, error: fetchError } = await supabase
      .from(ACHIEVEMENTS_TABLE)
      .select("attachments")
      .eq("trust_id", trustId)
      .eq("id", achievementId)
      .maybeSingle();

    if (fetchError) throw new Error(fetchError.message);

    const attachmentPaths = normalizeAttachments(existingAchievement?.attachments)
      .map((item) => extractAchievementStoragePath(item?.url || item?.value || item?.publicUrl || ""))
      .filter(Boolean);

    if (attachmentPaths.length) {
      const { error: storageError } = await supabase.storage.from(ACHIEVEMENTS_BUCKET).remove(attachmentPaths);
      if (storageError) throw new Error(storageError.message);
    }

    const { error } = await supabase.from(ACHIEVEMENTS_TABLE).delete().eq("trust_id", trustId).eq("id", achievementId);
    if (error) throw new Error(error.message);
    invalidateServerCache(`achievements:list:${trustId}:`);
    invalidateServerCache(`achievements:item:${trustId}:`);
    return res.status(200).json({ success: true, message: "Achievement deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
