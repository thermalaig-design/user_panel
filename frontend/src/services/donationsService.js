import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function normalizeDonation(row = {}) {
  return {
    id: row.id || null,
    trust_id: row.trust_id || null,
    name: row.name || "",
    description: row.description || "",
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    amount: row.amount ?? null,
    amount_type: row.amount_type || "",
    status: row.status || "active",
    type: row.type || "",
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

export async function fetchDonationsByTrust({ trustId, userId = "", search = "", sortBy = "date_latest", status = "all" }) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  if (search) params.set("search", search);
  if (sortBy) params.set("sortBy", sortBy);
  if (status) params.set("status", status);

  const key = `donations:list:${trustId}:${userId}:${search}:${sortBy}:${status}`;
  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/donations?${params.toString()}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch donations");
    },
    15000
  );

  return {
    data: (payload.data || []).map(normalizeDonation),
    permissions: payload.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true }
  };
}

export async function fetchDonationById(trustId, donationId, userId = "") {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";
  const key = `donations:detail:${trustId}:${donationId}:${userId}`;

  const payload = await cachedQuery(
    key,
    async () => {
      const res = await fetch(`${API_BASE_URL}/donations/${donationId}${query}`, { headers: getAuthHeaders() });
      return readPayload(res, "Failed to fetch donation details");
    },
    15000
  );

  return payload.data ? normalizeDonation(payload.data) : null;
}

export async function createDonationEntry({ trustId, userId, name, description, amount, amount_type, status, type, attachments }) {
  const res = await fetch(`${API_BASE_URL}/donations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, name, description, amount, amount_type, status, type, attachments })
  });

  const payload = await readPayload(res, "Failed to create donation");
  invalidateCache(`donations:list:${trustId}:`);
  invalidateCache(`donations:detail:${trustId}:`);
  return normalizeDonation(payload.data);
}

export async function updateDonationEntry(donationId, { trustId, userId, name, description, amount, amount_type, status, type, attachments }) {
  const res = await fetch(`${API_BASE_URL}/donations/${donationId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId, name, description, amount, amount_type, status, type, attachments })
  });

  const payload = await readPayload(res, "Failed to update donation");
  invalidateCache(`donations:list:${trustId}:`);
  invalidateCache(`donations:detail:${trustId}:`);
  return normalizeDonation(payload.data);
}

export async function deleteDonationEntry(donationId, { trustId, userId }) {
  const res = await fetch(`${API_BASE_URL}/donations/${donationId}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, userId })
  });

  await readPayload(res, "Failed to delete donation");
  invalidateCache(`donations:list:${trustId}:`);
  invalidateCache(`donations:detail:${trustId}:`);
}
