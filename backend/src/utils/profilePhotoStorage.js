import crypto from "crypto";
import path from "path";
import { supabase } from "../config/supabaseClient.js";

const PROFILE_PHOTO_BUCKET = process.env.PROFILE_PHOTO_BUCKET || "profile_photo";

function parseDataUrl(dataUrl = "") {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid profile photo data URL.");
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

export async function uploadProfilePhotoToBucket({ value = "", memberId = "", name = "" }) {
  const cleanValue = String(value || "").trim();
  if (!cleanValue) {
    return { url: "", storagePath: "", mimeType: "", sizeKb: null };
  }

  if (!cleanValue.startsWith("data:")) {
    return {
      url: cleanValue,
      storagePath: "",
      mimeType: "",
      sizeKb: null
    };
  }

  const { mimeType, buffer } = parseDataUrl(cleanValue);
  if (!String(mimeType || "").startsWith("image/")) {
    throw new Error("Only image files are allowed for profile photos.");
  }

  const ext = extensionFromMimeType(mimeType, name);
  const cleanMemberId = String(memberId || "").trim() || "default-member";
  const safeName = String(name || "profile_photo").replace(/[^\w.\-]+/g, "_");
  const storagePath = `${cleanMemberId}/${Date.now()}_${safeName}_${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).upload(storagePath, buffer, {
    contentType: mimeType,
    upsert: false
  });

  if (error) {
    throw new Error(error.message || "Failed to upload profile photo.");
  }

  const publicUrl = buildPublicUrl(PROFILE_PHOTO_BUCKET, storagePath);
  if (!publicUrl) {
    throw new Error("Failed to generate profile photo public URL.");
  }

  return {
    url: publicUrl,
    storagePath,
    mimeType,
    sizeKb: Math.max(1, Math.ceil(buffer.byteLength / 1024))
  };
}
