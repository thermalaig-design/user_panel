import { supabaseAdmin } from "../supabaseAdmin.js";

const RPC = "manage_user_panel_by_trust_details";

const str = (v) => String(v ?? "").trim();
const bool = (v) => v === true || v === "true" || v === 1;

export class CollaboratorError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// Raw database errors never reach the UI; known cases get a friendly message.
function friendly(error, fallback) {
  const msg = String(error?.message || "").toLowerCase();
  if (msg.includes("superuser") && msg.includes("delete")) return new CollaboratorError("Superuser cannot be deleted.", 403);
  if (msg.includes("superuser")) return new CollaboratorError("Superuser cannot be edited.", 403);
  if (msg.includes("already") || msg.includes("duplicate")) return new CollaboratorError("This member is already registered.", 409);
  if (msg.includes("member") && (msg.includes("not found") || msg.includes("invalid"))) {
    return new CollaboratorError("Selected member is not available for this app.", 400);
  }
  console.error("[collaborators]", error?.message);
  return new CollaboratorError(fallback, 500);
}

function normalizeFeature(f = {}) {
  // The RPC already resolves the visible name; the id is only a key/payload value, never a label.
  return { id: str(f.features_id), label: str(f.name) || "Unnamed feature" };
}

function normalizePermission(p = {}) {
  return {
    view: bool(p.can_view ?? p.view),
    add: bool(p.can_add ?? p.add),
    edit: bool(p.can_edit ?? p.edit),
    delete: bool(p.can_delete ?? p.delete)
  };
}

function normalizeCollaborator(c = {}, features = []) {
  const byFeature = {};
  const list = Array.isArray(c.permissions) ? c.permissions : Array.isArray(c.user_roles) ? c.user_roles : [];
  list.forEach((p) => {
    const fid = str(p.feature_id);
    if (fid) byFeature[fid] = normalizePermission(p);
  });
  // Every enabled feature gets an entry; missing ones default to all-false.
  const permissions = {};
  features.forEach((f) => {
    permissions[f.id] = byFeature[f.id] || normalizePermission({});
  });
  return {
    id: str(c.user_id ?? c.id),
    memberId: str(c.members_id ?? c.member_id),
    name: str(c.name ?? c.contact_name),
    email: str(c.email),
    mobile: str(c.mobile ?? c.phone ?? c.phone_no),
    isSuperuser: bool(c.is_superuser),
    permissions
  };
}

function normalizeView(data) {
  const row = Array.isArray(data) ? data[0] : data;
  const features = (Array.isArray(row?.features) ? row.features : []).map(normalizeFeature).filter((f) => f.id);
  const collaborators = (Array.isArray(row?.roles) ? row.roles : [])
    .map((c) => normalizeCollaborator(c, features))
    .filter((c) => c.id);
  return { collaborators, features };
}

// Built only from the RPC-returned feature list, so unrelated features are never submitted.
function toRpcPermissions(permissions = {}, features = []) {
  return features.map((f) => {
    const p = permissions?.[f.id] || {};
    return {
      feature_id: f.id,
      can_view: Boolean(p.view),
      can_add: Boolean(p.add),
      can_edit: Boolean(p.edit),
      can_delete: Boolean(p.delete)
    };
  });
}

async function callRpc(action, trustId, roles, fallback) {
  const args = { p_action: action, p_trust_id: trustId };
  if (roles) args.p_roles = roles;
  const { data, error } = await supabaseAdmin.rpc(RPC, args);
  if (error) throw friendly(error, fallback);
  return data;
}

export async function viewCollaborators(trustId) {
  const data = await callRpc("collaborators_view", trustId, null, "Could not load collaborators. Please try again.");
  return normalizeView(data);
}

export async function listEligibleMembers(trustId) {
  const { data, error } = await supabaseAdmin.rpc("get_members_by_trust_id", { trust_id_param: trustId });
  if (error) throw friendly(error, "Could not load members. Please try again.");
  const rows = Array.isArray(data) ? data : [];
  return rows
    .filter((m) => !bool(m.is_registered_user) && !bool(m.is_superuser))
    .map((m) => ({
      memberId: str(m.members_id),
      name: str(m.contact_name),
      email: str(m.email),
      mobile: str(m.phone_no ?? m.phone)
    }))
    .filter((m) => m.memberId);
}

export async function createCollaborator(trustId, p = {}) {
  const memberId = str(p.memberId);
  if (!memberId) throw new CollaboratorError("Select a member before creating a collaborator.");
  const eligible = await listEligibleMembers(trustId);
  if (!eligible.some((m) => m.memberId === memberId)) {
    throw new CollaboratorError("Selected member is not available for this app.");
  }
  // Only enabled features currently returned by the view are ever accepted.
  const current = await viewCollaborators(trustId);
  await callRpc(
    "collaborator_create",
    trustId,
    {
      members_id: memberId,
      name: str(p.name),
      email: str(p.email) || null,
      mobile: str(p.mobile),
      permissions: toRpcPermissions(p.permissions, current.features)
    },
    "Could not create collaborator. Please try again."
  );
  const view = await viewCollaborators(trustId);
  const created = view.collaborators.find((c) => c.memberId === memberId);
  return { ...view, createdId: created?.id || "" };
}

export async function updateCollaborator(trustId, p = {}) {
  const userId = str(p.collaboratorId);
  if (!userId) throw new CollaboratorError("Collaborator is required.");
  const current = await viewCollaborators(trustId);
  const target = current.collaborators.find((c) => c.id === userId);
  if (!target) throw new CollaboratorError("Collaborator not found.", 404);
  if (target.isSuperuser) throw new CollaboratorError("Superuser cannot be edited.", 403);

  if (p.details) {
    const roles = { user_id: userId, name: str(p.details.name), email: str(p.details.email) || null, mobile: str(p.details.mobile) };
    await callRpc("collaborator_update", trustId, roles, "Could not save changes. Please try again.");
  }
  if (p.permissions) {
    await callRpc(
      "collaborator_permissions",
      trustId,
      { user_id: userId, permissions: toRpcPermissions(p.permissions, current.features) },
      "Could not save permissions. Please try again."
    );
  }
  return viewCollaborators(trustId);
}

export async function deleteCollaborator(trustId, userId) {
  const id = str(userId);
  if (!id) throw new CollaboratorError("Collaborator is required.");
  const current = await viewCollaborators(trustId);
  const target = current.collaborators.find((c) => c.id === id);
  if (target?.isSuperuser) throw new CollaboratorError("Superuser cannot be deleted.", 403);
  await callRpc("collaborator_delete", trustId, { user_id: id }, "Could not delete this collaborator. Please try again.");
  return viewCollaborators(trustId);
}
