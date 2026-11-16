import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Menu, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../../components/layout/PageShell";
import {
  createCollaborator,
  deleteCollaborator,
  fetchCollaborators,
  fetchEligibleMembers,
  updateCollaborator
} from "../../../services/collaboratorsService";
import CollaboratorList from "./CollaboratorList";
import CollaboratorEditor from "./CollaboratorEditor";
import EligibleMemberPicker from "./EligibleMemberPicker";
import DeleteCollaboratorModal from "./DeleteCollaboratorModal";
import { PERMISSION_ACTIONS } from "./PermissionMatrix";
import { readableTextOn } from "../../../utils/loaderTheme";
import { useLoaderColor } from "../../../utils/useLoaderColor";
import "./CollaboratorsPage.css";

const EMPTY_FORM = { memberId: "", name: "", email: "", mobile: "" };

// Same source of truth as the rest of the app (the selected trust in localStorage).
function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    const fallbackId = String(localStorage.getItem("trustId") || "").trim();
    if (!raw) return { id: fallbackId, name: "" };
    const trust = JSON.parse(raw);
    return { id: String(trust?.id || fallbackId || "").trim(), name: trust?.name || "" };
  } catch {
    return { id: String(localStorage.getItem("trustId") || "").trim(), name: "" };
  }
}

function emptyPermission() {
  return { view: false, add: false, edit: false, delete: false };
}

// Keeps only the enabled features returned by the backend, every action a boolean.
function normalizePermissions(raw, featureIds) {
  const result = {};
  featureIds.forEach((id) => {
    const source = raw?.[id] || {};
    result[id] = {};
    PERMISSION_ACTIONS.forEach(({ key }) => {
      result[id][key] = Boolean(source[key]);
    });
  });
  return result;
}

function toForm(c = {}) {
  return {
    memberId: c.memberId || "",
    name: c.name || "",
    email: c.email || "",
    mobile: c.mobile || ""
  };
}

