import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
const CONTACT_TRUST_REQUEST_TIMEOUT_MS = 12000;

function normalizeContact(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    facility_name: row.facility_name || "",
    contact_number: row.contact_number || "",
    email_id: row.email_id || "",
    contact_person: row.contact_person || "",
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

async function readPayload(res, fallbackMessage) {
  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(payload.message || fallbackMessage);
  }

  return payload;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = CONTACT_TRUST_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || CONTACT_TRUST_REQUEST_TIMEOUT_MS));

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Request timed out while loading contact details. Please try again.");
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchContactTrust(trustId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";
  const key = `contact-trust:list:${trustId}:${userId}`;
  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetchWithTimeout(`${API_BASE_URL}/contact-trust${query}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch contact details");
    },
    15000
  );

  return {
    data: (payload.data || []).map(normalizeContact),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function createContactTrust({ trustId, userId, facilityName, contactNumber, emailId, contactPerson }) {
  const res = await fetch(`${API_BASE_URL}/contact-trust`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      trustId,
      userId,
      facilityName,
      contactNumber,
      emailId,
      contactPerson
    })
  });
  const payload = await readPayload(res, "Failed to create contact");
  invalidateCache(`contact-trust:list:${trustId}:`);

  return normalizeContact(payload.data);
}

export async function updateContactTrust(id, { trustId, userId, facilityName, contactNumber, emailId, contactPerson }) {
  const res = await fetch(`${API_BASE_URL}/contact-trust/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({
      trustId,
      userId,
      facilityName,
      contactNumber,
      emailId,
      contactPerson
    })
  });
  const payload = await readPayload(res, "Failed to update contact");
  invalidateCache(`contact-trust:list:${trustId}:`);

  return normalizeContact(payload.data);
}

export async function deleteContactTrust(id, trustId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";

  const res = await fetch(`${API_BASE_URL}/contact-trust/${id}${query}`, {
    method: "DELETE",
    headers: getAuthHeaders()
  });
  await readPayload(res, "Failed to delete contact");
  invalidateCache(`contact-trust:list:${trustId}:`);
}
