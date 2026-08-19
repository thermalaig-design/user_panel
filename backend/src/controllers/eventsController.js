import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";
import { prepareEventAttachments, serializeStoredEventAttachment, uploadEventAttachment } from "../utils/eventsAttachmentStorage.js";

const EVENTS_TABLE = process.env.EVENTS_TABLE || "events";
const EVENTS_CACHE_TTL_MS = 60 * 1000;

function cleanText(value) {
  return String(value || "").trim();
}

function getComparableDateValue(row = {}) {
  return (
    cleanText(row.starteventdate) ||
    cleanText(row.startEventDate) ||
    cleanText(row.start_date) ||
    cleanText(row.event_date) ||
    cleanText(row.date)
  );
}

function getComparableStartTime(row = {}) {
  return cleanText(row.starttime) || cleanText(row.startTime) || cleanText(row.time);
}

function sortEvents(rows = []) {
  return [...rows].sort((left, right) => {
    const dateCompare = getComparableDateValue(left).localeCompare(getComparableDateValue(right));
    if (dateCompare !== 0) return dateCompare;

    const timeCompare = getComparableStartTime(left).localeCompare(getComparableStartTime(right));
    if (timeCompare !== 0) return timeCompare;

    const endDateCompare = (cleanText(left.endeventdate) || cleanText(left.endEventDate)).localeCompare(
      cleanText(right.endeventdate) || cleanText(right.endEventDate)
    );
    if (endDateCompare !== 0) return endDateCompare;

    return cleanText(left.title).localeCompare(cleanText(right.title));
  });
}

function normalizeEventType(value) {
  return String(value || "").trim().toLowerCase() === "vip" ? "vip" : "general";
}

function toDbEventStatus(value) {
  return String(value || "").trim().toLowerCase() === "active" ? "active" : "inactive";
}

function toUiEventStatus(value) {
  return String(value || "").trim().toLowerCase() === "active" ? "active" : "paused";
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
            return JSON.parse(clean);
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
            // keep original object
          }
        }

        return item;
      }
      return null;
    })
    .filter(Boolean);
}

function getEventStoragePathFromUrl(url = "") {
  const cleanUrl = String(url || "").trim();
  if (!cleanUrl) return null;

  try {
    const parsed = new URL(cleanUrl);
    const marker = "/storage/v1/object/public/";
    const markerIndex = parsed.pathname.indexOf(marker);
    if (markerIndex === -1) return null;

    const remainder = parsed.pathname.slice(markerIndex + marker.length);
    const parts = remainder.split("/").filter(Boolean);
    if (parts.length < 2) return null;

    return parts.slice(1).join("/");
  } catch {
    return null;
  }
}

function normalizeEvent(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    type: normalizeEventType(row.type),
    title: row.title || "",
    description: row.description || "",
    attachments: normalizeAttachments(row.attachments),
    location: row.location || "",
    startEventDate: row.startEventDate || row.starteventdate || null,
    startTime: row.startTime || row.starttime || null,
    endTime: row.endTime || row.endtime || null,
    endEventDate: row.endEventDate || row.endeventdate || null,
    status: toUiEventStatus(row.status),
    created_by: row.created_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
    size: Number.isFinite(Number(row.size)) ? Number(row.size) : null
  };
}

async function ensurePermissions(userId, action = "view") {
  const permissions = await getUserFeaturePermissions(userId, "feature_events");
  if (action === "add") return permissions.can_add;
  if (action === "edit") return permissions.can_edit;
  if (action === "delete") return permissions.can_delete;
  return permissions.can_view;
}

