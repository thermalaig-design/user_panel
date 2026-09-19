import { supabase } from "../config/supabaseClient.js";

const FEATURE_BUCKETS = [
  process.env.NOTICEBOARD_STORAGE_BUCKET || "noticeboard",
  process.env.EVENTS_STORAGE_BUCKET || "events",
  process.env.FACILITIES_STORAGE_BUCKET || "facilities",
  process.env.ACHIEVEMENTS_STORAGE_BUCKET || "achievements",
  process.env.DONATIONS_STORAGE_BUCKET || "donations",
  process.env.SPONSORS_STORAGE_BUCKET || "sponsors",
  process.env.GALLERY_STORAGE_BUCKET || "gallery",
  process.env.TRUST_ICONS_STORAGE_BUCKET || "trust-icons"
]
  .map((item) => String(item || "").trim())
  .filter(Boolean);

function isCompactJws(value) {
  const token = String(value || "").trim();
  if (!token) return false;

  const parts = token.split(".");
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

export async function ensureFeatureBuckets() {
  const uniqueBuckets = [...new Set(FEATURE_BUCKETS)];
  if (!uniqueBuckets.length) return;

  const storageKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!isCompactJws(storageKey)) {
    console.warn(
      "Skipping storage bucket initialization because the Supabase key in backend/.env is not a valid Compact JWS."
    );
    return;
  }

  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) {
    console.warn(`Skipping storage bucket initialization: ${listError.message}`);
    return;
  }

  const existingNames = new Set((buckets || []).map((bucket) => String(bucket?.name || "").trim()).filter(Boolean));

  for (const bucketName of uniqueBuckets) {
    if (existingNames.has(bucketName)) continue;

    const { error: createError } = await supabase.storage.createBucket(bucketName, {
      public: true,
      fileSizeLimit: "5MB"
    });

    if (createError && !String(createError.message || "").toLowerCase().includes("already exists")) {
      console.warn(`Skipping storage bucket "${bucketName}": ${createError.message}`);
    }
  }
}
