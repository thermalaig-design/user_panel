// Service layer for the Collaborators page. All RPC work
// (manage_user_panel_by_trust_details / get_members_by_trust_id) happens in the
// backend /api/collaborators routes; the UI only talks to these functions.
//
// Normalized shapes returned by the API:
//   Collaborator   { id, memberId, name, email, mobile, isSuperuser, permissions }
//   Feature        { id, label }                      (enabled features only)
//   Permissions    { [featureId]: { view, add, edit, delete } }
//   EligibleMember { memberId, name, email, mobile }

import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function request(path, { method = "GET", trustId, body } = {}) {
  const query = method === "GET" || method === "DELETE" ? `?trustId=${encodeURIComponent(trustId)}` : "";
  const res = await fetch(`${API_BASE_URL}/collaborators${path}${query}`, {
    method,
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: body ? JSON.stringify({ ...body, trustId }) : undefined
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new Error(payload.message || "Something went wrong. Please try again.");
  }
  return payload.data;
}

/** @returns {Promise<{ collaborators: Collaborator[], features: Feature[] }>} */
export async function fetchCollaborators(trustId) {
  const data = await request("", { trustId });
  return { collaborators: data?.collaborators ?? [], features: data?.features ?? [] };
}

/** Members of the selected app/trust that can still become collaborators. */
export async function fetchEligibleMembers(trustId) {
  const data = await request("/eligible-members", { trustId });
  return Array.isArray(data) ? data : [];
}

/** payload: { memberId, name, email, mobile, permissions } -> { collaborators, features, createdId } */
export async function createCollaborator(trustId, payload) {
  return request("", { method: "POST", trustId, body: payload });
}

/** payload: { collaboratorId, details?, permissions? } -> refreshed { collaborators, features } */
export async function updateCollaborator(trustId, payload) {
  const { collaboratorId, ...body } = payload;
  return request(`/${encodeURIComponent(collaboratorId)}`, { method: "PATCH", trustId, body });
}

/** -> refreshed { collaborators, features } */
export async function deleteCollaborator(trustId, userId) {
  return request(`/${encodeURIComponent(userId)}`, { method: "DELETE", trustId });
}
