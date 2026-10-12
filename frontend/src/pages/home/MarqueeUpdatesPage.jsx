import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Menu, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import {
  createMarqueeUpdate,
  deleteMarqueeUpdate,
  fetchMarqueeUpdates,
  toggleMarqueeUpdateStatus,
  updateMarqueeUpdate
} from "../../services/marqueeService";
import { readModuleCache, writeModuleCache } from "../../utils/moduleCache";
import "./MarqueeUpdatesPage.css";
import { goBack } from "../../utils/navigation";

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    const trust = JSON.parse(raw);
    return trust?.id || "";
  } catch {
    return "";
  }
}

function getSelectedTrustName() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    const trust = JSON.parse(raw);
    return String(trust?.name || "").trim();
  } catch {
    return "";
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

const initialForm = {
  id: "",
  message: "",
  priority: "1",
  isActive: "active"
};
const MARQUEE_CACHE_AGE = 5 * 60 * 1000;

function MarqueeUpdatesPage() {
  const navigate = useNavigate();
  const trustId = useMemo(() => getSelectedTrustId(), []);
  const trustName = useMemo(() => getSelectedTrustName(), []);
  const userId = useMemo(() => getUserId(), []);
  const [activeTab, setActiveTab] = useState("all");
  const [updates, setUpdates] = useState([]);
  const [permissions, setPermissions] = useState({
    can_view: true,
    can_add: true,
    can_edit: true,
    can_delete: true
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({ message: "", priority: "" });
  const [pendingActionId, setPendingActionId] = useState("");
  const [creating, setCreating] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formMode, setFormMode] = useState("create");
  const [formState, setFormState] = useState(initialForm);
  const overlayMouseDownRef = useRef(false);
  const cacheKey = useMemo(() => `marquee:${trustId}:${userId}`, [trustId, userId]);
  const cachedPayload = useMemo(() => readModuleCache(cacheKey, MARQUEE_CACHE_AGE), [cacheKey]);

  const loadUpdates = async (silent = false) => {
    if (!trustId) {
      setUpdates([]);
      setLoading(false);
      setError("Trust select nahi hua hai. Pehle trust select karo.");
      return;
    }
    if (!silent) setLoading(true);
    setError("");
    try {
      const payload = await fetchMarqueeUpdates(trustId, userId);
      setUpdates(payload.data);
      setPermissions(payload.permissions);
      writeModuleCache(cacheKey, payload);
    } catch (err) {
      setError(err.message || "Failed to load marquee updates");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (cachedPayload) {
      setUpdates(cachedPayload.data || []);
      setPermissions(cachedPayload.permissions || {
        can_view: true,
        can_add: true,
        can_edit: true,
        can_delete: true
      });
    }
    setLoading(!cachedPayload);
    loadUpdates(Boolean(cachedPayload));
  }, [trustId, userId, cacheKey]);

  const refreshInPlace = async () => {
    if (!trustId) return;
    const payload = await fetchMarqueeUpdates(trustId, userId);
    setUpdates(payload.data);
    setPermissions(payload.permissions);
    writeModuleCache(cacheKey, payload);
  };

  const handleCreate = async () => {
    if (!trustId || creating || !permissions.can_add) return;
    setFormMode("create");
    setFormState(initialForm);
    setFormError("");
    setFieldErrors({ message: "", priority: "" });
    setIsFormOpen(true);
  };

  const handleToggleStatus = async (item) => {
    if (!trustId || pendingActionId || !permissions.can_edit) return;
    try {
      setPendingActionId(item.id);
      setError("");
      await toggleMarqueeUpdateStatus(item.id, { trustId, userId, isActive: !item.is_active });
      await refreshInPlace();
    } catch (err) {
      setError(err.message || "Failed to update marquee status");
    } finally {
      setPendingActionId("");
    }
  };

  const handleEdit = async (item) => {
    if (!trustId || pendingActionId || !permissions.can_edit) return;
    setFormMode("edit");
    setFormState({
      id: item.id,
      message: item.message || "",
      priority: String(item.priority ?? 1),
      isActive: item.is_active ? "active" : "inactive"
    });
    setFormError("");
    setFieldErrors({ message: "", priority: "" });
    setIsFormOpen(true);
  };

  const closeForm = () => {
    if (creating || pendingActionId) return;
    setIsFormOpen(false);
    setFormState(initialForm);
    setFormError("");
    setFieldErrors({ message: "", priority: "" });
  };

  const handleFormSubmit = async () => {
    if (!trustId) return;
    const cleanMessage = String(formState.message || "").trim();
    const priority = Number(formState.priority);

    const nextFieldErrors = {
      message: cleanMessage ? "" : "Message is required",
      priority: Number.isFinite(priority) ? "" : "Priority must be a valid number"
    };
    setFieldErrors(nextFieldErrors);
    if (nextFieldErrors.message || nextFieldErrors.priority) {
      return;
    }

    try {
      setFormError("");
      if (formMode === "create") {
        setCreating(true);
        await createMarqueeUpdate({
          trustId,
          userId,
          message: cleanMessage,
          priority,
          isActive: formState.isActive === "active"
        });
      } else {
        setPendingActionId(formState.id);
        await updateMarqueeUpdate(formState.id, {
          trustId,
          userId,
          message: cleanMessage,
          priority
        });
        if (formState.id) {
          const currentItem = updates.find((item) => item.id === formState.id);
          const nextIsActive = formState.isActive === "active";
          if (currentItem && Boolean(currentItem.is_active) !== nextIsActive) {
            await toggleMarqueeUpdateStatus(formState.id, { trustId, userId, isActive: nextIsActive });
          }
        }
      }
      await refreshInPlace();
      closeForm();
    } catch (err) {
      setFormError(err.message || `Failed to ${formMode} marquee update`);
    } finally {
      setCreating(false);
      setPendingActionId("");
    }
  };

  const handleDelete = async (item) => {
    if (!trustId || pendingActionId || !permissions.can_delete) return;
    const confirmed = window.confirm("Delete this marquee update?");
    if (!confirmed) return;

    try {
      setPendingActionId(item.id);
      setError("");
      await deleteMarqueeUpdate(item.id, { trustId, userId });
      await refreshInPlace();
    } catch (err) {
      setError(err.message || "Failed to delete marquee update");
    } finally {
      setPendingActionId("");
    }
  };

  const stats = useMemo(() => {
    const total = updates.length;
    const active = updates.filter((item) => item.is_active).length;
    const inactive = total - active;
    return { total, active, inactive };
  }, [updates]);

  const filteredUpdates = useMemo(() => {
    if (activeTab === "active") return updates.filter((item) => item.is_active);
    if (activeTab === "inactive") return updates.filter((item) => !item.is_active);
    return updates;
  }, [activeTab, updates]);

  const formatDate = (rawDate) =>
    new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    }).format(new Date(rawDate));

  return (
    <PageShell
      title="Marquee"
      headerContent={({ openMobileSidebar }) => (
        <div className="marquee-topbar in-header module-page-header">
          <button type="button" className="marquee-back-btn module-page-back" aria-label="Go back" onClick={() => goBack(navigate, "/setting")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Marquee</h2>
            <p>Manage scrolling marquee announcements</p>
          </div>
          <button type="button" className="marquee-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
          <button
            type="button"
            className="create-btn header-create-btn"
            onClick={handleCreate}
            disabled={creating || !trustId || !permissions.can_add}
          >
            {creating ? "Creating..." : "Create Marquee"}
          </button>
        </div>
      )}
    >
      <section className="marquee-page">
        <div className="marquee-hero">
          <div className="hero-left">
            <p className="hero-tag">LIVE BANNER FEED</p>
            <h3>Marquee updates for {trustName || trustId || "Selected Trust"}</h3>
          </div>
          <div className="hero-right">
            <article>
              <p>Total Updates</p>
              <strong>{stats.total}</strong>
            </article>
            <article>
              <p>Active</p>
              <strong>{stats.active}</strong>
            </article>
          </div>
        </div>

        <div className="tab-wrap">
          <button
            type="button"
            className={activeTab === "all" ? "tab-btn active" : "tab-btn"}
            onClick={() => setActiveTab("all")}
          >
            All <span>{stats.total}</span>
          </button>
          <button
            type="button"
            className={activeTab === "active" ? "tab-btn active" : "tab-btn"}
            onClick={() => setActiveTab("active")}
          >
            Active <span>{stats.active}</span>
          </button>
          <button
            type="button"
            className={activeTab === "inactive" ? "tab-btn active" : "tab-btn"}
            onClick={() => setActiveTab("inactive")}
          >
            Inactive <span>{stats.inactive}</span>
          </button>
        </div>
        <div className="updates-list">
          {loading ? <p className="state-line">Loading marquee updates...</p> : null}
          {error ? <p className="state-line error">{error}</p> : null}
          {!loading && !error && filteredUpdates.length === 0 ? (
            <p className="state-line">No marquee updates found.</p>
          ) : null}
          {filteredUpdates.map((item) => (
            <article key={item.id} className="update-card">
              <div className="update-top">
                <span className={item.is_active ? "pill active" : "pill inactive"}>
                  {item.is_active ? "Active" : "Inactive"}
                </span>
                <strong>Priority: {item.priority}</strong>
              </div>
              <h4>{item.message}</h4>
              <p>
                Created: {formatDate(item.created_at)} &nbsp; Updated: {formatDate(item.updated_at)}
              </p>
              <div className="card-actions">
                <button
                  type="button"
                  className="soft-btn"
                  onClick={() => handleToggleStatus(item)}
                  disabled={Boolean(pendingActionId) || !permissions.can_edit}
                >
                  {item.is_active ? "Set Inactive" : "Set Active"}
                </button>
                <button
                  type="button"
                  className="edit-btn"
                  onClick={() => handleEdit(item)}
                  disabled={Boolean(pendingActionId) || !permissions.can_edit}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="delete-btn"
                  onClick={() => handleDelete(item)}
                  disabled={Boolean(pendingActionId) || !permissions.can_delete}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
        {isFormOpen ? (
          <div
            className="marquee-modal-overlay"
            onMouseDown={(e) => {
              overlayMouseDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
              if (overlayMouseDownRef.current && e.target === e.currentTarget) closeForm();
            }}
          >
            <div className="marquee-modal-card" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="marquee-modal-close" onClick={closeForm}>
                <X size={18} />
              </button>
              <h3>{formMode === "create" ? "Create Marquee Announcement" : "Edit Marquee Announcement"}</h3>
              {formError ? <p className="state-line error">{formError}</p> : null}
              <label>
                <span>Message *</span>
                <textarea
                  rows={5}
                  placeholder="Enter marquee message..."
                  value={formState.message}
                  onChange={(e) => {
                    const nextValue = e.target.value;
                    setFormState((prev) => ({ ...prev, message: nextValue }));
                    if (nextValue.trim()) setFieldErrors((prev) => ({ ...prev, message: "" }));
                  }}
                />
                {fieldErrors.message ? <p className="state-line error">{fieldErrors.message}</p> : null}
              </label>
              <label>
                <span>Status</span>
                <select
                  value={formState.isActive}
                  onChange={(e) => setFormState((prev) => ({ ...prev, isActive: e.target.value }))}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
              <label>
                <span>Priority</span>
                <input
                  type="number"
                  min="1"
                  value={formState.priority}
                  onChange={(e) => {
                    const nextValue = e.target.value;
                    setFormState((prev) => ({ ...prev, priority: nextValue }));
                    if (Number.isFinite(Number(nextValue)) && nextValue.trim()) {
                      setFieldErrors((prev) => ({ ...prev, priority: "" }));
                    }
                  }}
                />
                {fieldErrors.priority ? <p className="state-line error">{fieldErrors.priority}</p> : null}
              </label>
              <div className="marquee-modal-actions">
                <button type="button" className="soft-btn" onClick={closeForm}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="edit-btn"
                  onClick={handleFormSubmit}
                  disabled={creating || Boolean(pendingActionId)}
                >
                  {formMode === "create" ? "Create Marquee" : "Save Changes"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </PageShell>
  );
}

export default MarqueeUpdatesPage;
