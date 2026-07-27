import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

const safeParse = (value, fallback) => {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

export async function fetchTemplates() {
  const res = await fetch(`${API_BASE_URL}/themes`, { headers: getAuthHeaders() });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || "Failed to fetch themes");
  return payload.data || [];
}

export async function assignTemplateToTrust(trustId, templateId) {
  const normalizedTrustId = String(trustId || "").trim();
  const normalizedTemplateId = String(templateId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!normalizedTemplateId) throw new Error("Template id is required");

  const rawTrust = typeof window !== "undefined" ? window.localStorage.getItem("selectedTrust") : "";
  const trust = rawTrust ? safeParse(rawTrust, null) : null;
  if (!trust || String(trust?.id || "") !== normalizedTrustId) {
    throw new Error("Trust not found");
  }

  const updatedTrust = { ...trust, template_id: normalizedTemplateId };
  if (typeof window !== "undefined") {
    window.localStorage.setItem("selectedTrust", JSON.stringify(updatedTrust));
    window.localStorage.setItem("trustId", normalizedTrustId);
  }

  return { success: true, data: updatedTrust };
}
