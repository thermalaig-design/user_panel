import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";

const NOTIFICATIONS_TABLE = process.env.NOTIFICATIONS_TABLE || "notification";
const NOTIFICATION_RECIPIENTS_TABLE = process.env.NOTIFICATION_RECIPIENTS_TABLE || "notification_recipients";
const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";
const ALLOWED_AUDIENCE_TYPES = new Set(["all", "role", "users"]);
const ALLOWED_CLICK_ACTIONS = new Set([
  "none",
  "noticeboard",
  "events",
  "gallery",
  "directory",
  "donations",
  "facilities",
  "achievements",
  "executive_body",
  "contact_us"
]);

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || "").trim());
}

function normalizeAudienceType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ALLOWED_AUDIENCE_TYPES.has(normalized) ? normalized : "all";
}

function normalizeClickAction(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ALLOWED_CLICK_ACTIONS.has(normalized) ? normalized : "none";
}

function normalizeText(value, fallback = "") {
  const clean = String(value || "").trim();
  return clean || fallback;
}

function normalizeAudiencePayload(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return { raw: value };
    }
  }
  return {};
}

function normalizeRecipientStatus(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ["unread", "read", "archived"].includes(normalized) ? normalized : "unread";
}

function normalizeNotification(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    title: row.title || "",
    message: row.message || "",
    audience_type: normalizeAudienceType(row.audience_type),
    audience_payload: normalizeAudiencePayload(row.audience_payload),
    click_action: normalizeClickAction(row.click_action),
    expires_at: row.expires_at || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

function normalizeRecipient(row = {}) {
  return {
    id: row.id || null,
    notification_id: row.notification_id || null,
    member_id: row.member_id || null,
    status: normalizeRecipientStatus(row.status),
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

async function getNotificationPermissions(userId) {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId) {
    return { can_view: true, can_add: true, can_edit: true, can_delete: true };
  }
  return getUserFeaturePermissions(cleanUserId, "feature_notifications");
}

async function resolveAllAudiencePayload(trustId) {
  const { data: roleRows, error } = await supabase
    .from(REG_MEMBERS_TABLE)
    .select("role")
    .eq("trust_id", trustId);

  if (error) throw new Error(error.message);

  const roles = [...new Set((roleRows || []).map((row) => String(row.role || "").trim()).filter(Boolean))];
  return {
    roles: roles.length > 0 ? roles : null
  };
}

async function resolveAudienceMemberIds(trustId, audienceType, audiencePayload) {
  const payload = normalizeAudiencePayload(audiencePayload);
  const audience = normalizeAudienceType(audienceType);

  if (audience === "users") {
    const ids = Array.isArray(payload.member_ids) ? payload.member_ids : Array.isArray(payload.memberIds) ? payload.memberIds : [];
    return [...new Set(ids.map((id) => String(id || "").trim()).filter(isUuid))];
  }

  if (audience === "role") {
    const selectedRoles = Array.isArray(payload.roles) ? payload.roles : [];
    const includeNullRoles = payload.include_null_roles === true;
    const uniqueRoles = [...new Set(selectedRoles.map((role) => String(role || "").trim()).filter(Boolean))];
    const memberIds = new Set();

    if (uniqueRoles.length > 0) {
      const { data, error } = await supabase
        .from(REG_MEMBERS_TABLE)
        .select("id")
        .eq("trust_id", trustId)
        .in("role", uniqueRoles);

      if (error) throw new Error(error.message);
      (data || []).forEach((row) => {
        const memberId = String(row.id || "").trim();
        if (isUuid(memberId)) memberIds.add(memberId);
      });
    }

    if (includeNullRoles) {
      const { data, error } = await supabase
        .from(REG_MEMBERS_TABLE)
        .select("id")
        .eq("trust_id", trustId)
        .is("role", null);

      if (error) throw new Error(error.message);
      (data || []).forEach((row) => {
        const memberId = String(row.id || "").trim();
        if (isUuid(memberId)) memberIds.add(memberId);
      });
    }

    return [...memberIds];
  }

  if (audience !== "all") {
    return [];
  }

  const { roles: uniqueRoles } = await resolveAllAudiencePayload(trustId);
  if (uniqueRoles.length === 0) return [];

  const { data, error } = await supabase
    .from(REG_MEMBERS_TABLE)
    .select("id")
    .eq("trust_id", trustId)
    .in("role", uniqueRoles);

  if (error) throw new Error(error.message);
  return [...new Set((data || []).map((row) => String(row.id || "").trim()).filter(isUuid))];
}

async function syncNotificationRecipients(notificationId, trustId, audienceType, audiencePayload) {
  const memberIds = await resolveAudienceMemberIds(trustId, audienceType, audiencePayload);
  if (memberIds.length === 0) return [];

  const rows = memberIds.map((memberId) => ({
    notification_id: notificationId,
    member_id: memberId,
    status: "unread"
  }));

  const { data, error } = await supabase
    .from(NOTIFICATION_RECIPIENTS_TABLE)
    .upsert(rows, { onConflict: "notification_id,member_id" })
    .select("id, notification_id, member_id, status, created_at, updated_at");

  if (error) throw new Error(error.message);
  return (data || []).map(normalizeRecipient);
}

async function replaceNotificationRecipients(notificationId, trustId, audienceType, audiencePayload) {
  const { error: deleteError } = await supabase
    .from(NOTIFICATION_RECIPIENTS_TABLE)
    .delete()
    .eq("notification_id", notificationId);

  if (deleteError) throw new Error(deleteError.message);

  return syncNotificationRecipients(notificationId, trustId, audienceType, audiencePayload);
}

export async function fetchNotifications(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "notifications", "Notifications"))) return;

    const permissions = await getNotificationPermissions(userId);
    if (userId && !permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for notifications" });
    }

    const { data, error } = await supabase
      .from(NOTIFICATIONS_TABLE)
      .select("id, trust_id, title, message, audience_type, audience_payload, click_action, expires_at, created_at, updated_at")
      .eq("trust_id", trustId)
      .order("created_at", { ascending: false, nullsFirst: false });

    if (error) throw new Error(error.message);

    return res.status(200).json({
      success: true,
      data: (data || []).map(normalizeNotification),
      permissions
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createNotification(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const title = normalizeText(req.body?.title);
    const message = normalizeText(req.body?.message);
    const audienceType = normalizeAudienceType(req.body?.audienceType || req.body?.audience_type);
    const audiencePayload = normalizeAudiencePayload(req.body?.audiencePayload || req.body?.audience_payload);
    const clickAction = normalizeClickAction(req.body?.clickAction || req.body?.click_action);
    const expiresAt = req.body?.expiresAt || req.body?.expires_at || null;

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }
    if (!message) {
      return res.status(400).json({ success: false, message: "message is required" });
    }
    if (!expiresAt || !String(expiresAt).trim()) {
      return res.status(400).json({ success: false, message: "expiresAt is required" });
    }

    const permissions = await getNotificationPermissions(userId);
    if (userId && !permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for notifications" });
    }

    const resolvedAudiencePayload =
      audienceType === "all"
        ? await resolveAllAudiencePayload(trustId)
        : audiencePayload;

    const row = {
      trust_id: trustId,
      title,
      message,
      audience_type: audienceType,
      audience_payload: resolvedAudiencePayload,
      click_action: clickAction,
      expires_at: expiresAt || null
    };

    const { data, error } = await supabase
      .from(NOTIFICATIONS_TABLE)
      .insert([row])
      .select("id, trust_id, title, message, audience_type, audience_payload, click_action, expires_at, created_at, updated_at")
      .single();

    if (error) throw new Error(error.message);

    const recipients = await syncNotificationRecipients(data.id, trustId, audienceType, resolvedAudiencePayload);

    return res.status(201).json({
      success: true,
      data: normalizeNotification(data),
      recipients
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateNotification(req, res) {
  try {
    const notificationId = String(req.params?.id || "").trim();
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const title = normalizeText(req.body?.title);
    const message = normalizeText(req.body?.message);
    const audienceType = normalizeAudienceType(req.body?.audienceType || req.body?.audience_type);
    const audiencePayload = normalizeAudiencePayload(req.body?.audiencePayload || req.body?.audience_payload);
    const clickAction = normalizeClickAction(req.body?.clickAction || req.body?.click_action);
    const expiresAt = req.body?.expiresAt || req.body?.expires_at || null;

    if (!notificationId) {
      return res.status(400).json({ success: false, message: "notification id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }
    if (!message) {
      return res.status(400).json({ success: false, message: "message is required" });
    }
    if (!expiresAt || !String(expiresAt).trim()) {
      return res.status(400).json({ success: false, message: "expiresAt is required" });
    }

    const permissions = await getNotificationPermissions(userId);
    if (userId && !permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for notifications" });
    }

    const resolvedAudiencePayload =
      audienceType === "all"
        ? await resolveAllAudiencePayload(trustId)
        : audiencePayload;

    const { data, error } = await supabase
      .from(NOTIFICATIONS_TABLE)
      .update({
        title,
        message,
        audience_type: audienceType,
        audience_payload: resolvedAudiencePayload,
        click_action: clickAction,
        expires_at: expiresAt || null,
        updated_at: new Date().toISOString()
      })
      .eq("id", notificationId)
      .eq("trust_id", trustId)
      .select("id, trust_id, title, message, audience_type, audience_payload, click_action, expires_at, created_at, updated_at")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) {
      return res.status(404).json({ success: false, message: "Notification not found for this trust" });
    }

    const recipients = await replaceNotificationRecipients(data.id, trustId, audienceType, resolvedAudiencePayload);

    return res.status(200).json({
      success: true,
      data: normalizeNotification(data),
      recipients
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteNotification(req, res) {
  try {
    const notificationId = String(req.params?.id || "").trim();
    const trustId = String(req.query?.trustId || req.query?.trust_id || "").trim();
    const userId = String(req.query?.userId || "").trim();

    if (!notificationId) {
      return res.status(400).json({ success: false, message: "notification id is required" });
    }
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const permissions = await getNotificationPermissions(userId);
    if (userId && !permissions.can_delete) {
      return res.status(403).json({ success: false, message: "You do not have delete access for notifications" });
    }

    const { error } = await supabase
      .from(NOTIFICATIONS_TABLE)
      .delete()
      .eq("id", notificationId)
      .eq("trust_id", trustId);

    if (error) throw new Error(error.message);
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
