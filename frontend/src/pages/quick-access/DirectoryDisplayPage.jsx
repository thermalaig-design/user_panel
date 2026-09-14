import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, House, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import {
  createDirectoryDisplayRole,
  deleteDirectoryDisplayRole,
  fetchDirectoryDisplayRoles,
  updateDirectoryDisplayRole
} from "../../services/directoryDisplayService";
import "./DirectoryDisplayPage.css";

const initialForm = {
  role: "",
  status: "active"
};

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function DirectoryDisplayPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trust = useMemo(() => location.state?.trust || getSelectedTrust(), [location.state]);
  const trustId = String(location.state?.trustId || trust?.id || "").trim();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState("");
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [search, setSearch] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState(null);
  const [formState, setFormState] = useState(initialForm);

  useEffect(() => {
    let ignore = false;
    const load = async () => {
      try {
        setLoading(true);
        setError("");
        if (!trustId) {
          setRows([]);
          setError("Trust select nahi hua hai. Pehle trust select karo.");
          return;
        }
        const payload = await fetchDirectoryDisplayRoles(trustId);
        if (ignore) return;
        setRows(payload.data || []);
      } catch (err) {
        if (!ignore) setError(err.message || "Failed to load directory display roles");
      } finally {
        if (!ignore) setLoading(false);
      }
    };
    load();
    return () => {
      ignore = true;
    };
  }, [trustId]);

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((item) => [item.role, item.status].some((value) => String(value || "").toLowerCase().includes(query)));
  }, [rows, search]);

  const closeModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingRow(null);
    setFormState(initialForm);
    setModalError("");
  };

  const openCreateModal = () => {
    setEditingRow(null);
    setFormState(initialForm);
    setModalError("");
    setIsModalOpen(true);
  };

  const openEditModal = (row) => {
    setEditingRow(row);
    setFormState({
      role: row.role || "",
      status: row.status || "active"
    });
    setModalError("");
    setIsModalOpen(true);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const role = String(formState.role || "").trim();
    if (!role) {
      setModalError("Role is required.");
      return;
    }

    try {
      setSaving(true);
      setModalError("");
      if (editingRow?.id) {
        const updated = await updateDirectoryDisplayRole(editingRow.id, {
          role,
          status: formState.status
        });
        setRows((prev) => prev.map((item) => (item.id === editingRow.id ? updated : item)));
      } else {
        const created = await createDirectoryDisplayRole({
          trustId,
          role,
          status: formState.status
        });
        setRows((prev) => [created, ...prev]);
      }
      closeModal();
    } catch (err) {
      setModalError(err.message || "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rowId) => {
    if (!rowId) return;
    const confirmed = window.confirm("Delete this directory display role?");
    if (!confirmed) return;
    try {
      setDeletingId(rowId);
      setError("");
      await deleteDirectoryDisplayRole(rowId);
      setRows((prev) => prev.filter((item) => item.id !== rowId));
    } catch (err) {
      setError(err.message || "Delete failed");
    } finally {
      setDeletingId("");
    }
  };

  return (
    <PageShell
      title="Directory Display"
      headerContent={({ openMobileSidebar }) => (
        <div className="directory-display-header module-page-header">
          <button type="button" className="directory-display-back module-page-back" aria-label="Go back" onClick={() => navigate("/quick-access")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Directory Display</h2>
            <p>Manage directory display roles for your trust.</p>
          </div>
          <button type="button" className="directory-display-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <House size={18} />
          </button>
        </div>
      )}
    >
      <section className="directory-display-shell">
        <div className="directory-display-toolbar">
          <div className="directory-display-search">
            <Search size={18} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search display names" />
          </div>
          <button type="button" className="directory-display-add" onClick={openCreateModal}>
            <Plus size={18} />
            Add
          </button>
        </div>

        {error ? <div className="directory-display-error">{error}</div> : null}

        <div className="directory-display-card">
          {loading ? (
            <div className="directory-display-empty">Loading...</div>
          ) : filteredRows.length === 0 ? (
            <div className="directory-display-empty">No directory display roles found.</div>
          ) : (
            <div className="directory-display-table-wrap">
              <table className="directory-display-table">
                <thead>
                  <tr>
                    <th>Display Name</th>
                    <th>Status</th>
                    <th>Created At</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.role || "-"}</td>
                      <td>
                        <span className={`directory-status ${row.status}`}>{row.status}</span>
                      </td>
                      <td>{formatDate(row.created_at)}</td>
                      <td>
                        <div className="directory-actions">
                          <button type="button" onClick={() => openEditModal(row)}>
                            <Pencil size={16} />
                            Edit
                          </button>
                          <button type="button" className="danger" onClick={() => handleDelete(row.id)} disabled={deletingId === row.id}>
                            <Trash2 size={16} />
                            {deletingId === row.id ? "Deleting..." : "Delete"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {isModalOpen ? (
        <div className="directory-modal-backdrop" onClick={closeModal} role="presentation">
            <div className="directory-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="directory-modal-head">
              <h2>{editingRow ? "Edit Role" : "Add Role"}</h2>
              <button type="button" onClick={closeModal}>
                <X size={18} />
              </button>
            </div>

            {modalError ? <div className="directory-modal-error">{modalError}</div> : null}

            <form className="directory-modal-form" onSubmit={handleSubmit}>
              <label>
                <span>Role</span>
                <input
                  value={formState.role}
                  onChange={(e) => setFormState((prev) => ({ ...prev, role: e.target.value }))}
                  placeholder="Enter role name"
                />
              </label>

              <label>
                <span>Status</span>
                <select
                  value={formState.status}
                  onChange={(e) => setFormState((prev) => ({ ...prev, status: e.target.value }))}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>

              <div className="directory-modal-actions">
                <button type="button" onClick={closeModal}>
                  Cancel
                </button>
                <button type="submit" disabled={saving}>
                  <Check size={18} />
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </PageShell>
  );
}

export default DirectoryDisplayPage;
