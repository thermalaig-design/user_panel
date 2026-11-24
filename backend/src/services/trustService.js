
import { supabase } from "../config/supabaseClient.js";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { uploadTrustIconToBucket } from "../utils/trustIconStorage.js";

const TRUST_TABLE_CANDIDATES = [
  process.env.TRUSTS_TABLE,
  "trusts",
  "trust",
  "mst_trusts"
].filter(Boolean);
const USER_TABLE_CANDIDATES = [
  process.env.USERS_TABLE,
  "users",
  "Users",
  "user"
].filter(Boolean);
const USER_ID_KEYS = ["user_id", "userId", "userid", "member_id", "members_id", "id"];
const USER_EMAIL_KEYS = ["email", "email_id", "support_email", "developer_email"];
const USER_MOBILE_KEYS = ["mobile_no", "mobile", "phone", "contact_no", "contactnumber1"];
const TRUST_EMAIL_KEYS = ["support_email", "email", "email_id", "developer_email"];
const TRUST_MOBILE_KEYS = ["support_mobile", "mobile_no", "mobile", "phone", "contact_no"];

const nameKeys = ["name", "trust_name", "title"];
const noteKeys = ["note", "description", "tagline", "about", "summary"];

function pickValue(row, keys, fallback = "") {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== "") {
      return String(row[key]);
    }
  }
  return fallback;
}

function mapTrustRow(row, index) {
  return {
    id: row.id ?? row.trust_id ?? index + 1,
    name: pickValue(row, nameKeys, "Unnamed Trust"),
    note: pickValue(row, noteKeys, ""),
    icon_url: row.icon_url ?? row.iconUrl ?? row.logo_url ?? "",
    template_id: row.template_id ?? row.templateId ?? null
  };
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function uniqueStrings(values = []) {
  return [...new Set(values.map((item) => String(item || "").trim()).filter(Boolean))];
}

function findMatchingUserRows(rows = [], userId = "", identifier = "") {
  const cleanUserId = String(userId || "").trim();
  const rawIdentifier = String(identifier || "").trim();
  const normalizedEmail = normalizeEmail(rawIdentifier);
  const normalizedMobile = normalizeMobile(rawIdentifier);

  return (rows || []).filter((row) => {
    if (cleanUserId && USER_ID_KEYS.some((key) => String(row?.[key] || "").trim() === cleanUserId)) {
      return true;
    }

    if (rawIdentifier) {
      if (normalizedEmail && USER_EMAIL_KEYS.some((key) => normalizeEmail(row?.[key]) === normalizedEmail)) {
        return true;
      }

      if (normalizedMobile && USER_MOBILE_KEYS.some((key) => normalizeMobile(row?.[key]) === normalizedMobile)) {
        return true;
      }
    }

    return false;
  });
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeMobile(value) {
  return String(value || "").replace(/[^\d]/g, "").trim();
}

function matchesTrustAccess(row, identifier = "") {
  const raw = String(identifier || "").trim();
  if (!raw) return false;
  const email = normalizeEmail(raw);
  const mobile = normalizeMobile(raw);

  return TRUST_EMAIL_KEYS.some((key) => normalizeEmail(row?.[key]) === email) ||
    TRUST_MOBILE_KEYS.some((key) => normalizeMobile(row?.[key]) === mobile && mobile.length > 0);
}

export async function getUserTrustIds(userId = "", fallbackTrustId = "", identifier = "") {
  const cleanUserId = String(userId || "").trim();
  const cleanIdentifier = String(identifier || "").trim();
  const trustIds = [];

  if (!cleanUserId && !cleanIdentifier) {
    return uniqueStrings([fallbackTrustId]);
  }

  for (const table of USER_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").limit(500);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    const matchedRows = findMatchingUserRows(data || [], cleanUserId, cleanIdentifier);
    if (!matchedRows.length) continue;

    for (const row of matchedRows) {
      trustIds.push(
        row.trust_id,
        row.trustId,
        row.primary_trust_id,
        row.primaryTrustId
      );
    }
  }

  return uniqueStrings([...trustIds, fallbackTrustId]);
}

// Same matching logic as getUserTrustIds, but keeps each row's own `id` alongside
// its trust_id — needed because this schema has one `users` row per (trust, person),
// so the correct per-request userId depends on which trust is currently selected.
// Kept separate from getUserTrustIds (which trustAccess.js relies on for the
// flat trustId array) so that function's return shape stays unchanged.
export async function getUserTrustIdentities(userId = "", identifier = "") {
  const cleanUserId = String(userId || "").trim();
  const cleanIdentifier = String(identifier || "").trim();
  const identities = [];

  if (!cleanUserId && !cleanIdentifier) {
    return identities;
  }

  for (const table of USER_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").limit(500);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    const matchedRows = findMatchingUserRows(data || [], cleanUserId, cleanIdentifier);
    if (!matchedRows.length) continue;

    for (const row of matchedRows) {
      const rowTrustId = String(
        row.trust_id ?? row.trustId ?? row.primary_trust_id ?? row.primaryTrustId ?? ""
      ).trim();
      const rowUserId = String(row.id ?? "").trim();
      if (rowTrustId && rowUserId) {
        identities.push({ trustId: rowTrustId, userId: rowUserId });
      }
    }
  }

  return identities;
}

async function getTrustsByIds(trustIds = []) {
  const normalizedIds = uniqueStrings(trustIds);
  if (!normalizedIds.length) return [];

  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .in("id", normalizedIds);

    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    if (data?.length) {
      return data.map(mapTrustRow);
    }
  }

  return [];
}

export async function getTrusts(search = "", trustId = "", userId = "", identifier = "") {
  let lastError = null;
  const normalizedSearch = String(search || "").trim().toLowerCase();
  const explicitTrustId = String(trustId || "").trim();
  const cleanUserId = String(userId || "").trim();
  const cleanIdentifier = String(identifier || "").trim();

  if (cleanUserId || explicitTrustId || cleanIdentifier) {
    const assignedTrustIds = await getUserTrustIds(cleanUserId, explicitTrustId, cleanIdentifier);
    const rawAssignedTrusts = await getTrustsByIds(assignedTrustIds);

    const identities = await getUserTrustIdentities(cleanUserId, cleanIdentifier);
    const userIdByTrustId = new Map(identities.map((item) => [item.trustId, item.userId]));
    // Fall back to the userId that was passed in when no per-trust match is found
    // (e.g. the explicitTrustId-only case), so this never regresses existing behaviour.
    const assignedTrusts = rawAssignedTrusts.map((trust) => ({
      ...trust,
      userId: userIdByTrustId.get(String(trust.id)) || cleanUserId || ""
    }));

    if (!normalizedSearch) {
      return assignedTrusts;
    }

    return assignedTrusts.filter(
      (item) =>
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.note.toLowerCase().includes(normalizedSearch)
    );
  }

  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .limit(200);

    if (error) {
      if (isMissingTableError(error)) {
        lastError = error;
        continue;
      }

      throw new Error(error.message);
    }

    const mapped = (data || []).map(mapTrustRow);

    if (!normalizedSearch) {
      return mapped;
    }

    return mapped.filter(
      (item) =>
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.note.toLowerCase().includes(normalizedSearch)
    );
  }

  if (lastError) {
    throw new Error(
      "No trust table found. Set TRUSTS_TABLE in backend/.env to your actual table name."
    );
  }

  return [];
}

