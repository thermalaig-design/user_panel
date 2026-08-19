import { supabase } from "../config/supabaseClient.js";

const USER_ROLES_TABLE = process.env.USER_ROLES_TABLE || "user_roles";
const FEATURES_TABLE = process.env.FEATURES_TABLE || "features";

const FEATURE_LOOKUP_COLUMNS = ["key", "slug", "code", "name", "subname", "module", "route", "path"];
const featureIdCache = new Map();
const FULL_ACCESS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const NO_ACCESS = { can_view: false, can_add: false, can_edit: false, can_delete: false };

function isMissingColumnError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return msg.includes("column") && msg.includes("does not exist");
}

function isMissingTableError(error) {
  const msg = String(error?.message || "").toLowerCase();
  return msg.includes("could not find the table") || (msg.includes("relation") && msg.includes("does not exist"));
}

export async function resolveFeatureId(featureKey) {
  const normalized = String(featureKey || "").trim();
  if (!normalized) return null;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized)) {
    return normalized;
  }
  if (featureIdCache.has(normalized)) return featureIdCache.get(normalized);

  for (const column of FEATURE_LOOKUP_COLUMNS) {
    const { data, error } = await supabase
      .from(FEATURES_TABLE)
      .select("id")
      .ilike(column, normalized)
      .limit(1)
      .maybeSingle();

    if (error) {
      if (isMissingColumnError(error) || isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    if (data?.id) {
      featureIdCache.set(normalized, data.id);
      return data.id;
    }
  }

  featureIdCache.set(normalized, null);
  return null;
}

export async function getUserFeaturePermissions(userId, featureKey) {
  const cleanUserId = String(userId || "").trim();
  if (!cleanUserId) {
    return NO_ACCESS;
  }

  const rolesResp = await supabase
    .from(USER_ROLES_TABLE)
    .select("feature_id, can_view, can_add, can_edit, can_delete")
    .eq("user_id", cleanUserId);

  if (rolesResp.error) {
    if (isMissingTableError(rolesResp.error)) {
      return FULL_ACCESS;
    }
    throw new Error(rolesResp.error.message);
  }

  const roles = rolesResp.data || [];

  // If no roles are configured for the user yet, allow everything by default.
  if (roles.length === 0) {
    return FULL_ACCESS;
  }

  const featureId = await resolveFeatureId(featureKey);

  let data = null;
  let error = null;

  if (featureId) {
    const directRow = roles.find((item) => String(item.feature_id || "").trim() === featureId) || null;
    data = directRow
      ? {
          can_view: directRow.can_view,
          can_add: directRow.can_add,
          can_edit: directRow.can_edit,
          can_delete: directRow.can_delete
        }
      : null;
  }

  // Fallback: loose match using user_roles + features rows without assuming fixed feature column names.
  if (!data && !error) {
    const normalized = String(featureKey || "").trim().toLowerCase();
    const featureIds = [...new Set(roles.map((r) => r.feature_id).filter(Boolean))];
    let featureById = new Map();

    if (featureIds.length > 0) {
      const featuresResp = await supabase.from(FEATURES_TABLE).select("*").in("id", featureIds);
      if (featuresResp.error) {
        if (!isMissingTableError(featuresResp.error)) {
          error = featuresResp.error;
        }
      } else {
        featureById = new Map((featuresResp.data || []).map((f) => [f.id, f]));
      }
    }

    if (error) {
      throw new Error(error.message);
    }

    const tokens = new Set(
      [normalized, normalized.replaceAll("_", ""), normalized.replaceAll("_", "-"), normalized.replaceAll("_", " ")]
        .map((s) => s.trim())
        .filter(Boolean)
    );

    const row = roles.find((item) => {
        const f = featureById.get(item.feature_id) || {};
        const values = Object.values(f)
          .map((v) => String(v || "").toLowerCase().trim())
          .filter((v) => v && !/^[0-9a-f-]{36}$/i.test(v));
        return values.some((v) => [...tokens].some((t) => v.includes(t) || t.includes(v)));
      }) || null;
    data = row
      ? {
          can_view: row.can_view,
          can_add: row.can_add,
          can_edit: row.can_edit,
          can_delete: row.can_delete
        }
      : null;
  }

  if (error) throw new Error(error.message);
  if (!data) {
    return NO_ACCESS;
  }

  return {
    can_view: Boolean(data.can_view),
    can_add: Boolean(data.can_add),
    can_edit: Boolean(data.can_edit),
    can_delete: Boolean(data.can_delete)
  };
}
