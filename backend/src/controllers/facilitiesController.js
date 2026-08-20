import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";
import { prepareFacilityAttachments, serializeStoredFacilityAttachment } from "../utils/facilitiesAttachmentStorage.js";

const FACILITIES_TABLE = process.env.FACILITIES_TABLE || "facilities";

function normalizeFacilityType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (normalized === "vip") return "vip";
  if (normalized === "general" || normalized === "gen") return "general";
  return "general";
}

function toDbFacilityType(value) {
  return String(value || "").trim().toLowerCase() === "general" ? "gen" : "vip";
}

function toDbFacilityStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized === "paused" || normalized === "inactive" ? "inactive" : "active";
}

function toUiFacilityStatus(value) {
  return String(value || "").trim().toLowerCase() === "inactive" ? "paused" : "active";
}

function extractFacilityStoragePath(url = "") {
  const cleanUrl = String(url || "").trim();
  if (!cleanUrl) return null;

  const bucket = process.env.FACILITIES_STORAGE_BUCKET || "facilities";

  try {
    const parsed = new URL(cleanUrl);
    const marker = `/object/public/${bucket}/`;
    const index = parsed.pathname.indexOf(marker);
    if (index >= 0) {
      return decodeURIComponent(parsed.pathname.slice(index + marker.length)).trim() || null;
    }

    const pathPart = parsed.pathname.replace(/^\/+/, "");
    const bucketPrefix = `${bucket}/`;
    const bucketIndex = pathPart.indexOf(bucketPrefix);
    if (bucketIndex >= 0) {
      return decodeURIComponent(pathPart.slice(bucketIndex + bucketPrefix.length)).trim() || null;
    }
  } catch {
    // fallback below
  }

  const marker = `${bucket}/`;
  const index = cleanUrl.indexOf(marker);
  if (index >= 0) {
    return cleanUrl.slice(index + marker.length).split("?")[0].trim() || null;
  }

  return null;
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

function normalizeFacility(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    type: normalizeFacilityType(row.type),
    name: row.name || "",
    description: row.description || "",
    attachments: normalizeAttachments(row.attachments),
    status: toUiFacilityStatus(row.status),
    created_by: row.created_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
    size: Number.isFinite(Number(row.size)) ? Number(row.size) : null
  };
}

function buildFacilitySummary(rows = []) {
  return rows.reduce(
    (acc, row) => {
      acc.all += 1;
      const normalizedType = normalizeFacilityType(row.type);
      if (normalizedType === "vip") acc.vip += 1;
      else acc.general += 1;

      const normalizedStatus = String(row.status || "").trim().toLowerCase();
      if (normalizedStatus === "inactive") acc.paused += 1;
      else acc.active += 1;
      return acc;
    },
    { all: 0, active: 0, paused: 0, general: 0, vip: 0 }
  );
}

async function ensurePermissions(userId, action = "view") {
  const permissions = await getUserFeaturePermissions(userId, "facilities");
  if (action === "add") return permissions.can_add;
  if (action === "edit") return permissions.can_edit;
  if (action === "delete") return permissions.can_delete;
  return permissions.can_view;
}