export async function updateTrustTemplate(trustId = "", templateId = "") {
  const normalizedTrustId = String(trustId || "").trim();
  const normalizedTemplateId = String(templateId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!normalizedTemplateId) throw new Error("Template id is required");

  let lastError = null;
  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabaseAdmin
      .from(table)
      .update({ template_id: normalizedTemplateId })
      .eq("id", normalizedTrustId)
      .select("*")
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        lastError = error;
        continue;
      }
      throw new Error(error.message);
    }

    if (data) return mapTrustRow(data, 0);
  }

  if (lastError) {
    throw new Error("No trust table found. Set TRUSTS_TABLE in backend/.env to your actual table name.");
  }

  throw new Error("Trust not found");
}

function mapTrustPanelFeatureRow(feature = {}) {
  return {
    features_id: feature.features_id ?? feature.featuresId ?? "",
    name: feature.name ?? "",
    display_name: feature.display_name ?? feature.displayName ?? "",
    display_option: feature.display_option ?? feature.displayOption ?? null,
    default_display: feature.default_display ?? feature.defaultDisplay ?? null,
    display_in_app: feature.display_in_app ?? feature.displayInApp ?? null,
    display_feature: feature.display_feature ?? feature.displayFeature ?? null,
    is_enabled: feature.is_enabled ?? feature.isEnabled ?? null
  };
}

