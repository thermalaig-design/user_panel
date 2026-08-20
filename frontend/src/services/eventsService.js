import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function normalizeEvent(row = {}) {
  const normalizedStatus = String(row.status || "active").trim().toLowerCase();
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    type: String(row.type || "general").trim().toLowerCase() === "vip" ? "vip" : "general",
    title: row.title || "",
    description: row.description || "",
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    location: row.location || "",
    startEventDate: row.startEventDate || row.starteventdate || null,
    startTime: row.startTime || row.starttime || null,
    endTime: row.endTime || row.endtime || null,
    endEventDate: row.endEventDate || row.endeventdate || null,
    status: normalizedStatus === "inactive" ? "paused" : normalizedStatus,
    created_by: row.created_by || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
    size: Number.isFinite(Number(row.size)) ? Number(row.size) : null
  };
}

async function readPayload(res, fallbackMessage) {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.message || fallbackMessage);
  }
  return payload;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Unable to read selected image."));
    reader.readAsDataURL(file);
  });
}

export async function fetchEventsByTrust(trustId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);

  const key = `events:list:${trustId}:${userId}`;
  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/events?${params.toString()}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch events");
    },
    15000
  );

  return {
    data: (payload.data || []).map(normalizeEvent),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true },
    error: null
  };
}

export async function fetchEventById(trustId, eventId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);

  const query = params.toString() ? `?${params.toString()}` : "";
  const key = `events:item:${trustId}:${eventId}:${userId}`;
  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/events/${eventId}${query}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch event details");
    },
    15000
  );

  return { data: payload.data ? normalizeEvent(payload.data) : null, error: null };
}

export async function uploadEventAttachment(file, { trustId = "", eventId = "" } = {}) {
  const attachment = {
    name: file?.name || "Attachment",
    value: await fileToDataUrl(file)
  };

  const res = await fetch(`${API_BASE_URL}/events/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, eventId, attachment })
  });

  const payload = await readPayload(res, "Failed to upload event attachment");
  return { data: payload.data || null, error: null };
}

export async function createEvent(payload = {}) {
  const res = await fetch(`${API_BASE_URL}/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(payload)
  });

  const parsed = await readPayload(res, "Failed to create event");
  invalidateCache("events:");
  return { data: parsed.data ? normalizeEvent(parsed.data) : null, error: null };
}

export async function updateEvent(eventId, payload = {}, trustId = "") {
  const res = await fetch(`${API_BASE_URL}/events/${eventId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(payload)
  });

  const parsed = await readPayload(res, "Failed to update event");
  invalidateCache("events:");
  if (trustId) invalidateCache(`events:item:${trustId}:${eventId}`);
  return { data: parsed.data ? normalizeEvent(parsed.data) : null, error: null };
}

export async function updateEventStatus(eventId, payload = {}, trustId = "") {
  const res = await fetch(`${API_BASE_URL}/events/${eventId}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(payload)
  });

  const parsed = await readPayload(res, "Failed to update event status");
  invalidateCache("events:");
  if (trustId) invalidateCache(`events:item:${trustId}:${eventId}`);
  return { data: parsed.data ? normalizeEvent(parsed.data) : null, error: null };
}

export async function deleteEvent(eventId, trustId = "", userId = "") {
  const res = await fetch(`${API_BASE_URL}/events/${eventId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId })
  });

  await readPayload(res, "Failed to delete event");
  invalidateCache("events:");
  if (trustId) invalidateCache(`events:item:${trustId}:${eventId}`);
  return { error: null };
}
