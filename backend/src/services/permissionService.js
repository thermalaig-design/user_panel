import { supabase } from "../config/supabaseClient.js";

const USER_ROLES_TABLE = process.env.USER_ROLES_TABLE || "user_roles";
const FEATURES_TABLE = process.env.FEATURES_TABLE || "features";

const FEATURE_LOOKUP_COLUMNS = ["key", "slug", "code", "name", "subname", "module", "route", "path"];
const featureIdCache = new Map();
const FULL_ACCESS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const NO_ACCESS = { can_view: false, can_add: false, can_edit: false, can_delete: false };

// Canonical module id (matches the ids already used by quickActionsController /
// homeActionsController / menuActionsController and the frontend module cards)
// -> candidate feature-key strings, in priority order, mirroring what each
// feature's own controller already passes to getUserFeaturePermissions.
const MODULE_FEATURE_KEYS = {
  noticeboard: ["Notice Board"],
  events: ["Events"],
  facilities: ["Facilities"],
  achievements: ["achievements"],
  donations: ["Donation"],
  "executive-bodies": [process.env.EXECUTIVE_FEATURE_KEY || "Executive Body"],
  "directory-display": [process.env.DIRECTORY_FEATURE_KEY || "Directory"],
  sponsor: [process.env.SPONSOR_FEATURE_KEY, "feature_sponsors", "sponsors", "sponsor"].filter(Boolean),
  gallery: [process.env.GALLERY_FEATURE_KEY, "feature_gallery", "gallery", "gallery_folders", "gallery_photos"].filter(Boolean),
  marquee: [process.env.MARQUEE_FEATURE_KEY, "feature_marquee", "marquee", "Marquee"].filter(Boolean),
  notifications: ["Notifications"],
  "contact-us": ["Contact Us"],
  "member-profile": [process.env.MEMBER_FEATURE_KEY || "Profile"],
  purchases: ["Products"],
  products: ["Products"],
  "order-history": ["Order History"],
  "sales-engine": [process.env.SALES_ENGINE_FEATURE_KEY, "Sales Engine", "sales-engine", "sales_engine", "feature_sales_engine"].filter(Boolean)
};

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

// Returns { [moduleId]: {can_view, can_add, can_edit, can_delete} } for every
// module in MODULE_FEATURE_KEYS in a single pass — one user_roles query instead
// of one per module — for the frontend to gate navigation before a page loads.
export async function getAllUserFeaturePermissions(userId) {
  const cleanUserId = String(userId || "").trim();
  const moduleIds = Object.keys(MODULE_FEATURE_KEYS);

  function fillAll(value) {
    const result = {};
    moduleIds.forEach((moduleId) => {
      result[moduleId] = { ...value };
    });
    return result;
  }

  if (!cleanUserId) {
    return fillAll(NO_ACCESS);
  }

  const rolesResp = await supabase
    .from(USER_ROLES_TABLE)
    .select("feature_id, can_view, can_add, can_edit, can_delete")
    .eq("user_id", cleanUserId);

  if (rolesResp.error) {
    if (isMissingTableError(rolesResp.error)) {
      return fillAll(FULL_ACCESS);
    }
    throw new Error(rolesResp.error.message);
  }

  const roles = rolesResp.data || [];
  if (roles.length === 0) {
    return fillAll(FULL_ACCESS);
  }

  // resolveFeatureId's cache is empty on a cold server start, so resolving all
  // modules' candidate keys in parallel (instead of one at a time) keeps the
  // first call from stacking up 10+ sequential Supabase round trips.
  const entries = await Promise.all(
    moduleIds.map(async (moduleId) => {
      let matchedRow = null;
      for (const featureKey of MODULE_FEATURE_KEYS[moduleId]) {
        const featureId = await resolveFeatureId(featureKey);
        if (!featureId) continue;
        matchedRow = roles.find((item) => String(item.feature_id || "").trim() === featureId) || null;
        if (matchedRow) break;
      }
      return [moduleId, matchedRow];
    })
  );

  const result = {};
  for (const [moduleId, matchedRow] of entries) {
    result[moduleId] = matchedRow
      ? {
          can_view: Boolean(matchedRow.can_view),
          can_add: Boolean(matchedRow.can_add),
          can_edit: Boolean(matchedRow.can_edit),
          can_delete: Boolean(matchedRow.can_delete)
        }
      : { ...NO_ACCESS };
  }

  return result;
}

