import crypto from "crypto";
import path from "path";
import { supabase } from "../config/supabaseClient.js";

const ACHIEVEMENTS_BUCKET =
  process.env.ACHIEVEMENTS_STORAGE_BUCKET ||
  process.env.VITE_ACHIEVEMENTS_BUCKET ||
  "achievements";

function parseDataUrl(dataUrl = "") {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid achievement attachment data URL.");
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

  const fromName = path.extname(String(fallbackName || "")).replace(".", "").trim();
  return fromName || "jpg";
}

function buildPublicUrl(bucket, storagePath) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  return String(data?.publicUrl || "").trim();
}

function normalizeExistingAttachment(item = {}, index = 0) {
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

async function uploadAchievementAttachment({ attachment = {}, trustId = "", achievementId = "" }) {
  const value = String(attachment.value || attachment.url || "").trim();
  if (!value.startsWith("data:")) {
    throw new Error("Achievement attachment must be a data URL.");
  }

  const { mimeType, buffer } = parseDataUrl(value);
  if (!String(mimeType || "").startsWith("image/")) {
    throw new Error("Only image attachments are allowed for achievements.");
  }

  const ext = extensionFromMimeType(mimeType, attachment.name);
  const cleanTrustId = String(trustId || "").trim() || "default-trust";
  const cleanAchievementId = String(achievementId || "").trim() || crypto.randomUUID();
  const safeName = String(attachment.name || "achievement").replace(/[^\w.\-]+/g, "_");
  const storagePath = `${cleanTrustId}/${cleanAchievementId}/${Date.now()}_${safeName}_${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(ACHIEVEMENTS_BUCKET).upload(storagePath, buffer, {
    contentType: mimeType,
    upsert: false
  });

  if (error) {
    throw new Error(error.message || "Failed to upload achievement attachment.");
  }

  const publicUrl = buildPublicUrl(ACHIEVEMENTS_BUCKET, storagePath);
  if (!publicUrl) {
    throw new Error("Failed to generate achievement attachment public URL.");
  }

  return {
    name: String(attachment.name || "Attachment").trim() || "Attachment",
    url: publicUrl,
    storagePath,
    mimeType,
    isImage: true,
    sizeKb: Number((buffer.byteLength / 1024).toFixed(2))
  };
}

export async function prepareAchievementAttachments({ attachments = [], trustId = "", achievementId = "" }) {
  const normalized = [];

  for (let index = 0; index < attachments.length; index += 1) {
    const item = attachments[index] || {};
    const value = String(item.value || item.url || "").trim();
    if (!value) continue;

    if (!value.startsWith("data:")) {
      const existing = normalizeExistingAttachment(item, index);
      if (existing) normalized.push(existing);
      continue;
    }

    normalized.push(await uploadAchievementAttachment({ attachment: item, trustId, achievementId }));
  }

  return normalized;
}

export function serializeStoredAchievementAttachment(item = {}) {
  return JSON.stringify({
    name: item.name || "Attachment",
    url: item.url || "",
    mimeType: item.mimeType || "",
    isImage: Boolean(item.isImage),
    sizeKb: Number.isFinite(Number(item.sizeKb)) ? Number(item.sizeKb) : null,
    storagePath: item.storagePath || null
  });
}
