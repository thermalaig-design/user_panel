import crypto from "crypto";
import path from "path";
import { supabase } from "../config/supabaseClient.js";

const GALLERY_BUCKET = process.env.GALLERY_STORAGE_BUCKET || "gallery";

function parseDataUrl(dataUrl = "") {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid gallery image data URL.");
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
  return fromName || "bin";
}

function buildPublicUrl(bucket, storagePath) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(storagePath);
  return String(data?.publicUrl || "").trim();
}

export async function uploadGalleryImageToBucket({ value = "", trustId = "", folderId = "", name = "" }) {
  const cleanValue = String(value || "").trim();
  if (!cleanValue) {
    throw new Error("Gallery image is required.");
  }
  if (!cleanValue.startsWith("data:")) {
    throw new Error("Gallery image must be a data URL.");
  }

  const cleanTrustId = String(trustId || "").trim();
  const cleanFolderId = String(folderId || "").trim();
  if (!cleanTrustId || !cleanFolderId) {
    throw new Error("trustId and folderId are required for gallery image upload.");
  }

  const { mimeType, buffer } = parseDataUrl(cleanValue);
  const ext = extensionFromMimeType(mimeType, name);
  const safeName = String(name || "gallery-image")
    .replace(/\.[^.]+$/, "")
    .replace(/[^\w.\-]+/g, "_")
    .slice(0, 48) || "gallery-image";
  const storagePath = `${cleanTrustId}/${cleanFolderId}/${Date.now()}_${safeName}_${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(GALLERY_BUCKET).upload(storagePath, buffer, {
    contentType: mimeType,
    upsert: false
  });

  if (error) {
    throw new Error(error.message || "Failed to upload gallery image.");
  }

  const publicUrl = buildPublicUrl(GALLERY_BUCKET, storagePath);
  if (!publicUrl) {
    throw new Error("Failed to generate gallery public URL.");
  }

  return {
    url: publicUrl,
    storagePath,
    mimeType,
    sizeKb: Number((buffer.byteLength / 1024).toFixed(2))
  };
}

export async function deleteGalleryImageFromBucket(storagePath = "") {
  const cleanPath = String(storagePath || "").trim();
  if (!cleanPath) return;
  await supabase.storage.from(GALLERY_BUCKET).remove([cleanPath]);
}
