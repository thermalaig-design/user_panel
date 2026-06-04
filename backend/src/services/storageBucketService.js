import { supabase } from "../config/supabaseClient.js";

const FEATURE_BUCKETS = [
  process.env.NOTICEBOARD_STORAGE_BUCKET || "noticeboard",
  process.env.EVENTS_STORAGE_BUCKET || "events",
  process.env.FACILITIES_STORAGE_BUCKET || "facilities",
  process.env.ACHIEVEMENTS_STORAGE_BUCKET || "achievements",
  process.env.DONATIONS_STORAGE_BUCKET || "donations"
]
  .map((item) => String(item || "").trim())
  .filter(Boolean);

export async function ensureFeatureBuckets() {
  const uniqueBuckets = [...new Set(FEATURE_BUCKETS)];
  if (!uniqueBuckets.length) return;

  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) {
    throw new Error(`Unable to list storage buckets: ${listError.message}`);
  }

  const existingNames = new Set((buckets || []).map((bucket) => String(bucket?.name || "").trim()).filter(Boolean));

  for (const bucketName of uniqueBuckets) {
    if (existingNames.has(bucketName)) continue;

    const { error: createError } = await supabase.storage.createBucket(bucketName, {
      public: true,
      fileSizeLimit: "5MB"
    });

    if (createError && !String(createError.message || "").toLowerCase().includes("already exists")) {
      throw new Error(`Unable to create storage bucket "${bucketName}": ${createError.message}`);
    }
  }
}