export async function fetchFacilities(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const search = String(req.query?.search || "").trim();
    const status = String(req.query?.status || "all").trim().toLowerCase();
    const type = String(req.query?.type || "all").trim().toLowerCase();
    const sortBy = String(req.query?.sortBy || "newest").trim().toLowerCase();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "facilities", "Facilities"))) return;

    const permissions = userId
      ? await getUserFeaturePermissions(userId, "facilities")
      : { can_view: true, can_add: true, can_edit: true, can_delete: true };

    if (userId) {
      if (!permissions.can_view) {
        return res.status(403).json({ success: false, message: "You do not have view access for facilities" });
      }
    }

    const { data: summaryRows, error: summaryError } = await supabase.from(FACILITIES_TABLE).select("type, status, size").eq("trust_id", trustId);
    if (summaryError) throw new Error(summaryError.message);

    let query = supabase.from(FACILITIES_TABLE).select("*").eq("trust_id", trustId);

    if (status === "active") query = query.eq("status", "active");
    if (status === "paused" || status === "inactive") query = query.eq("status", "inactive");
    if (type === "general" || type === "gen") query = query.eq("type", "gen");
    if (type === "vip") query = query.eq("type", "vip");

    if (search) {
      const escaped = search.replaceAll(",", " ");
      query = query.or(`name.ilike.%${escaped}%,description.ilike.%${escaped}%`);
    }

    if (sortBy === "name_asc") {
      query = query.order("name", { ascending: true });
    } else if (sortBy === "oldest") {
      query = query.order("created_at", { ascending: true, nullsFirst: false });
    } else {
      query = query.order("created_at", { ascending: false, nullsFirst: false });
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const totalSizeKb = (summaryRows || []).reduce((sum, row) => sum + (Number(row.size) || 0), 0);

    return res.status(200).json({
      success: true,
      data: (data || []).map(normalizeFacility),
      summary: buildFacilitySummary(summaryRows || []),
      totalSizeKb: Number(totalSizeKb.toFixed(2)),
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchFacilityById(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const facilityId = String(req.params?.id || "").trim();

    if (!trustId || !facilityId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canView = await ensurePermissions(userId, "view");
      if (!canView) {
        return res.status(403).json({ success: false, message: "You do not have view access for facilities" });
      }
    }

    const { data, error } = await supabase
      .from(FACILITIES_TABLE)
      .select("*")
      .eq("trust_id", trustId)
      .eq("id", facilityId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: data ? normalizeFacility(data) : null });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createFacility(req, res) {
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
        return res.status(403).json({ success: false, message: "You do not have add access for facilities" });
      }
    }

    const { data: created, error: createError } = await supabase
      .from(FACILITIES_TABLE)
      .insert([
        {
          trust_id: trustId,
          type: toDbFacilityType(req.body?.type),
          name,
          description: String(req.body?.description || "").trim() || null,
          attachments: [],
          status: toDbFacilityStatus(req.body?.status),
          created_by: null,
          size: null
        }
      ])
      .select("*")
      .single();

    if (createError) throw new Error(createError.message);

    const uploadedAttachments = await prepareFacilityAttachments({ attachments, trustId, facilityId: created.id });
    const serializedAttachments = uploadedAttachments.map(serializeStoredFacilityAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(FACILITIES_TABLE)
      .update({
        attachments: serializedAttachments,
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null
      })
      .eq("id", created.id)
      .eq("trust_id", trustId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return res.status(201).json({ success: true, data: normalizeFacility(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateFacility(req, res) {
  try {
    const facilityId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId || !facilityId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }
    if (!name) {
      return res.status(400).json({ success: false, message: "name is required" });
    }

    if (userId) {
      const canEdit = await ensurePermissions(userId, "edit");
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for facilities" });
      }
    }

    const uploadedAttachments = await prepareFacilityAttachments({ attachments, trustId, facilityId });
    const serializedAttachments = uploadedAttachments.map(serializeStoredFacilityAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(FACILITIES_TABLE)
      .update({
        type: toDbFacilityType(req.body?.type),
        name,
        description: String(req.body?.description || "").trim() || null,
        attachments: serializedAttachments,
        status: toDbFacilityStatus(req.body?.status),
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null,
        updated_at: new Date().toISOString()
      })
      .eq("trust_id", trustId)
      .eq("id", facilityId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: normalizeFacility(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateFacilityStatus(req, res) {
  try {
    const facilityId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();

    if (!trustId || !facilityId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canEdit = await ensurePermissions(userId, "edit");
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for facilities" });
      }
    }

    const { data, error } = await supabase
      .from(FACILITIES_TABLE)
      .update({ status: toDbFacilityStatus(req.body?.status), updated_at: new Date().toISOString() })
      .eq("trust_id", trustId)
      .eq("id", facilityId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, data: normalizeFacility(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteFacility(req, res) {
  try {
    const facilityId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.query?.trustId || "").trim();
    const userId = String(req.body?.userId || req.query?.userId || "").trim();

    if (!trustId || !facilityId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canDelete = await ensurePermissions(userId, "delete");
      if (!canDelete) {
        return res.status(403).json({ success: false, message: "You do not have delete access for facilities" });
      }
    }

    const { data: facility, error: fetchError } = await supabase
      .from(FACILITIES_TABLE)
      .select("attachments")
      .eq("trust_id", trustId)
      .eq("id", facilityId)
      .maybeSingle();

    if (fetchError) throw new Error(fetchError.message);

    const storagePaths = Array.isArray(facility?.attachments)
      ? facility.attachments.map((item) => extractFacilityStoragePath(item)).filter(Boolean)
      : [];

    if (storagePaths.length) {
      const { error: removeError } = await supabase.storage
        .from(process.env.FACILITIES_STORAGE_BUCKET || "facilities")
        .remove(storagePaths);

      if (removeError) throw new Error(removeError.message);
    }

    const { error } = await supabase.from(FACILITIES_TABLE).delete().eq("trust_id", trustId).eq("id", facilityId);
    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true, message: "Facility deleted" });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