// The JWT only carries the userId captured at login, but user_roles rows are
// keyed to a trust-specific users.id that SelectTrustPage swaps in on the
// frontend after a trust is picked (see SelectTrustPage.jsx handleTrustSelect).
// Route handlers that need the *current* identity read it from this header
// (set by frontend/src/services/authHeaders.js) instead of trusting the JWT.
export function getEffectiveUserId(req) {
  const headerUserId = String(req.headers?.["x-user-id"] || "").trim();
  if (headerUserId) return headerUserId;
  return String(req.auth?.userId || "").trim();
}

// Shared view/add/edit/delete gate for feature-permission checks across the
// products/purchases/categories/attributes/app-display routes, which all key
// off the same handful of features table rows. Sends the 403 itself and
// returns null when access should be denied, so callers can do:
// `const permissions = await ensureFeatureAccess(req, res, "Products", "view", "products");`
// `if (!permissions) return;`
export async function ensureFeatureAccess(req, res, featureKey, action, contextLabel) {
  const userId = getEffectiveUserId(req);
  const permissions = await getUserFeaturePermissions(userId, featureKey);
  const allowed = action === "add" ? permissions.can_add
    : action === "edit" ? permissions.can_edit
    : action === "delete" ? permissions.can_delete
    : permissions.can_view;
  if (!allowed) {
    res.status(403).json({ ok: false, success: false, message: `You do not have ${action} access for ${contextLabel}.` });
    return null;
  }
  return permissions;
}

// --- Trust-level feature flags (feature_flags table) -----------------------
// Separate axis from user_roles above: this is an admin on/off switch for a
// module for an entire trust, independent of any one user's permissions.
// Previously only read by the menu/home/quick-actions tile-grid endpoints
// (purely to decide which cards to render) — nothing enforced it on the
// route or the data endpoint itself, so a disabled module's page/API still
// worked fine if you knew (or guessed) the URL. This closes that gap.
const FEATURE_FLAGS_TABLE = process.env.FEATURE_FLAGS_TABLE || "feature_flags";
const DEFAULT_FLAG_TIER = "general";

// No flag row at all (trust never configured one) or an unresolvable feature
// key both mean "nothing to disable" -> enabled, matching the existing
// `flag ? Boolean(flag.is_enabled) : true` default already used by
// menuActionsController/homeActionsController/quickActionsController.
export async function isModuleEnabledForTrust(trustId, moduleId) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) return true;

  const candidateKeys = MODULE_FEATURE_KEYS[moduleId];
  if (!candidateKeys) return true;

  let featureId = null;
  for (const key of candidateKeys) {
    featureId = await resolveFeatureId(key);
    if (featureId) break;
  }
  if (!featureId) return true;

  const { data, error } = await supabase
    .from(FEATURE_FLAGS_TABLE)
    .select("is_enabled")
    .eq("trust_id", cleanTrustId)
    .eq("tier", DEFAULT_FLAG_TIER)
    .eq("features_id", featureId)
    .maybeSingle();

  if (error) return true; // fail open on infra errors, same posture as the tile-grid endpoints
  return data ? Boolean(data.is_enabled) : true;
}

// Sends the 403 itself and returns false when the module is disabled for
// this trust, so callers can do:
// `if (!(await ensureModuleEnabledForTrust(req, res, trustId, "sponsor", "Sponsor"))) return;`
export async function ensureModuleEnabledForTrust(req, res, trustId, moduleId, contextLabel) {
  const enabled = await isModuleEnabledForTrust(trustId, moduleId);
  if (!enabled) {
    res.status(403).json({
      ok: false,
      success: false,
      message: `${contextLabel} is not currently enabled for this trust.`
    });
    return false;
  }
  return true;
}

// Returns { [moduleId]: boolean } for every module in MODULE_FEATURE_KEYS —
// the trust-level counterpart to getAllUserFeaturePermissions, for the
// frontend to gate navigation the same way it already does for permissions.
export async function getAllModuleFlagsForTrust(trustId) {
  const moduleIds = Object.keys(MODULE_FEATURE_KEYS);
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) {
    return Object.fromEntries(moduleIds.map((id) => [id, true]));
  }

  const entries = await Promise.all(
    moduleIds.map(async (moduleId) => [moduleId, await isModuleEnabledForTrust(cleanTrustId, moduleId)])
  );
  return Object.fromEntries(entries);
}