function mapTrustPanelRow(row = {}) {
  return {
    id: row.id ?? row.trust_id ?? "",
    name: row.name ?? row.trust_name ?? "",
    subscription_type: row.subscription_type ?? row.subscriptionType ?? null,
    icon_url: row.icon_url ?? row.iconUrl ?? row.logo_url ?? "",
    app_visibility: row.app_visibility ?? row.appVisibility ?? "public",
    web_app_url: row.web_app_url ?? row.webAppUrl ?? "",
    instagram_link: row.instagram_link ?? row.instagramLink ?? "",
    facebook_link: row.facebook_link ?? row.facebookLink ?? "",
    whatsapp_link: row.whatsapp_link ?? row.whatsappLink ?? "",
    linkedin_link: row.linkedin_link ?? row.linkedinLink ?? "",
    youtube_url: row.youtube_url ?? row.youtubeUrl ?? "",
    terms_and_conditions: row.terms_content ?? row.termsContent ?? "",
    privacy_policy: row.privacy_content ?? row.privacyContent ?? "",
    features: Array.isArray(row.features) ? row.features.map(mapTrustPanelFeatureRow) : []
  };
}

export async function viewTrustPanelDetails(trustId = "") {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "view",
    p_trust_id: normalizedTrustId
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Trust not found");

  return mapTrustPanelRow(row);
}

export async function updateTrustPanelDetails(trustId = "", payload = {}) {
  const normalizedTrustId = String(trustId || "").trim();
  const name = String(payload.name || "").trim();
  const iconDataUrl = String(payload.iconDataUrl ?? payload.icon_data_url ?? "").trim();
  const iconFileName = String(payload.iconFileName ?? payload.icon_file_name ?? "").trim();
  const instagramLink = payload.instagramLink ?? payload.instagram_link;
  const facebookLink = payload.facebookLink ?? payload.facebook_link;
  const whatsappLink = payload.whatsappLink ?? payload.whatsapp_link;
  const linkedinLink = payload.linkedinLink ?? payload.linkedin_link;
  const youtubeUrl = payload.youtubeUrl ?? payload.youtube_url;
  const appVisibility = payload.appVisibility ?? payload.app_visibility;
  let iconUrl = String(payload.iconUrl ?? payload.icon_url ?? "").trim();

  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!name) throw new Error("Trust name is required");

  if (iconDataUrl) {
    const uploadedIcon = await uploadTrustIconToBucket({
      value: iconDataUrl,
      trustId: normalizedTrustId,
      name: iconFileName
    });
    iconUrl = uploadedIcon.url;
  }

  const rpcPayload = {
    p_action: "update",
    p_trust_id: normalizedTrustId,
    p_name: name,
    p_icon_url: iconUrl || null,
    p_instagram_link: instagramLink === undefined ? null : String(instagramLink || "").trim(),
    p_facebook_link: facebookLink === undefined ? null : String(facebookLink || "").trim(),
    p_whatsapp_link: whatsappLink === undefined ? null : String(whatsappLink || "").trim(),
    p_linkedin_link: linkedinLink === undefined ? null : String(linkedinLink || "").trim(),
    p_youtube_url: youtubeUrl === undefined ? null : String(youtubeUrl || "").trim()
  };

  if (appVisibility !== undefined && appVisibility !== null) {
    rpcPayload.p_app_visibility = String(appVisibility || "").trim();
  }

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", rpcPayload);

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Trust not found");

  return mapTrustPanelRow(row);
}

// Feature-only update (Settings > Features control) — the RPC upserts the
// underlying feature_flags row itself, so this doesn't need to resend the
// trust's name/socials the way updateTrustPanelDetails does.
export async function updateTrustFeatureFlags(trustId = "", features = []) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const featureList = Array.isArray(features) ? features : [];
  const normalizedFeatures = featureList
    .map((feature) => {
      const featuresId = String(feature?.features_id ?? feature?.featuresId ?? "").trim();
      if (!featuresId) return null;

      const entry = { features_id: featuresId };
      if (feature?.is_enabled !== undefined) entry.is_enabled = Boolean(feature.is_enabled);
      if (feature?.display_name !== undefined) entry.display_name = String(feature.display_name || "").trim();
      if (feature?.display_in_app !== undefined) entry.display_in_app = String(feature.display_in_app || "").trim();
      return entry;
    })
    .filter(Boolean);

  if (normalizedFeatures.length === 0) throw new Error("At least one feature update is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "update",
    p_trust_id: normalizedTrustId,
    p_features: normalizedFeatures
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Trust not found");

  return mapTrustPanelRow(row);
}

