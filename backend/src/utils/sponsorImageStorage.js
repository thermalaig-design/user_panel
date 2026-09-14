import crypto from "crypto";
import path from "path";
import { supabase } from "../config/supabaseClient.js";

const SPONSORS_BUCKET = process.env.SPONSORS_STORAGE_BUCKET || process.env.VITE_SPONSORS_BUCKET || "sponsors";

function parseDataUrl(dataUrl = "") {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("Invalid sponsor image data URL.");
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

export async function uploadSponsorImageToBucket({ value = "", trustId = "", name = "" }) {
  const cleanValue = String(value || "").trim();
  if (!cleanValue.startsWith("data:")) {
    throw new Error("Sponsor image must be a data URL.");
  }

  const { mimeType, buffer } = parseDataUrl(cleanValue);
  if (!String(mimeType || "").startsWith("image/")) {
    throw new Error("Only image files are allowed for sponsor images.");
  }

  const ext = extensionFromMimeType(mimeType, name);
  const cleanTrustId = String(trustId || "").trim() || "default-trust";
  const safeName = String(name || "sponsor").replace(/[^\w.\-]+/g, "_");
  const storagePath = `${cleanTrustId}/${Date.now()}_${safeName}_${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(SPONSORS_BUCKET).upload(storagePath, buffer, {
    contentType: mimeType,
    upsert: false
  });

  if (error) {
    throw new Error(error.message || "Failed to upload sponsor image.");
  }

  const publicUrl = buildPublicUrl(SPONSORS_BUCKET, storagePath);
  if (!publicUrl) {
    throw new Error("Failed to generate sponsor image public URL.");
  }

  return {
    url: publicUrl,
    storagePath,
    mimeType,
    sizeKb: Number((buffer.byteLength / 1024).toFixed(2))
  };
}