export async function fetchEvents(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const search = String(req.query?.search || "").trim();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "events", "Events"))) return;

    const permissions = userId
      ? await getUserFeaturePermissions(userId, "feature_events")
      : { can_view: true, can_add: true, can_edit: true, can_delete: true };

    if (userId) {
      if (!permissions.can_view) {
        return res.status(403).json({ success: false, message: "You do not have view access for events" });
      }
    }

    const rows = await getOrSetServerCache(
      `events:list:${trustId}`,
      async () => {
        const { data, error } = await supabase
          .from(EVENTS_TABLE)
          .select("*")
          .eq("trust_id", trustId);
        if (error) throw new Error(error.message);
        return data || [];
      },
      EVENTS_CACHE_TTL_MS
    );

    const normalizedSearch = cleanText(search).toLowerCase();
    const filteredRows = rows.filter((row) => {
      if (!normalizedSearch) return true;
      const haystack = [
        row.title,
        row.description,
        row.location,
        row.type,
        row.starteventdate,
        row.startEventDate
      ]
        .map((item) => cleanText(item).toLowerCase())
        .join(" ");
      return haystack.includes(normalizedSearch);
    });

    return res.status(200).json({
      success: true,
      data: sortEvents(filteredRows).map(normalizeEvent),
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchEventById(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    const eventId = String(req.params?.id || "").trim();

    if (!trustId || !eventId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canView = await ensurePermissions(userId, "view");
      if (!canView) {
        return res.status(403).json({ success: false, message: "You do not have view access for events" });
      }
    }

    const data = await getOrSetServerCache(
      `events:item:${trustId}:${eventId}`,
      async () => {
        const { data, error } = await supabase
          .from(EVENTS_TABLE)
          .select("*")
          .eq("trust_id", trustId)
          .eq("id", eventId)
          .maybeSingle();

        if (error) throw new Error(error.message);
        return data ? normalizeEvent(data) : null;
      },
      EVENTS_CACHE_TTL_MS
    );

    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function uploadEventImage(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    const eventId = String(req.body?.eventId || "").trim();
    const attachment = req.body?.attachment || null;

    if (!attachment) {
      return res.status(400).json({ success: false, message: "attachment is required" });
    }

    const uploaded = await uploadEventAttachment({ attachment, trustId, eventId });
    return res.status(200).json({ success: true, data: uploaded });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createEvent(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || req.body?.created_by || "").trim();
    const title = String(req.body?.title || "").trim();
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }

    if (userId) {
      const canAdd = await ensurePermissions(userId, "add");
      if (!canAdd) {
        return res.status(403).json({ success: false, message: "You do not have add access for events" });
      }
    }

    const row = {
      trust_id: trustId,
      type: normalizeEventType(req.body?.type),
      title,
      description: String(req.body?.description || "").trim() || null,
      attachments: [],
      location: String(req.body?.location || "").trim() || null,
      startEventDate: String(req.body?.startEventDate || "").trim() || null,
      startTime: String(req.body?.startTime || "").trim() || null,
      endTime: String(req.body?.endTime || "").trim() || null,
      endEventDate: String(req.body?.endEventDate || "").trim() || null,
      status: toDbEventStatus(req.body?.status),
      created_by: null,
      size: Number.isFinite(Number(req.body?.size)) ? Number(req.body.size) : null
    };

    const { data: created, error: createError } = await supabase.from(EVENTS_TABLE).insert([row]).select("*").single();
    if (createError) throw new Error(createError.message);

    const uploadedAttachments = await prepareEventAttachments({
      attachments,
      trustId,
      eventId: created.id
    });
    const serializedAttachments = uploadedAttachments.map(serializeStoredEventAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const { data, error } = await supabase
      .from(EVENTS_TABLE)
      .update({
        attachments: serializedAttachments,
        size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null
      })
      .eq("id", created.id)
      .eq("trust_id", trustId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);

    invalidateServerCache(`events:list:${trustId}`);
    invalidateServerCache(`events:item:${trustId}:`);

    return res.status(201).json({ success: true, data: normalizeEvent(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateEvent(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const eventId = String(req.params?.id || "").trim();
    const attachments = normalizeAttachments(req.body?.attachments);

    if (!trustId || !eventId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canEdit = await ensurePermissions(userId, "edit");
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for events" });
      }
    }

    const uploadedAttachments = await prepareEventAttachments({
      attachments,
      trustId,
      eventId
    });
    const serializedAttachments = uploadedAttachments.map(serializeStoredEventAttachment);
    const totalSizeKb = uploadedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0);

    const payload = {
      type: normalizeEventType(req.body?.type),
      title: String(req.body?.title || "").trim(),
      description: String(req.body?.description || "").trim() || null,
      attachments: serializedAttachments,
      location: String(req.body?.location || "").trim() || null,
      startEventDate: String(req.body?.startEventDate || "").trim() || null,
      startTime: String(req.body?.startTime || "").trim() || null,
      endTime: String(req.body?.endTime || "").trim() || null,
      endEventDate: String(req.body?.endEventDate || "").trim() || null,
      status: toDbEventStatus(req.body?.status),
      size: uploadedAttachments.length ? Number(totalSizeKb.toFixed(2)) : null,
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase
      .from(EVENTS_TABLE)
      .update(payload)
      .eq("id", eventId)
      .eq("trust_id", trustId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`events:list:${trustId}`);
    invalidateServerCache(`events:item:${trustId}:`);
    return res.status(200).json({ success: true, data: normalizeEvent(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateEventStatus(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const eventId = String(req.params?.id || "").trim();
    const status = req.body?.status;

    if (!trustId || !eventId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canEdit = await ensurePermissions(userId, "edit");
      if (!canEdit) {
        return res.status(403).json({ success: false, message: "You do not have edit access for events" });
      }
    }

    const { data, error } = await supabase
      .from(EVENTS_TABLE)
      .update({ status: toDbEventStatus(status), updated_at: new Date().toISOString() })
      .eq("id", eventId)
      .eq("trust_id", trustId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateServerCache(`events:list:${trustId}`);
    invalidateServerCache(`events:item:${trustId}:`);
    return res.status(200).json({ success: true, data: normalizeEvent(data) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteEvent(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.query?.trustId || "").trim();
    const userId = String(req.body?.userId || req.query?.userId || "").trim();
    const eventId = String(req.params?.id || "").trim();

    if (!trustId || !eventId) {
      return res.status(400).json({ success: false, message: "trustId and id are required" });
    }

    if (userId) {
      const canDelete = await ensurePermissions(userId, "delete");
      if (!canDelete) {
        return res.status(403).json({ success: false, message: "You do not have delete access for events" });
      }
    }

    const { data: existingRows, error: fetchError } = await supabase
      .from(EVENTS_TABLE)
      .select("attachments")
      .eq("id", eventId)
      .eq("trust_id", trustId)
      .limit(1);

    if (fetchError) throw new Error(fetchError.message);

    const attachmentUrls = Array.isArray(existingRows?.[0]?.attachments) ? existingRows[0].attachments : [];
    const storagePaths = attachmentUrls
      .map(getEventStoragePathFromUrl)
      .filter(Boolean);

    if (storagePaths.length > 0) {
      const { error: removeError } = await supabase.storage.from(process.env.EVENTS_STORAGE_BUCKET || process.env.VITE_EVENTS_BUCKET || "events").remove(storagePaths);
      if (removeError) throw new Error(removeError.message);
    }

    const { error } = await supabase.from(EVENTS_TABLE).delete().eq("id", eventId).eq("trust_id", trustId);
    if (error) throw new Error(error.message);
    invalidateServerCache(`events:list:${trustId}`);
    invalidateServerCache(`events:item:${trustId}:`);
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