function CollaboratorsPage() {
  const navigate = useNavigate();
  const trust = useMemo(getSelectedTrust, []);
  const trustId = trust.id;
  // Selected app's applied theme colour (falls back to the global --primary).
  const themeColor = useLoaderColor();
  const themeVars = themeColor ? { "--primary": themeColor, "--on-primary": readableTextOn(themeColor) } : undefined;

  const [mode, setMode] = useState(null); // null | "create" | "edit"
  const [collaborators, setCollaborators] = useState([]);
  const [features, setFeatures] = useState([]);
  const [listLoading, setListLoading] = useState(Boolean(trustId));
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [permissions, setPermissions] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [listError, setListError] = useState("");

  const [pickerOpen, setPickerOpen] = useState(false);
  const [eligibleMembers, setEligibleMembers] = useState([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [eligibleError, setEligibleError] = useState("");

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const featureIds = useMemo(() => features.map((f) => f.id), [features]);
  const selected = useMemo(
    () => collaborators.find((c) => String(c.id) === String(selectedId)) || null,
    [collaborators, selectedId]
  );
  const readOnly = mode === "edit" && Boolean(selected?.isSuperuser);

  const openCollaborator = useCallback((item, featureList) => {
    const ids = (featureList || []).map((f) => f.id);
    setMode("edit");
    setSelectedId(item.id);
    setForm(toForm(item));
    setPermissions(normalizePermissions(item.permissions, ids));
    setError("");
  }, []);

  const resetEditor = useCallback(() => {
    setMode(null);
    setSelectedId("");
    setForm(EMPTY_FORM);
    setPermissions({});
    setError("");
  }, []);

  const applyView = useCallback(
    (view, preferredId) => {
      const rows = view?.collaborators || [];
      const feats = view?.features || [];
      setCollaborators(rows);
      setFeatures(feats);
      const target = rows.find((c) => String(c.id) === String(preferredId)) || rows[0];
      if (target) openCollaborator(target, feats);
      else resetEditor();
    },
    [openCollaborator, resetEditor]
  );

  const loadCollaborators = useCallback(async () => {
    if (!trustId) {
      setListLoading(false);
      return;
    }
    setListLoading(true);
    setListError("");
    try {
      applyView(await fetchCollaborators(trustId));
    } catch (err) {
      setCollaborators([]);
      setFeatures([]);
      setListError(err.message || "Could not load collaborators. Please try again.");
    } finally {
      setListLoading(false);
    }
  }, [trustId, applyView]);

  useEffect(() => {
    loadCollaborators();
  }, [loadCollaborators]);

  // Local filtering only - no request per keystroke.
  const filteredCollaborators = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return collaborators;
    return collaborators.filter((item) =>
      [item.name, item.email, item.mobile].some((value) => String(value || "").toLowerCase().includes(q))
    );
  }, [collaborators, search]);

  const handleSelect = (item) => {
    if (saving || deleting) return;
    setSuccess("");
    openCollaborator(item, features);
  };

  const loadEligibleMembers = async () => {
    setEligibleLoading(true);
    setEligibleError("");
    try {
      setEligibleMembers(await fetchEligibleMembers(trustId));
    } catch (err) {
      setEligibleMembers([]);
      setEligibleError(err.message || "Could not load members. Please try again.");
    } finally {
      setEligibleLoading(false);
    }
  };

  const handleNewUser = () => {
    if (saving || deleting || !trustId) return;
    setSuccess("");
    setMode("create");
    setSelectedId("");
    setForm(EMPTY_FORM);
    // New collaborators start with every permission on; untick to remove.
    const allOn = {};
    featureIds.forEach((id) => {
      allOn[id] = { view: true, add: true, edit: true, delete: true };
    });
    setPermissions(normalizePermissions(allOn, featureIds));
    setError("");
    loadEligibleMembers();
  };

  const handleMemberPicked = (member) => {
    setForm((prev) => ({
      ...prev,
      memberId: member.memberId,
      name: String(member.name || "").trim(),
      email: member.email || "",
      mobile: member.mobile || ""
    }));
    setPickerOpen(false);
    setError("");
  };

  const handleFieldChange = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  // Add/Edit/Delete imply View: turning one on turns View on; turning View off clears the rest.
  const applyAction = (current, action, checked) => {
    const next = { ...(current || emptyPermission()), [action]: checked };
    if (action !== "view" && checked) next.view = true;
    if (action === "view" && !checked) {
      next.add = false;
      next.edit = false;
      next.delete = false;
    }
    return next;
  };

  const handleTogglePermission = (featureId, action, checked) =>
    setPermissions((prev) => ({ ...prev, [featureId]: applyAction(prev[featureId], action, checked) }));

  const handleToggleColumn = (action, checked) =>
    setPermissions((prev) => {
      const next = { ...prev };
      featureIds.forEach((id) => {
        next[id] = applyAction(prev[id], action, checked);
      });
      return next;
    });

  const handleSave = async () => {
    if (saving || deleting || readOnly) return;
    if (mode === "create" && !form.memberId) {
      setError("Please select a member");
      return;
    }
    if (!form.name.trim()) {
      setError("Name is required");
      return;
    }
    setSaving(true);
    setError("");
    setSuccess("");
    const payloadPermissions = normalizePermissions(permissions, featureIds);
    try {
      if (mode === "create") {
        const view = await createCollaborator(trustId, {
          memberId: form.memberId,
          name: form.name.trim(),
          email: form.email.trim(),
          mobile: form.mobile.trim(),
          permissions: payloadPermissions
        });
        applyView(view, view?.createdId);
        setSuccess("Collaborator created.");
      } else if (mode === "edit" && selected) {
        const detailsChanged =
          form.name !== selected.name ||
          form.email !== selected.email ||
          form.mobile !== selected.mobile;
        const permsChanged = JSON.stringify(payloadPermissions) !== JSON.stringify(normalizePermissions(selected.permissions, featureIds));
        if (!detailsChanged && !permsChanged) {
          setSuccess("No changes to save.");
          return;
        }
        const view = await updateCollaborator(trustId, {
          collaboratorId: selected.id,
          details: detailsChanged
            ? { name: form.name, email: form.email, mobile: form.mobile }
            : undefined,
          permissions: permsChanged ? payloadPermissions : undefined
        });
        applyView(view, selected.id);
        setSuccess("Changes saved.");
      }
    } catch (err) {
      setError(err.message || "Could not save changes. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleting || !selected || selected.isSuperuser) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const view = await deleteCollaborator(trustId, selected.id);
      setDeleteOpen(false);
      applyView(view);
      setSuccess("Collaborator deleted.");
    } catch (err) {
      setDeleteError(err.message || "Could not delete this collaborator. Please try again.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PageShell
      title="Collaborators"
      headerContent={({ openMobileSidebar }) => (
        <div className="collab-shell-head module-page-header">
          <button type="button" className="module-page-back" onClick={() => navigate(-1)} aria-label="Go back">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Collaborators</h2>
            <p>{collaborators.length} {collaborators.length === 1 ? "user" : "users"} · manage who can access and change your app</p>
          </div>
          <button type="button" className="collab-btn primary collab-new-btn collab-new-desktop" onClick={handleNewUser} style={themeVars} disabled={saving || deleting || !trustId}>
            <Plus size={16} /> New user
          </button>
          <button type="button" className="collab-menu-btn" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="collab-page" style={themeVars}>
        <CollaboratorList
          collaborators={filteredCollaborators}
          loading={listLoading}
          search={search}
          onSearchChange={setSearch}
          selectedId={selectedId}
          onSelect={handleSelect}
          onNewUser={handleNewUser}
          newUserDisabled={saving || deleting || !trustId}
          themeStyle={themeVars}
        />

        <div className="collab-main">
          {!trustId ? <p className="collab-empty collab-placeholder">Please select an app to manage collaborators.</p> : null}
          {listError ? <p className="collab-error">{listError}</p> : null}
          {trustId && mode ? (
            <div className="collab-editor-wrap">
              <CollaboratorEditor
                mode={mode}
                form={form}
                onFieldChange={handleFieldChange}
                onPickMember={() => setPickerOpen(true)}
                modules={features}
                modulesLoading={listLoading}
                eligibleLoading={eligibleLoading}
                eligibleCount={eligibleMembers.length}
                memberHasNoName={Boolean(form.memberId) && !String(eligibleMembers.find((m) => m.memberId === form.memberId)?.name || "").trim()}
                canCreate={Boolean(form.memberId) && Boolean(form.name.trim()) && !saving}
                permissions={permissions}
                onTogglePermission={handleTogglePermission}
                onToggleColumn={handleToggleColumn}
                readOnly={readOnly}
                saving={saving}
                deleting={deleting}
                error={error}
                onSave={handleSave}
                onDelete={() => {
                  setDeleteError("");
                  setDeleteOpen(true);
                }}
              />
            </div>
          ) : trustId ? (
            <p className="collab-empty collab-placeholder">
              {listLoading
                ? "Loading…"
                : collaborators.length === 0 && !listError
                  ? "No collaborators yet. Click + New User to add one."
                  : "Select a collaborator or click + New User to create one"}
            </p>
          ) : null}
        </div>

        {pickerOpen ? (
          <EligibleMemberPicker
            members={eligibleMembers}
            loading={eligibleLoading}
            error={eligibleError}
            onSelect={handleMemberPicked}
            onClose={() => setPickerOpen(false)}
          />
        ) : null}

        {success ? (
          <div className="collab-modal-backdrop" role="dialog" aria-modal="true" aria-label="Success" onClick={() => setSuccess("")}>
            <div className="collab-modal collab-success-modal" onClick={(event) => event.stopPropagation()}>
              <span className="collab-success-icon">
                <Check size={26} />
              </span>
              <h3>Success</h3>
              <p>{success}</p>
              <button type="button" className="collab-btn primary" onClick={() => setSuccess("")} autoFocus>
                OK
              </button>
            </div>
          </div>
        ) : null}

        {deleteOpen ? (
          <DeleteCollaboratorModal
            name={form.name}
            deleting={deleting}
            error={deleteError}
            onConfirm={handleConfirmDelete}
            onCancel={() => setDeleteOpen(false)}
          />
        ) : null}
      </section>
    </PageShell>
  );
}

export default CollaboratorsPage;
