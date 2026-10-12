import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

export function getTrustsCacheKey(search = "", trustId = "", userId = "", identifier = "") {
  return `trusts:list:${search}:${trustId}:${userId}:${identifier}`;
}

export async function fetchTrusts(search = "", trustId = "", userId = "", identifier = "") {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  if (identifier) params.set("identifier", identifier);
  const query = params.toString() ? `?${params.toString()}` : "";
  const payload = await cachedQuery(
    getTrustsCacheKey(search, trustId, userId, identifier),
    async () => {
      const res = await fetch(`${API_BASE_URL}/trusts${query}`);
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.message || "Failed to fetch trusts");
      }
      return res.json();
    },
    30000
  );
  return payload.data || [];
}

export async function fetchTrustDetails(trustId) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) {
    throw new Error("Trust id is required");
  }

  try {
    const trusts = await fetchTrusts("", normalizedTrustId);
    const found = trusts.find((item) => String(item?.id || "") === normalizedTrustId);
    if (found) return found;
  } catch {
    // fall through to local storage fallback
  }

  const raw = typeof window !== "undefined" ? window.localStorage.getItem("selectedTrust") : "";
  if (!raw) throw new Error("Unable to load trust details");

  const parsed = JSON.parse(raw);
  if (String(parsed?.id || "") !== normalizedTrustId) {
    throw new Error("Unable to load trust details");
  }

  return parsed;
}

function safeParse(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function normalizeTrustPanelFeature(feature = {}) {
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

function normalizeTrustPanelDetails(item = {}, fallbackTrustId = "") {
  return {
    id: item.id ?? item.trust_id ?? fallbackTrustId,
    name: item.name ?? item.trust_name ?? "",
    subscription_type: item.subscription_type ?? item.subscriptionType ?? null,
    icon_url: item.icon_url ?? item.iconUrl ?? item.logo_url ?? "",
    app_visibility: item.app_visibility ?? item.appVisibility ?? "public",
    web_app_url: item.web_app_url ?? item.webAppUrl ?? "",
    instagram_link: item.instagram_link ?? item.instagramLink ?? "",
    facebook_link: item.facebook_link ?? item.facebookLink ?? "",
    whatsapp_link: item.whatsapp_link ?? item.whatsappLink ?? "",
    linkedin_link: item.linkedin_link ?? item.linkedinLink ?? "",
    youtube_url: item.youtube_url ?? item.youtubeUrl ?? "",
    terms_and_conditions: item.terms_and_conditions ?? item.termsAndConditions ?? "",
    privacy_policy: item.privacy_policy ?? item.privacyPolicy ?? "",
    features: Array.isArray(item.features) ? item.features.map(normalizeTrustPanelFeature) : []
  };
}

function updateStoredSelectedTrust(trustId, updates = {}) {
  if (typeof window === "undefined") return;

  const normalizedTrustId = String(trustId || "").trim();
  const rawTrust = window.localStorage.getItem("selectedTrust");
  const currentTrust = rawTrust ? safeParse(rawTrust, null) : null;
  const updatedTrust = {
    ...(currentTrust || {}),
    ...updates,
    id: updates.id || currentTrust?.id || normalizedTrustId
  };

  if (updatedTrust.id) {
    window.localStorage.setItem("selectedTrust", JSON.stringify(updatedTrust));
    window.localStorage.setItem("trustId", String(updatedTrust.id));
  }
}

export async function fetchTrustPanelDetails(trustId) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const res = await fetch(`${API_BASE_URL}/trusts/${encodeURIComponent(normalizedTrustId)}/panel-details`, {
    headers: getAuthHeaders()
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Failed to fetch trust details");
  }

  const trust = normalizeTrustPanelDetails(payload.data, normalizedTrustId);
  updateStoredSelectedTrust(normalizedTrustId, trust);
  return trust;
}

export async function updateTrustPanelDetails(trustId, {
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
} = {}) {
  const normalizedTrustId = String(trustId || "").trim();
  const normalizedName = String(name || "").trim();
  const normalizedIconUrl = String(iconUrl || "").trim();
  const normalizedIconDataUrl = String(iconDataUrl || "").trim();
  const normalizedIconFileName = String(iconFileName || "").trim();
  const normalizedInstagramLink = String(instagramLink || "").trim();
  const normalizedFacebookLink = String(facebookLink || "").trim();
  const normalizedWhatsappLink = String(whatsappLink || "").trim();
  const normalizedLinkedinLink = String(linkedinLink || "").trim();
  const normalizedYoutubeUrl = String(youtubeUrl || "").trim();
  const normalizedAppVisibility = String(appVisibility || "").trim();

  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!normalizedName) throw new Error("Trust name is required");

  const res = await fetch(`${API_BASE_URL}/trusts/${encodeURIComponent(normalizedTrustId)}/panel-details`, {
    method: "PATCH",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      name: normalizedName,
      icon_url: normalizedIconUrl,
      instagram_link: normalizedInstagramLink,
      facebook_link: normalizedFacebookLink,
      whatsapp_link: normalizedWhatsappLink,
      linkedin_link: normalizedLinkedinLink,
      youtube_url: normalizedYoutubeUrl,
      ...(normalizedAppVisibility ? { app_visibility: normalizedAppVisibility } : {}),
      ...(normalizedIconDataUrl ? { icon_data_url: normalizedIconDataUrl } : {}),
      ...(normalizedIconFileName ? { icon_file_name: normalizedIconFileName } : {})
    })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Failed to update trust details");
  }

  const trust = normalizeTrustPanelDetails(payload.data, normalizedTrustId);
  updateStoredSelectedTrust(normalizedTrustId, trust);
  invalidateCache(getTrustsCacheKey("", normalizedTrustId));
  invalidateCache("trusts:list:");
  return trust;
}

