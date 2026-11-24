import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function readPayload(res, fallbackMessage) {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.message || fallbackMessage);
  }
  return payload;
}

export async function fetchModuleFlags(trustId) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) return {};
  const res = await fetch(`${API_BASE_URL}/module-flags/me?trustId=${encodeURIComponent(cleanTrustId)}`, {
    headers: getAuthHeaders()
  });
  const payload = await readPayload(res, "Failed to load module flags");
  return payload.flags || {};
}
