import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";
import { prepareNoticeboardAttachments, serializeStoredAttachment } from "../utils/noticeboardAttachmentStorage.js";

const NOTICEBOARD_TABLE = process.env.NOTICEBOARD_TABLE || "noticeboard";
const NOTICEBOARD_BUCKET = process.env.NOTICEBOARD_STORAGE_BUCKET || "noticeboard";
const NOTICEBOARD_CACHE_TTL_MS = 60 * 1000;

function normalizeNoticeType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "vip") return "vip";
  if (normalized === "general" || normalized === "gen") return "general";
  return normalized || "general";
}

function toDbNoticeType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "vip") return "vip";
  return "gen";
}

function toDbNoticeStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "paused" || normalized === "inactive") return "inactive";
  return "active";
}

function toUiNoticeStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "inactive") return "paused";
  return normalized || "active";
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
            if (parsed && typeof parsed === "object") {
              return { ...item, ...parsed };
            }
          } catch {
            // fall through to the original object
          }
        }

        return item;
      }
      return null;
    })
    .filter(Boolean);
}

function extractStoragePathFromUrl(url = "") {
  const cleanUrl = String(url || "").trim();
  if (!cleanUrl) return null;

  try {
    const parsed = new URL(cleanUrl);
    const marker = `/object/public/${NOTICEBOARD_BUCKET}/`;
    const index = parsed.pathname.indexOf(marker);
    if (index >= 0) {
      return decodeURIComponent(parsed.pathname.slice(index + marker.length)).trim() || null;
    }

    const pathPart = parsed.pathname.replace(/^\/+/, "");
    const bucketPrefix = `${NOTICEBOARD_BUCKET}/`;
    const bucketIndex = pathPart.indexOf(bucketPrefix);
    if (bucketIndex >= 0) {
      return decodeURIComponent(pathPart.slice(bucketIndex + bucketPrefix.length)).trim() || null;
    }
  } catch {
    // fallback below
  }

  const marker = `${NOTICEBOARD_BUCKET}/`;
  const index = cleanUrl.indexOf(marker);
  if (index >= 0) {
    return cleanUrl.slice(index + marker.length).split("?")[0].trim() || null;
  }

  return null;
}

function getAttachmentStoragePath(item = {}) {
  if (!item || typeof item !== "object") return null;
  const direct = String(item.storagePath || item.storage_path || "").trim();
  if (direct) return direct;
  return extractStoragePathFromUrl(item.url || item.value || item.publicUrl || "");
}

function normalizeNotice(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    type: normalizeNoticeType(row.type),
    name: row.name || "",
    description: row.description || "",
    attachments: normalizeAttachments(row.attachments),
    start_date: row.start_date || null,
    end_date: row.end_date || null,
    status: toUiNoticeStatus(row.status),
    created_at: row.created_at || row.start_date || null,
    size: Number.isFinite(Number(row.size)) ? Number(row.size) : null
  };
}

async function ensureViewPermission(userId) {
  const permissions = await getUserFeaturePermissions(userId, "feature_noticeboard");
  return permissions.can_view;
}

async function ensureAddPermission(userId) {
  const permissions = await getUserFeaturePermissions(userId, "feature_noticeboard");
  return permissions.can_add;
}

async function ensureEditPermission(userId) {
  const permissions = await getUserFeaturePermissions(userId, "feature_noticeboard");
  return permissions.can_edit;
}

async function ensureDeletePermission(userId) {
  const permissions = await getUserFeaturePermissions(userId, "feature_noticeboard");
  return permissions.can_delete;
}