export async function updateTrustFeatures(trustId, features) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error("At least one feature update is required");
  }

  const res = await fetch(`${API_BASE_URL}/trusts/${encodeURIComponent(normalizedTrustId)}/features`, {
    method: "PATCH",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ features })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Failed to update feature");
  }

  return normalizeTrustPanelDetails(payload.data, normalizedTrustId);
}

export async function updateTrustTermsAndConditions(trustId, termsAndConditions) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const res = await fetch(`${API_BASE_URL}/trusts/${encodeURIComponent(normalizedTrustId)}/terms-and-conditions`, {
    method: "PATCH",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ terms_and_conditions: String(termsAndConditions || "") })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Failed to update terms and conditions");
  }

  const trust = normalizeTrustPanelDetails(payload.data, normalizedTrustId);
  updateStoredSelectedTrust(normalizedTrustId, trust);
  invalidateCache(getTrustsCacheKey("", normalizedTrustId));
  invalidateCache("trusts:list:");
  return trust;
}

export async function updateTrustPrivacyPolicy(trustId, privacyPolicy) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");

  const res = await fetch(`${API_BASE_URL}/trusts/${encodeURIComponent(normalizedTrustId)}/privacy-policy`, {
    method: "PATCH",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ privacy_policy: String(privacyPolicy || "") })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Failed to update privacy policy");
  }

  const trust = normalizeTrustPanelDetails(payload.data, normalizedTrustId);
  updateStoredSelectedTrust(normalizedTrustId, trust);
  invalidateCache(getTrustsCacheKey("", normalizedTrustId));
  invalidateCache("trusts:list:");
  return trust;
}

export async function updateTrustAppVisibility(trustId, appVisibility) {
  const normalizedTrustId = String(trustId || "").trim();
  const normalizedAppVisibility = String(appVisibility || "").trim();

  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!["public", "private"].includes(normalizedAppVisibility)) {
    throw new Error("App visibility must be public or private");
  }

  const res = await fetch(`${API_BASE_URL}/trusts/${encodeURIComponent(normalizedTrustId)}/app-visibility`, {
    method: "PATCH",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ app_visibility: normalizedAppVisibility })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Failed to update app privacy");
  }

  const trust = normalizeTrustPanelDetails(payload.data, normalizedTrustId);
  updateStoredSelectedTrust(normalizedTrustId, trust);
  invalidateCache(getTrustsCacheKey("", normalizedTrustId));
  invalidateCache("trusts:list:");
  if (typeof window !== "undefined") {
    // Lets other toggles on screen (sidebar, Setting page) stay in sync.
    window.dispatchEvent(new CustomEvent("app-visibility-changed", { detail: { isPublic: normalizedAppVisibility === "public" } }));
  }
  return trust;
}
