import { Check, Lock, Shield, Trash2 } from "lucide-react";
import PermissionMatrix, { PERMISSION_ACTIONS } from "./PermissionMatrix";

function CollaboratorEditor({
  mode,
  form,
  onFieldChange,
  onPickMember,
  modules,
  modulesLoading,
  eligibleLoading,
  eligibleCount,
  memberHasNoName = false,
  canCreate = true,
  permissions,
  onTogglePermission,
  onToggleColumn,
  readOnly = false,
  saving,
  deleting,
  error,
  onSave,
  onDelete
}) {
  const isCreate = mode === "create";
  const busy = saving || deleting;
  const locked = busy || readOnly;

  const total = modules.length;
  const fullCount = modules.filter((m) => PERMISSION_ACTIONS.every(({ key }) => permissions[m.id]?.[key])).length;
  const anyCount = modules.filter((m) => PERMISSION_ACTIONS.some(({ key }) => permissions[m.id]?.[key])).length;
  const isFull = total > 0 && fullCount === total;
  const displayName = form.name || (isCreate ? "New Collaborator" : "Collaborator");
  const initial = (displayName.trim()[0] || "C").toUpperCase();

  return (
    <section className="collab-editor">
      <div className="collab-card">
        <div className="collab-card-head">
          <div className="collab-profile">
            <span className="collab-avatar collab-avatar-lg">{initial}</span>
            <div className="collab-profile-copy">
              <h3>
                {displayName}
                {readOnly ? (
                  <span className="collab-badge">
                    <Shield size={11} /> Superuser
                  </span>
                ) : null}
              </h3>
              <small>{isCreate ? "New collaborator" : "Collaborator details"}</small>
            </div>
          </div>
          {!isCreate && !readOnly ? (
            <button type="button" className="collab-btn danger ghost" onClick={onDelete} disabled={busy}>
              <Trash2 size={15} /> Delete
            </button>
          ) : null}
        </div>

        {isCreate ? (
          <div className="collab-member-pick">
            <span className="collab-field-label">Select Member *</span>
            <div className="collab-member-row">
              <button
                type="button"
                className="collab-member-select"
                onClick={onPickMember}
                disabled={busy || eligibleLoading || eligibleCount === 0}
              >
                {form.memberId ? form.name : eligibleLoading ? "Loading members…" : "Select a member"}
              </button>
              <button type="button" className={`collab-btn primary${form.memberId ? "" : " collab-awaiting-member"}`} onClick={onSave} disabled={busy || !canCreate}>
                {saving ? "Saving…" : "Create Collaborator"}
              </button>
            </div>
            {!eligibleLoading && eligibleCount === 0 ? (
              <small>No eligible members available for this app.</small>
            ) : null}
          </div>
        ) : null}

        {readOnly ? (
          <p className="collab-helper">
            <Lock size={13} /> Superuser access is managed by the system and can't be changed here.
          </p>
        ) : null}

        {!isCreate || form.memberId ? (
        <div className="collab-fields">
          <label>
            <span>Name *</span>
            <input
              type="text"
              value={form.name}
              onChange={(e) => onFieldChange("name", e.target.value)}
              placeholder="Enter name"
              required
              disabled={locked}
            />
            {isCreate && memberHasNoName && !form.name.trim() ? (
              <small className="collab-field-helper">This member has no name. Please enter a name to continue.</small>
            ) : null}
          </label>
          <label>
            <span>Email <em>· optional</em></span>
            <input type="email" placeholder="name@example.com" value={form.email} onChange={(e) => onFieldChange("email", e.target.value)} disabled={locked} />
          </label>
          <label>
            <span>Mobile no.</span>
            <div className={`collab-phone${locked ? " is-disabled" : ""}`}>
              {String(form.mobile || "").startsWith("+") ? null : <b>+91</b>}
              <input value={form.mobile} onChange={(e) => onFieldChange("mobile", e.target.value)} readOnly={isCreate} disabled={locked} />
            </div>
          </label>
        </div>
        ) : null}
      </div>

      <div className={`collab-card${isCreate && !form.memberId ? " collab-awaiting-member" : ""}`}>
        <div className="collab-card-head">
          <div>
            <h3>Permissions</h3>
            <small className="collab-sub">What this person can do in each part of the app</small>
          </div>
          {total > 0 ? (
            <span className={`collab-pill${isFull ? " full" : ""}`}>
              {isFull ? <Check size={13} /> : null}
              {isFull ? `Full access · ${fullCount} of ${total} features` : `${anyCount} of ${total} features`}
            </span>
          ) : null}
        </div>
        <PermissionMatrix
          modules={modules}
          loading={modulesLoading}
          permissions={permissions}
          disabled={locked}
          hideSelectAll={readOnly}
          onToggle={onTogglePermission}
          onToggleColumn={onToggleColumn}
        />
      </div>

      {error ? <p className="collab-error">{error}</p> : null}

      {!readOnly && !isCreate ? (
        <div className="collab-save-bar">
          <button type="button" className="collab-btn primary" onClick={onSave} disabled={busy}>
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export default CollaboratorEditor;
