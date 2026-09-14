import { supabase } from "../config/supabaseClient.js";
import { resolveFeatureId } from "../services/permissionService.js";

const FEATURE_FLAGS_TABLE = process.env.FEATURE_FLAGS_TABLE || "feature_flags";
const DEFAULT_TIER = "general";

const HOME_FEATURE_KEY_CANDIDATES = {
  sponsor: ["feature_sponsors", "sponsors", "sponsor"],
  gallery: ["feature_gallery", "gallery", "gallery_folders", "gallery_photos"],
  marquee: [process.env.MARQUEE_FEATURE_KEY, "feature_marquee", "marquee", "Marquee"].filter(Boolean)
};

async function resolveFirstFeatureId(candidateKeys) {
  for (const key of candidateKeys) {
    const featureId = await resolveFeatureId(key);
    if (featureId) return featureId;
  }
  return null;
}

export async function fetchHomeActions(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();

    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const entries = Object.entries(HOME_FEATURE_KEY_CANDIDATES);
    const featureIds = await Promise.all(entries.map(([, candidates]) => resolveFirstFeatureId(candidates)));
    const resolvedIds = [...new Set(featureIds.filter(Boolean))];

    let flagsByFeatureId = new Map();
    if (resolvedIds.length > 0) {
      const { data, error } = await supabase
        .from(FEATURE_FLAGS_TABLE)
        .select("features_id, is_enabled, display_name, tagline")
        .eq("trust_id", trustId)
        .eq("tier", DEFAULT_TIER)
        .in("features_id", resolvedIds);

      if (error) throw new Error(error.message);
      flagsByFeatureId = new Map((data || []).map((row) => [row.features_id, row]));
    }

    const result = {};
    entries.forEach(([cardId], index) => {
      const featureId = featureIds[index];
      const flag = featureId ? flagsByFeatureId.get(featureId) : null;
      result[cardId] = {
        enabled: flag ? Boolean(flag.is_enabled) : false,
        display_name: flag?.display_name || null,
        tagline: flag?.tagline || null
      };
    });

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
