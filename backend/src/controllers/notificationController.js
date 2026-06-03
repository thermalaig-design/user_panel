import { supabase } from "../config/supabaseClient.js";

const NOTIFICATIONS_TABLE = process.env.NOTIFICATIONS_TABLE || "notifications";
const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";
const ALLOWED_TYPES = new Set(["general", "vip"]);
const ALLOWED_AUDIENCES = new Set(["all", "Trustee", "Patron", "Doctor", "Employee"]);
const AUDIENCE_BY_KEY = new Map(
  [...ALLOWED_AUDIENCES].map((audience) => [audience.toLowerCase(), audience])
);

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function normalizeType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ALLOWED_TYPES.has(normalized) ? normalized : "general";
}

function normalizeAudience(value) {
  const normalized = String(value || "").trim();
  return AUDIENCE_BY_KEY.get(normalized.toLowerCase()) || "all";
}

async function resolveSenderId(userId) {
  const cleanUserId = String(userId || "").trim();
  if (!isUuid(cleanUserId)) return null;

  const { data, error } = await supabase
    .from(REG_MEMBERS_TABLE)
    .select("id")
    .eq("id", cleanUserId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data?.id || null;
}

function normalizeNotification(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    title: row.title || "",
    message: row.message || "",
    type: normalizeType(row.type),
    target_audience: normalizeAudience(row.target_audience),
    is_read: row.is_read === true,
    sent_by: row.sent_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

export async function fetchNotifications(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const { data, error } = await supabase
      .from(NOTIFICATIONS_TABLE)
      .select("id, trust_id, title, message, type, target_audience, is_read, sent_by, created_at, updated_at")
      .eq("trust_id", trustId)
      .order("created_at", { ascending: false, nullsFirst: false });

    if (error) throw new Error(error.message);

    return res.status(200).json({
      success: true,
      data: (data || []).map(normalizeNotification)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createNotification(req, res) {
  try {
    const trustId = String(req.body?.trustId || req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || req.body?.sent_by || "").trim();
    const title = String(req.body?.title || "").trim();
    const message = String(req.body?.message || "").trim();
    const type = normalizeType(req.body?.type);
    const targetAudience = normalizeAudience(req.body?.targetAudience || req.body?.target_audience);
    const isRead = req.body?.isRead === true || req.body?.is_read === true;

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!title) {
      return res.status(400).json({ success: false, message: "title is required" });
    }
    if (!message) {
      return res.status(400).json({ success: false, message: "message is required" });
    }

    const senderId = await resolveSenderId(userId);

    const row = {
      trust_id: trustId,
      title,
      message,
      type,
      target_audience: targetAudience,
      is_read: isRead,
      sent_by: senderId
    };

    const { data, error } = await supabase
      .from(NOTIFICATIONS_TABLE)
      .insert([row])
      .select("id, trust_id, title, message, type, target_audience, is_read, sent_by, created_at, updated_at")
      .single();

    if (error) throw new Error(error.message);

    return res.status(201).json({
      success: true,
      data: normalizeNotification(data)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