export async function fetchNotices(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const search = String(req.query?.search || "").trim();
    const sortBy = String(req.query?.sortBy || "newest").trim().toLowerCase();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "noticeboard", "Noticeboard"))) return;

    const permissions = userId
      ? await getUserFeaturePermissions(userId, "feature_noticeboard")
      : { can_view: true, can_add: true, can_edit: true, can_delete: true };

    if (userId) {
      if (!permissions.can_view) {
        return res.status(403).json({ success: false, message: "You do not have view access for noticeboard" });
      }
    }

    let query = supabase.from(NOTICEBOARD_TABLE).select("*").eq("trust_id", trustId);

    const requestedType = String(req.query?.type || "").trim().toLowerCase();
    const requestedStatus = String(req.query?.status || "").trim().toLowerCase();

    if (requestedType) {
      query = query.eq("type", requestedType === "general" ? "gen" : requestedType);
    }

    if (requestedStatus) {
      query = query.eq("status", requestedStatus);
    }

    if (search) {
      const escaped = search.replaceAll(",", " ");
      query = query.or(`name.ilike.%${escaped}%,description.ilike.%${escaped}%`);
    }

    if (sortBy === "name_asc") {
      query = query.order("name", { ascending: true });
    } else if (sortBy === "name_desc") {
      query = query.order("name", { ascending: false });
    } else if (sortBy === "oldest") {
      query = query.order("start_date", { ascending: true, nullsFirst: false });
    } else {
      query = query.order("start_date", { ascending: false, nullsFirst: false });
    }

    const { data: summaryRows, error: summaryError } = await supabase
      .from(NOTICEBOARD_TABLE)
      .select("size")
      .eq("trust_id", trustId);
    if (summaryError) throw new Error(summaryError.message);

    const totalSizeKb = (summaryRows || []).reduce((sum, row) => sum + (Number(row.size) || 0), 0);

    const data = await getOrSetServerCache(
      `noticeboard:list:${trustId}:${search}:${sortBy}:${requestedType}:${requestedStatus}`,
      async () => {
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return data || [];
      },
      NOTICEBOARD_CACHE_TTL_MS
    );

    return res.status(200).json({
      success: true,
      data: data.map(normalizeNotice),
      totalSizeKb: Number(totalSizeKb.toFixed(2)),
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchNoticeById(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const noticeId = String(req.params?.id || "").trim();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!noticeId) {
      return res.status(400).json({ success: false, message: "notice id is required" });
    }

    if (userId) {
      const canView = await ensureViewPermission(userId);
      if (!canView) {
        return res.status(403).json({ success: false, message: "You do not have view access for noticeboard" });
      }
    }

    const data = await getOrSetServerCache(
      `noticeboard:item:${trustId}:${noticeId}`,
      async () => {
        const { data, error } = await supabase
          .from(NOTICEBOARD_TABLE)
          .select("*")
          .eq("trust_id", trustId)
          .eq("id", noticeId)
          .maybeSingle();

        if (error) throw new Error(error.message);
        return data ? normalizeNotice(data) : null;
      },
      NOTICEBOARD_CACHE_TTL_MS
    );

    return res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createNotice(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const description = String(req.body?.description || "").trim();
    const type = toDbNoticeType(req.body?.type);
    const status = toDbNoticeStatus(req.body?.status);
    const startDate = String(req.body?.startDate || req.body?.start_date || "").trim() || null;
    const endDate = String(req.body?.endDate || req.body?.end_date || "").trim() || null;
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }

    if (userId) {
      const canAdd = await ensureAddPermission(userId);
      if (!canAdd) {
        return res.status(403).json({ success: false, message: "You do not have add access for noticeboard" });
      }
    }

    const { data: created, error: createError } = await supabase
      .from(NOTICEBOARD_TABLE)
      .insert([
        {
          trust_id: trustId,
          type,
          name,
          description: description || null,
          attachments: [],
          start_date: startDate,
          end_date: endDate,
          status,
          size: null
        }
      ])
      .select("*")
      .single();

    if (createError) throw new Error(createError.message);

    const uploadedAttachments = await prepareNoticeboardAttachments({
      attachments,
      trustId,
      noticeId: created.id
    });
    const serializedAttachments = uploadedAttachments.map(serializeStoredAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(NOTICEBOARD_TABLE)
      .update({
        attachments: serializedAttachments,
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null
      })
      .eq("id", created.id)
      .eq("trust_id", trustId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`noticeboard:list:${trustId}:`);
    invalidateServerCache(`noticeboard:item:${trustId}:`);

    return res.status(201).json({
      success: true,
      data: normalizeNotice(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateNotice(req, res) {
  try {
    const noticeId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const description = String(req.body?.description || "").trim();
    const type = toDbNoticeType(req.body?.type);
    const status = toDbNoticeStatus(req.body?.status);
    const startDate = String(req.body?.startDate || req.body?.start_date || "").trim() || null;
    const endDate = String(req.body?.endDate || req.body?.end_date || "").trim() || null;
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!noticeId) {
      return res.status(400).json({ success: false, message: "notice id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }

    if (userId) {
      const canEdit = await ensureEditPermission(userId);
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for noticeboard" });
      }
    }

    const uploadedAttachments = await prepareNoticeboardAttachments({
      attachments,
      trustId,
      noticeId
    });
    const serializedAttachments = uploadedAttachments.map(serializeStoredAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(NOTICEBOARD_TABLE)
      .update({
        type,
        name,
        description: description || null,
        attachments: serializedAttachments,
        start_date: startDate,
        end_date: endDate,
        status,
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null
      })
      .eq("trust_id", trustId)
      .eq("id", noticeId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`noticeboard:list:${trustId}:`);
    invalidateServerCache(`noticeboard:item:${trustId}:`);

    return res.status(200).json({
      success: true,
      data: normalizeNotice(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateNoticeStatus(req, res) {
  try {
    const noticeId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const status = toDbNoticeStatus(req.body?.status);

    if (!noticeId) {
      return res.status(400).json({ success: false, message: "notice id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    if (userId) {
      const canEdit = await ensureEditPermission(userId);
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for noticeboard" });
      }
    }

    const { data, error } = await supabase
      .from(NOTICEBOARD_TABLE)
      .update({ status })
      .eq("trust_id", trustId)
      .eq("id", noticeId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`noticeboard:list:${trustId}:`);
    invalidateServerCache(`noticeboard:item:${trustId}:`);

    return res.status(200).json({
      success: true,
      data: normalizeNotice(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteNotice(req, res) {
  try {
    const noticeId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();

    if (!noticeId) {
      return res.status(400).json({ success: false, message: "notice id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    if (userId) {
      const canDelete = await ensureDeletePermission(userId);
      if (!canDelete) {
        return res.status(403).json({ success: false, message: "You do not have delete access for noticeboard" });
      }
    }

    const { data: existingNotice, error: fetchError } = await supabase
      .from(NOTICEBOARD_TABLE)
      .select("attachments")
      .eq("trust_id", trustId)
      .eq("id", noticeId)
      .maybeSingle();

    if (fetchError) throw new Error(fetchError.message);

    const attachmentPaths = normalizeAttachments(existingNotice?.attachments)
      .map((item) => getAttachmentStoragePath(item))
      .filter(Boolean);

    if (attachmentPaths.length) {
      const { error: storageError } = await supabase.storage.from(NOTICEBOARD_BUCKET).remove(attachmentPaths);
      if (storageError) throw new Error(storageError.message);
    }

    const { error } = await supabase.from(NOTICEBOARD_TABLE).delete().eq("trust_id", trustId).eq("id", noticeId);
    if (error) throw new Error(error.message);
    invalidateServerCache(`noticeboard:list:${trustId}:`);
    invalidateServerCache(`noticeboard:item:${trustId}:`);

    return res.status(200).json({ success: true, message: "Notice deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
