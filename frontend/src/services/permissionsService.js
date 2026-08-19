import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function readPayload(res, fallbackMessage) {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.message || fallbackMessage);
  }
  return payload;
}

export async function fetchMyPermissions() {
  const res = await fetch(`${API_BASE_URL}/permissions/me`, { headers: getAuthHeaders() });
  const payload = await readPayload(res, "Failed to load permissions");
  return payload.permissions || {};
}
