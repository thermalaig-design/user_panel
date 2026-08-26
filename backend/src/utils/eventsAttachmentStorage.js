import crypto from "crypto";
import path from "path";
import { supabase } from "../config/supabaseClient.js";

const EVENTS_BUCKET =
  process.env.EVENTS_STORAGE_BUCKET ||
  process.env.VITE_EVENTS_BUCKET ||
  "events";

function parseDataUrl(dataUrl = "") {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid event attachment data URL.");
  }

  return {
    mimeType: match[1],
    buffer: Buffer.from(match[2], "base64")
  };
}

function extensionFromMimeType(mimeType = "", fallbackName = "") {
  const cleanMimeType = String(mimeType || "").toLowerCase();
  if (cleanMimeType === "image/jpeg") return "jpg";
  if (cleanMimeType === "image/png") return "png";
  if (cleanMimeType === "image/webp") return "webp";
  if (cleanMimeType === "image/gif") return "gif";
  if (cleanMimeType === "application/pdf") return "pdf";
  if (cleanMimeType === "application/msword") return "doc";
  if (cleanMimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";

  const fromName = path.extname(String(fallbackName || "")).replace(".", "").trim();
  return fromName || "bin";
}

function buildPublicUrl(bucket, storagePath) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  return String(data?.publicUrl || "").trim();
}

export async function uploadEventAttachment({ attachment = {}, trustId = "", eventId = "" }) {
  const value = String(attachment.value || attachment.url || "").trim();
  if (!value.startsWith("data:")) {
    throw new Error("Event attachment must be a data URL.");
  }

  const { mimeType, buffer } = parseDataUrl(value);
  const ext = extensionFromMimeType(mimeType, attachment.name);
  const safeTrustId = String(trustId || "").trim() || "default-trust";
  const safeEventId = String(eventId || "").trim() || crypto.randomUUID();
  const safeName = String(attachment.name || "attachment").replace(/[^\w.\-]+/g, "_");
  const storagePath = `${safeTrustId}/${safeEventId}/${Date.now()}_${safeName}_${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(EVENTS_BUCKET).upload(storagePath, buffer, {
    contentType: mimeType,
    upsert: false
  });

  if (error) {
    throw new Error(error.message || "Failed to upload event attachment.");
  }

  const publicUrl = buildPublicUrl(EVENTS_BUCKET, storagePath);
  if (!publicUrl) {
    throw new Error("Failed to generate event attachment public URL.");
  }

  return {
    name: String(attachment.name || "Attachment").trim() || "Attachment",
    url: publicUrl,
    storagePath,
    mimeType,
    isImage: mimeType.startsWith("image/"),
    sizeKb: Number((buffer.byteLength / 1024).toFixed(2))
  };
}

function normalizeExistingEventAttachment(item = {}, index = 0) {
  const url = String(item.url || item.value || item.publicUrl || "").trim();
  if (!url) return null;

  const sizeKb = Number(item.sizeKb ?? item.size_kb ?? item.size ?? 0);
  const mimeType = String(item.mimeType || item.mime_type || "").trim();
  return {
    name: String(item.name || `Attachment-${index + 1}`).trim(),
    url,
    mimeType,
    isImage: mimeType.startsWith("image/") || /\.(jpg|jpeg|png|gif|webp)$/i.test(url),
    sizeKb: Number.isFinite(sizeKb) && sizeKb > 0 ? Number(sizeKb.toFixed(2)) : null,
    storagePath: item.storagePath || null
  };
}

export async function prepareEventAttachments({ attachments = [], trustId = "", eventId = "" }) {
  const normalized = [];

  for (let index = 0; index < attachments.length; index += 1) {
    const item = attachments[index] || {};
    const value = String(item.value || item.url || "").trim();
    if (!value) continue;

    if (!value.startsWith("data:")) {
      const existing = normalizeExistingEventAttachment(item, index);
      if (existing) normalized.push(existing);
      continue;
    }

    const uploaded = await uploadEventAttachment({
      attachment: item,
      trustId,
      eventId
    });
    normalized.push(uploaded);
  }

  return normalized;
}

export function serializeStoredEventAttachment(item = {}) {
  const url = String(item.url || item.publicUrl || "").trim();
  if (!url) return "";

  return url;
}
