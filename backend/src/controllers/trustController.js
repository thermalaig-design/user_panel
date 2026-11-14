import {
  getTrusts,
  updateTrustFeatureFlags,
  updateTrustPanelDetails as updateTrustPanelDetailsService,
  updateTrustPrivacyPolicy as updateTrustPrivacyPolicyService,
  updateTrustTemplate,
  updateTrustTermsAndConditions as updateTrustTermsAndConditionsService,
  viewTrustPanelDetails
} from "../services/trustService.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";

export async function fetchTrusts(req, res) {
  try {
    const search = (req.query.search || "").trim();
    const trustId = (req.query.trustId || "").trim();
    const userId = (req.query.userId || "").trim();
    const identifier = (req.query.identifier || req.query.loginIdentifier || "").trim();
    const trusts = await getTrusts(search, trustId, userId, identifier);

    return res.status(200).json({ success: true, data: trusts });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateTrustTheme(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const templateId = String(req.body?.template_id || req.body?.templateId || "").trim();
    if (!templateId) {
      return res.status(400).json({ success: false, message: "Template id is required" });
    }
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const trust = await updateTrustTemplate(trustId, templateId);
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function getTrustPanelDetails(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const trust = await viewTrustPanelDetails(trustId);
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

function pickOptionalString(body, keys = []) {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(body || {}, key)) {
      return String(body?.[key] ?? "").trim();
    }
  }
  return undefined;
}

function isValidOptionalUrl(value) {
  if (value === undefined || value === "") return true;
  return /^https?:\/\//i.test(value);
}

function normalizeAppVisibility(value) {
  if (value === undefined || value === null || String(value).trim() === "") return undefined;
  return String(value).trim().toLowerCase();
}

export async function updateTrustAppVisibility(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const appVisibility = normalizeAppVisibility(req.body?.app_visibility ?? req.body?.appVisibility);

    if (!appVisibility || !["public", "private"].includes(appVisibility)) {
      return res.status(400).json({ success: false, message: "App visibility must be public or private" });
    }
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const currentTrust = await viewTrustPanelDetails(trustId);
    const trust = await updateTrustPanelDetailsService(trustId, {
      name: currentTrust.name,
      iconUrl: currentTrust.icon_url,
      instagramLink: currentTrust.instagram_link,
      facebookLink: currentTrust.facebook_link,
      whatsappLink: currentTrust.whatsapp_link,
      linkedinLink: currentTrust.linkedin_link,
      youtubeUrl: currentTrust.youtube_url,
      appVisibility
    });
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateTrustPanelDetails(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const name = String(req.body?.name ?? req.body?.p_name ?? "").trim();
    const iconUrl = String(req.body?.icon_url ?? req.body?.iconUrl ?? req.body?.p_icon_url ?? "").trim();
    const iconDataUrl = String(req.body?.icon_data_url ?? req.body?.iconDataUrl ?? "").trim();
    const iconFileName = String(req.body?.icon_file_name ?? req.body?.iconFileName ?? "").trim();
    const instagramLink = pickOptionalString(req.body, ["instagram_link", "instagramLink", "p_instagram_link"]);
    const facebookLink = pickOptionalString(req.body, ["facebook_link", "facebookLink", "p_facebook_link"]);
    const whatsappLink = pickOptionalString(req.body, ["whatsapp_link", "whatsappLink", "p_whatsapp_link"]);
    const linkedinLink = pickOptionalString(req.body, ["linkedin_link", "linkedinLink", "p_linkedin_link"]);
    const youtubeUrl = pickOptionalString(req.body, ["youtube_url", "youtubeUrl", "p_youtube_url"]);
    const appVisibility = normalizeAppVisibility(req.body?.app_visibility ?? req.body?.appVisibility ?? req.body?.p_app_visibility);

    if (!name) {
      return res.status(400).json({ success: false, message: "Trust name is required" });
    }
    if (appVisibility !== undefined && !["public", "private"].includes(appVisibility)) {
      return res.status(400).json({ success: false, message: "App visibility must be public or private" });
    }
    if (iconUrl && !/^https?:\/\//i.test(iconUrl)) {
      return res.status(400).json({ success: false, message: "Logo URL must start with http:// or https://" });
    }
    const linkFields = [
      ["Instagram link", instagramLink],
      ["Facebook link", facebookLink],
      ["WhatsApp link", whatsappLink],
      ["LinkedIn link", linkedinLink],
      ["YouTube URL", youtubeUrl]
    ];
    const invalidLink = linkFields.find(([, value]) => !isValidOptionalUrl(value));
    if (invalidLink) {
      return res.status(400).json({ success: false, message: `${invalidLink[0]} must start with http:// or https://` });
    }
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const trust = await updateTrustPanelDetailsService(trustId, {
      name,
      iconUrl,
      iconDataUrl,
      iconFileName,
      instagramLink,
      facebookLink,
      whatsappLink,
      linkedinLink,
      youtubeUrl,
      appVisibility
    });
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateTrustTermsAndConditions(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const termsAndConditions = String(req.body?.terms_and_conditions ?? req.body?.termsAndConditions ?? "");
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const trust = await updateTrustTermsAndConditionsService(trustId, termsAndConditions);
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateTrustPrivacyPolicy(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const privacyPolicy = String(req.body?.privacy_policy ?? req.body?.privacyPolicy ?? "");
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const trust = await updateTrustPrivacyPolicyService(trustId, privacyPolicy);
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateTrustFeatures(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const features = Array.isArray(req.body?.features) ? req.body.features : [];

    if (features.length === 0) {
      return res.status(400).json({ success: false, message: "At least one feature update is required" });
    }
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const trust = await updateTrustFeatureFlags(trustId, features);
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
