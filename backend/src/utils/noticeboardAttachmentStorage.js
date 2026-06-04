import crypto from "crypto";
import path from "path";
import { supabase } from "../config/supabaseClient.js";

const NOTICEBOARD_BUCKET = process.env.NOTICEBOARD_STORAGE_BUCKET || "noticeboard";

function parseDataUrl(dataUrl = "") {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid attachment data URL.");
  }

  const mimeType = match[1];
  const base64 = match[2];
  return {
    mimeType,
    buffer: Buffer.from(base64, "base64")
  };
}

function extensionFromMimeType(mimeType = "", fallbackName = "") {
  const cleanMimeType = String(mimeType || "").toLowerCase();
  if (cleanMimeType === "image/jpeg") return "jpg";
  if (cleanMimeType === "image/png") return "png";
  if (cleanMimeType === "application/pdf") return "pdf";

  const fromName = path.extname(String(fallbackName || "")).replace(".", "").trim();
  return fromName || "bin";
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
    sizeKb: Number.isFinite(sizeKb) && sizeKb > 0 ? Number(sizeKb.toFixed(2)) : null
  };
}

export async function prepareNoticeboardAttachments({ attachments = [], trustId = "", noticeId = "" }) {
  const cleanTrustId = String(trustId || "").trim() || "default-trust";
  const cleanNoticeId = String(noticeId || "").trim() || crypto.randomUUID();
  const normalized = [];

  for (let index = 0; index < attachments.length; index += 1) {
    const item = attachments[index] || {};
    const urlCandidate = String(item.url || item.value || "").trim();
    const name = String(item.name || `Attachment-${index + 1}`).trim() || `Attachment-${index + 1}`;

    if (!urlCandidate) continue;

    if (!urlCandidate.startsWith("data:")) {
      const existing = normalizeExistingAttachment(item, index);
      if (existing) normalized.push(existing);
      continue;
    }

    const { mimeType, buffer } = parseDataUrl(urlCandidate);
    const ext = extensionFromMimeType(mimeType, name);
    const safeName = name.replace(/[^\w.\-]+/g, "_");
    const storagePath = `${cleanTrustId}/${cleanNoticeId}/${Date.now()}_${crypto.randomUUID()}.${ext}`;

    const { error } = await supabase.storage.from(NOTICEBOARD_BUCKET).upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: false
    });

    if (error) {
      throw new Error(error.message || "Failed to upload notice attachment.");
    }

    const publicUrl = buildPublicUrl(NOTICEBOARD_BUCKET, storagePath);
    if (!publicUrl) {
      throw new Error("Failed to generate attachment public URL.");
    }

    normalized.push({
      name: safeName,
      url: publicUrl,
      storagePath,
      mimeType,
      isImage: mimeType.startsWith("image/"),
      sizeKb: Number((buffer.byteLength / 1024).toFixed(2))
    });
  }

  return normalized;
}

export function serializeStoredAttachment(item = {}) {
  return JSON.stringify({
    name: item.name || "Attachment",
    url: item.url || "",
    mimeType: item.mimeType || "",
    isImage: Boolean(item.isImage),
    sizeKb: Number.isFinite(Number(item.sizeKb)) ? Number(item.sizeKb) : null,
    storagePath: item.storagePath || null
  });
}