// Terms-only update (Settings > Terms and Policies) — same minimal-payload
// pattern as updateTrustFeatureFlags, no need to resend name/socials.
export async function updateTrustTermsAndConditions(trustId = "", termsAndConditions = "") {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "update",
    p_trust_id: normalizedTrustId,
    p_terms_content: String(termsAndConditions || "").trim()
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Trust not found");

  return mapTrustPanelRow(row);
}

// Privacy-policy-only update (Settings > Terms and Policies) — same
// minimal-payload pattern as updateTrustTermsAndConditions.
export async function updateTrustPrivacyPolicy(trustId = "", privacyPolicy = "") {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "update",
    p_trust_id: normalizedTrustId,
    p_privacy_content: String(privacyPolicy || "").trim()
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("Trust not found");

  return mapTrustPanelRow(row);
}

function mapCustomThemeRow(theme = {}) {
  return {
    id: theme.id ?? "",
    name: theme.name ?? "",
    description: theme.description ?? "",
    template_key: theme.template_key ?? "",
    trust_id: theme.trust_id ?? "",
    theme_config: theme.theme_config && typeof theme.theme_config === "object" ? theme.theme_config : {},
    home_layout: Array.isArray(theme.home_layout) ? theme.home_layout : [],
    home_layout_modes: theme.home_layout_modes && typeof theme.home_layout_modes === "object" ? theme.home_layout_modes : {},
    animations: theme.animations && typeof theme.animations === "object" ? theme.animations : {},
    custom_css: theme.custom_css ?? "",
    created_at: theme.created_at ?? null,
    updated_at: theme.updated_at ?? null,
    is_mine: Boolean(theme.is_mine),
    is_applied: Boolean(theme.is_applied)
  };
}

function buildCustomThemeRpcPayload({ name, description, templateKey, themeConfig, homeLayout, homeLayoutModes, animations, customCss }) {
  return {
    p_theme_name: String(name || "").trim(),
    p_theme_description: String(description || "").trim(),
    p_template_key: String(templateKey || "").trim(),
    p_theme_config: themeConfig && typeof themeConfig === "object" ? themeConfig : {},
    p_home_layout: Array.isArray(homeLayout) ? homeLayout : [],
    p_home_layout_modes: homeLayoutModes && typeof homeLayoutModes === "object" ? homeLayoutModes : {},
    p_animations: animations && typeof animations === "object" ? animations : {},
    p_custom_css: String(customCss || "")
  };
}

// Custom theme create (Settings > Theme > Create Theme) — RPC auto-generates
// the theme id, so it's never sent in the request.
export async function createCustomTheme(trustId = "", payload = {}) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!String(payload.name || "").trim()) throw new Error("Theme name is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "theme_create",
    p_trust_id: normalizedTrustId,
    ...buildCustomThemeRpcPayload(payload)
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.theme_data) throw new Error("Unable to create theme");

  return mapCustomThemeRow(row.theme_data);
}

// Lists every custom theme visible to this trust (its own + shared/Setu ones),
// each already flagged with is_mine/is_applied by the RPC.
export async function listCustomThemes(trustId = "") {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "theme_view",
    p_trust_id: normalizedTrustId
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  const themes = Array.isArray(row?.theme_data) ? row.theme_data : [];

  return themes.map(mapCustomThemeRow);
}

export async function getCustomTheme(trustId = "", themeId = "") {
  const normalizedTrustId = String(trustId || "").trim();
  const normalizedThemeId = String(themeId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!normalizedThemeId) throw new Error("Theme id is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "theme_view",
    p_trust_id: normalizedTrustId,
    p_theme_id: normalizedThemeId
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.theme_data) throw new Error("Theme not found");

  return mapCustomThemeRow(row.theme_data);
}

// Update only succeeds for a theme this trust owns — the RPC checks
// ownership itself (p_trust_id vs the theme's trust_id) and errors out for
// someone else's theme rather than silently no-op'ing.
export async function updateCustomTheme(trustId = "", themeId = "", payload = {}) {
  const normalizedTrustId = String(trustId || "").trim();
  const normalizedThemeId = String(themeId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!normalizedThemeId) throw new Error("Theme id is required");
  if (!String(payload.name || "").trim()) throw new Error("Theme name is required");

  const { data, error } = await supabaseAdmin.rpc("manage_user_panel_by_trust_details", {
    p_action: "theme_update",
    p_trust_id: normalizedTrustId,
    p_theme_id: normalizedThemeId,
    ...buildCustomThemeRpcPayload(payload)
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.theme_data) throw new Error("Unable to update theme");

  return mapCustomThemeRow(row.theme_data);
}
