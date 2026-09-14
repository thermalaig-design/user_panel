import { getAuthHeaders } from "./authHeaders";
import { getTrustsCacheKey } from "./trustService";
import { invalidateCache } from "../utils/responseCache";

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

  const res = await fetch(`${API_BASE_URL}/trusts/${encodeURIComponent(normalizedTrustId)}/theme`, {
    method: "PATCH",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ template_id: normalizedTemplateId })
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Failed to apply theme");
  }

  const rawTrust = typeof window !== "undefined" ? window.localStorage.getItem("selectedTrust") : "";
  const trust = rawTrust ? safeParse(rawTrust, null) : null;
  const updatedTrust = { ...(trust || {}), ...(payload.data || {}), id: normalizedTrustId, template_id: normalizedTemplateId };
  if (typeof window !== "undefined") {
    window.localStorage.setItem("selectedTrust", JSON.stringify(updatedTrust));
    window.localStorage.setItem("trustId", normalizedTrustId);
  }
  invalidateCache(getTrustsCacheKey("", normalizedTrustId));
  invalidateCache("trusts:list:");

  return { success: true, data: updatedTrust };
}
