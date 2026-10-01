import crypto from "crypto";
import path from "path";
import { supabase } from "../config/supabaseClient.js";

const TRUST_ICONS_BUCKET = process.env.TRUST_ICONS_STORAGE_BUCKET || "trust-icons";

function parseDataUrl(dataUrl = "") {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid trust logo data URL.");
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

export async function uploadTrustIconToBucket({ value = "", trustId = "", name = "" }) {
  const cleanValue = String(value || "").trim();
  if (!cleanValue.startsWith("data:")) {
    throw new Error("Trust logo must be a data URL.");
  }

  const { mimeType, buffer } = parseDataUrl(cleanValue);
  if (!String(mimeType || "").startsWith("image/")) {
    throw new Error("Only image files are allowed for trust logos.");
  }

  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) {
    throw new Error("trustId is required for trust logo upload.");
  }

  const ext = extensionFromMimeType(mimeType, name);
  const safeName = String(name || "trust-logo")
    .replace(/\.[^.]+$/, "")
    .replace(/[^\w.\-]+/g, "_")
    .slice(0, 48) || "trust-logo";
  const storagePath = `${cleanTrustId}/${Date.now()}_${safeName}_${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(TRUST_ICONS_BUCKET).upload(storagePath, buffer, {
    contentType: mimeType,
    upsert: false
  });

  if (error) {
    throw new Error(error.message || "Failed to upload trust logo.");
  }

  const publicUrl = buildPublicUrl(TRUST_ICONS_BUCKET, storagePath);
  if (!publicUrl) {
    throw new Error("Failed to generate trust logo public URL.");
  }

  return {
    url: publicUrl,
    storagePath,
    mimeType,
    sizeKb: Number((buffer.byteLength / 1024).toFixed(2))
  };
}
