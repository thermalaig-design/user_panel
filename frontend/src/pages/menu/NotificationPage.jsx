import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Menu, Pencil, Trash2, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { createNotification, deleteNotification, fetchNotifications, updateNotification } from "../../services/notificationService";
import { fetchMembersFullDetailsByTrustId } from "../../services/membersService";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./NotificationPage.css";
import { goBack } from "../../utils/navigation";

const initialForm = {
  title: "",
  message: "",
  audienceType: "all",
  audiencePayload: "{}",
  clickAction: "none",
  expiresAt: ""
};
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const NOTIFICATION_CACHE_TTL_MS = 15 * 60 * 1000;

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    return JSON.parse(raw)?.id || "";
  } catch {
    return "";
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function formatDate(rawDate) {
  if (!rawDate) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(rawDate));
}

function safePrettyJson(value) {
  if (!value) return "{}";
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "{}";
  }
}

function NotificationPage() {
  const navigate = useNavigate();
  const trustId = useMemo(() => getSelectedTrustId(), []);
  const userId = useMemo(() => getUserId(), []);
  const cachedPayload = useMemo(() => peekCachedQuery(`notifications:list:${trustId}:${userId}`), [trustId, userId]);
  const [notifications, setNotifications] = useState(() => cachedPayload?.data || []);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(() => !cachedPayload);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({ title: "", message: "", expiresAt: "" });
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formState, setFormState] = useState(initialForm);
  const [permissions, setPermissions] = useState(() => cachedPayload?.permissions || DEFAULT_PERMISSIONS);
  const [editingNotification, setEditingNotification] = useState(null);
  const [roleOptions, setRoleOptions] = useState([]);
  const [roleLoading, setRoleLoading] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState([]);
  const [includeNullRoles, setIncludeNullRoles] = useState(false);
  const [directoryItems, setDirectoryItems] = useState([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);

  const loadDirectoryData = async () => {
    if (!trustId) return;
    if (directoryLoading) return;
    try {
      setDirectoryLoading(true);
      const response = await fetchMembersFullDetailsByTrustId(trustId);
      const items = Array.isArray(response.items) ? response.items : [];
      setDirectoryItems(items);
      const uniqueRoles = [...new Set(items.map((item) => String(item.member_role || "").trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
      );
      setRoleOptions(uniqueRoles);
    } catch (err) {
      setError(err.message || "Failed to load roles");
    } finally {
      setDirectoryLoading(false);
    }
  };

  const loadNotifications = async () => {
    console.info("[notifications][load] start", {
      trustId,
      userId,
      cached: Boolean(cachedPayload)
    });
    if (!trustId) {
      setNotifications([]);
      setLoading(false);
      setError("Trust select nahi hua hai. Pehle trust select karo.");
      console.warn("[notifications][load] blocked because trustId is empty", { userId });
      return;
    }

    try {
      if (!cachedPayload) {
        setLoading(true);
      }
      setError("");
      const payload = await fetchNotifications(trustId);
      console.info("[notifications][load] response", {
        trustId,
        userId,
        count: Array.isArray(payload.data) ? payload.data.length : 0,
        permissions: payload.permissions || null
      });
      setNotifications(payload.data || []);
      setPermissions(payload.permissions || DEFAULT_PERMISSIONS);
      primeCachedQuery(
        `notifications:list:${trustId}:${userId}`,
        {
          data: payload.data || [],
          permissions: payload.permissions || DEFAULT_PERMISSIONS
        },
        NOTIFICATION_CACHE_TTL_MS
      );
    } catch (err) {
      console.error("[notifications][load] failed", {
        trustId,
        userId,
        message: String(err?.message || err || "").trim()
      });
      setError(err.message || "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [trustId]);

  useEffect(() => {
    if (!isFormOpen) return;
    if (formState.audienceType !== "role") return;
    if (roleOptions.length > 0) return;
    loadDirectoryData();
  }, [isFormOpen, formState.audienceType, roleOptions.length, trustId]);

  useEffect(() => {
    if (!isFormOpen) return;
    if (formState.audienceType !== "users") return;
    if (directoryItems.length > 0) return;
    loadDirectoryData();
  }, [isFormOpen, formState.audienceType, directoryItems.length, trustId]);

  useEffect(() => {
    if (!isFormOpen) return;
    if (!editingNotification && permissions.can_add) return;
    if (editingNotification && permissions.can_edit) return;
    setIsFormOpen(false);
    setFormState(initialForm);
    setEditingNotification(null);
  }, [editingNotification, isFormOpen, permissions.can_add, permissions.can_edit]);

  const filteredNotifications = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return notifications;

    return notifications.filter((item) =>
      [
        item.title,
        item.message,
        item.audience_type,
        item.click_action,
        JSON.stringify(item.audience_payload || {})
      ]
        .map((value) => String(value || "").toLowerCase())
        .some((value) => value.includes(query))
    );
  }, [notifications, search]);

  const openCreateForm = () => {
    if (!permissions.can_add) return;
    setEditingNotification(null);
    setFormState(initialForm);
    setSelectedRoles([]);
    setIncludeNullRoles(false);
    setSelectedMemberIds([]);
    setMemberSearch("");
    setError("");
    setFieldErrors({ title: "", message: "", expiresAt: "" });
    setIsFormOpen(true);
  };

  const closeCreateForm = () => {
    if (saving) return;
    setIsFormOpen(false);
    setFormState(initialForm);
    setEditingNotification(null);
    setSelectedRoles([]);
    setIncludeNullRoles(false);
    setSelectedMemberIds([]);
    setMemberSearch("");
    setError("");
    setFieldErrors({ title: "", message: "", expiresAt: "" });
  };

  const openEditForm = (item) => {
    if (!permissions.can_edit || !item) return;
    const payload = item.audience_payload || {};
    const existingRoles = Array.isArray(payload.roles) ? payload.roles.map((role) => String(role || "").trim()).filter(Boolean) : [];
    setEditingNotification(item);
    setFormState({
      title: item.title || "",
      message: item.message || "",
      audienceType: item.audience_type || "all",
      audiencePayload: safePrettyJson(item.audience_payload),
      clickAction: item.click_action || "none",
      expiresAt: item.expires_at ? String(item.expires_at).slice(0, 16) : ""
    });
    setSelectedRoles(existingRoles);
    setIncludeNullRoles(payload.include_null_roles === true);
    setSelectedMemberIds(Array.isArray(payload.member_ids) ? payload.member_ids.map((id) => String(id || "").trim()).filter(Boolean) : []);
    setMemberSearch("");
    setError("");
    setFieldErrors({ title: "", message: "", expiresAt: "" });
    setIsFormOpen(true);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if ((!editingNotification && !permissions.can_add) || (editingNotification && !permissions.can_edit)) {
      setIsFormOpen(false);
      setFormState(initialForm);
      setEditingNotification(null);
      setError("");
      return;
    }

    const title = formState.title.trim();
    const message = formState.message.trim();
    const expiresAt = String(formState.expiresAt || "").trim();

    const nextFieldErrors = {
      title: title ? "" : "Title is required",
      message: message ? "" : "Message is required",
      expiresAt: expiresAt ? "" : "Expiry date/time is required"
    };
    setFieldErrors(nextFieldErrors);
    if (nextFieldErrors.title || nextFieldErrors.message || nextFieldErrors.expiresAt) {
      return;
    }

    let audiencePayload = {};
    if (formState.audienceType === "role") {
      audiencePayload = { roles: selectedRoles.length > 0 ? selectedRoles : null, include_null_roles: includeNullRoles };
    } else if (formState.audienceType === "users") {
      audiencePayload = { member_ids: selectedMemberIds };
    } else if (formState.audiencePayload.trim()) {
      try {
        audiencePayload = JSON.parse(formState.audiencePayload);
      } catch {
        setError("Audience payload valid JSON hona chahiye");
        return;
      }
    }

    try {
      setSaving(true);
      setError("");
      const payload = {
        trustId,
        userId,
        title,
        message,
        audienceType: formState.audienceType,
        audiencePayload,
        clickAction: formState.clickAction,
        expiresAt: formState.expiresAt
      };

      if (editingNotification?.id) {
        await updateNotification(editingNotification.id, payload);
      } else {
        await createNotification(payload);
      }

      await loadNotifications();
      setIsFormOpen(false);
      setFormState(initialForm);
      setEditingNotification(null);
      setSelectedRoles([]);
      setIncludeNullRoles(false);
      setSelectedMemberIds([]);
      setMemberSearch("");
      navigate("/menu/notifications", { replace: true });
    } catch (err) {
      setError(err.message || "Failed to save notification");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item) => {
    if (!permissions.can_delete || !item?.id) return;
    const shouldDelete = window.confirm(`Delete notification "${item.title || "this notification"}"?`);
    if (!shouldDelete) return;

    try {
      setSaving(true);
      setError("");
      await deleteNotification(item.id, trustId, userId);
      setNotifications((prev) => {
        const nextNotifications = prev.filter((entry) => entry.id !== item.id);
        primeCachedQuery(
          `notifications:list:${trustId}:${userId}`,
          {
            data: nextNotifications,
            permissions
          },
          NOTIFICATION_CACHE_TTL_MS
        );
        return nextNotifications;
      });
    } catch (err) {
      setError(err.message || "Failed to delete notification");
    } finally {
      setSaving(false);
    }
  };

  const audienceOptions = [
    { value: "all", label: "All Members" },
    { value: "role", label: "By Role" },
    { value: "users", label: "Selected Users" }
  ];

  const memberOptions = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    const items = directoryItems || [];
    if (!query) return items;

    return items.filter((item) =>
      [item.name, item.mobile, item.membership_no, item.member_role]
        .map((value) => String(value || "").toLowerCase())
        .some((value) => value.includes(query))
    );
  }, [directoryItems, memberSearch]);

  const hasNullRoleMembers = useMemo(
    () => (directoryItems || []).some((item) => !String(item.member_role || "").trim()),
    [directoryItems]
  );

  const clickActions = [
    { value: "none", label: "None" },
    { value: "noticeboard", label: "Noticeboard" },
    { value: "events", label: "Events" },
    { value: "gallery", label: "Gallery" },
    { value: "directory", label: "Directory" },
    { value: "donations", label: "Donations" },
    { value: "facilities", label: "Facilities" },
    { value: "achievements", label: "Achievements" },
    { value: "executive_body", label: "Executive Body" },
    { value: "contact_us", label: "Contact Us" }
  ];

  return (
    <PageShell
      title="Notification"
      headerContent={({ openMobileSidebar }) => (
        <div className="notification-header module-page-header">
          <button type="button" className="notification-back-btn module-page-back" aria-label="Go back" onClick={() => goBack(navigate, "/home")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Notification</h2>
            <p>Manage records from notification table</p>
          </div>
          <button type="button" className="notification-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
          {isFormOpen ? null : (
            <button
            type="button"
            className="notification-create-btn notification-header-create"
            onClick={openCreateForm}
            disabled={saving || !trustId || !permissions.can_add}
            title={!permissions.can_add ? "You do not have add access for notifications" : ""}
          >
            Create Notification
          </button>
          ) }
          
        </div>
      )}
    >
      <section className="notification-page">
        {!isFormOpen ? (
          <div className="notification-toolbar">
            <div className="notification-toolbar-row">
              <strong>Total Notifications: {notifications.length}</strong>
              <button
                type="button"
                className="notification-create-btn notification-toolbar-create"
                onClick={openCreateForm}
                disabled={saving || !trustId || !permissions.can_add}
                title={!permissions.can_add ? "You do not have add access for notifications" : ""}
              >
                Create Notification
              </button>
            </div>
            <input
              type="search"
              placeholder="Search by title, message, audience, action..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        ) : null}

        {!isFormOpen ? (
          <>
            {error ? <p className="notification-state error">{error}</p> : null}
            {loading ? <p className="notification-state">Loading notifications...</p> : null}

            {!loading && filteredNotifications.length === 0 ? (
              <article className="notification-empty-card empty-state-card">
                <h3>No Data</h3>
                <p>No notifications data available.</p>
              </article>
            ) : null}

            {filteredNotifications.length > 0 ? (
              <div className="notification-list">
                {filteredNotifications.map((item) => (
                  <article key={item.id} className="notification-card">
                    <div className="notification-card-top">
                      <span className={item.audience_type === "all" ? "notification-pill" : "notification-pill muted"}>
                        {item.audience_type || "all"}
                      </span>
                      <span className="notification-audience">{item.click_action || "none"}</span>
                      <time>{formatDate(item.created_at)}</time>
                      <div className="notification-card-actions">
                        <button type="button" onClick={() => openEditForm(item)} disabled={saving || !permissions.can_edit} aria-label="Edit notification">
                          <Pencil size={16} />
                        </button>
                        <button type="button" onClick={() => handleDelete(item)} disabled={saving || !permissions.can_delete} aria-label="Delete notification">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.message}</p>
                    <div className="notification-meta">
                      <span>Expires: {item.expires_at ? formatDate(item.expires_at) : "No expiry"}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
          </>
        ) : null}

        {isFormOpen ? (
          <div className="notification-form-screen">
            <form className="notification-form-card" onSubmit={handleSubmit}>
              <div className="notification-form-head">
                <div>
                  <h3>{editingNotification ? "Edit Notification" : "Create Notification"}</h3>
                  <p>Compose and target a notification for the selected trust.</p>
                </div>
                <button type="button" className="notification-modal-close" onClick={closeCreateForm}>
                  <X size={18} />
                </button>
              </div>

              {error ? <p className="notification-inline-error" role="alert" aria-live="assertive">{error}</p> : null}

              <label>
                <span>Title *</span>
                <input
                  type="text"
                  placeholder="Enter notification title"
                  value={formState.title}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setFormState((prev) => ({ ...prev, title: nextValue }));
                    if (nextValue.trim()) setFieldErrors((prev) => ({ ...prev, title: "" }));
                  }}
                />
                {fieldErrors.title ? <p className="notification-inline-error" role="alert" aria-live="assertive">{fieldErrors.title}</p> : null}
              </label>
              <label>
                <span>Message *</span>
                <textarea
                  rows={5}
                  placeholder="Enter notification message"
                  value={formState.message}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setFormState((prev) => ({ ...prev, message: nextValue }));
                    if (nextValue.trim()) setFieldErrors((prev) => ({ ...prev, message: "" }));
                  }}
                />
                {fieldErrors.message ? <p className="notification-inline-error" role="alert" aria-live="assertive">{fieldErrors.message}</p> : null}
              </label>
              <div className="notification-form-row">
                <label>
                  <span>Audience Type</span>
                  <select
                    value={formState.audienceType}
                    onChange={(event) => {
                      const nextType = event.target.value;
                      setFormState((prev) => ({ ...prev, audienceType: nextType }));
                      if ((nextType === "role" || nextType === "users") && directoryItems.length === 0) {
                        loadDirectoryData();
                      }
                      if (nextType !== "role") {
                        setSelectedRoles([]);
                        setIncludeNullRoles(false);
                      }
                      if (nextType !== "users") {
                        setSelectedMemberIds([]);
                        setMemberSearch("");
                      }
                    }}
                  >
                    {audienceOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Click Action</span>
                  <select
                    value={formState.clickAction}
                    onChange={(event) => setFormState((prev) => ({ ...prev, clickAction: event.target.value }))}
                  >
                    {clickActions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="notification-form-row">
                <label>
                  <span>Expires At</span>
                  <input
                    type="datetime-local"
                    className="notification-datetime-input"
                    value={formState.expiresAt}
                    onClick={(event) => {
                      try { event.target.showPicker(); } catch {}
                    }}
                    onChange={(event) => {
                      const nextValue = event.target.value;
                      setFormState((prev) => ({ ...prev, expiresAt: nextValue }));
                      if (nextValue.trim()) setFieldErrors((prev) => ({ ...prev, expiresAt: "" }));
                    }}
                  />
                  {fieldErrors.expiresAt ? <p className="notification-inline-error" role="alert" aria-live="assertive">{fieldErrors.expiresAt}</p> : null}
                </label>
                <div className="notification-audience-panel">
                  {formState.audienceType === "role" ? (
                    <div className="notification-role-box">
                      <div className="notification-role-box-head">
                        <span>Roles</span>
                        {directoryLoading ? <strong>Loading...</strong> : null}
                      </div>
                      <div className="notification-role-list">
                        {roleOptions.length > 0 ? (
                          roleOptions.map((role) => {
                            const checked = selectedRoles.includes(role);
                            return (
                              <label key={role} className="notification-role-item">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(event) => {
                                    const nextChecked = event.target.checked;
                                    setSelectedRoles((current) => {
                                      if (nextChecked) return [...new Set([...current, role])];
                                      return current.filter((item) => item !== role);
                                    });
                                  }}
                                />
                                <span>{role}</span>
                              </label>
                            );
                          })
                        ) : (
                          <p className="notification-state">No roles available.</p>
                        )}
                      </div>
                      <label className="notification-checkbox notification-role-null-option">
                        <input
                          type="checkbox"
                          checked={includeNullRoles}
                          onChange={(event) => setIncludeNullRoles(event.target.checked)}
                        />
                        <span>No Role</span>
                      </label>
                    </div>
                  ) : formState.audienceType === "users" ? (
                    <div className="notification-user-box">
                      <div className="notification-role-box-head">
                        <span>Members</span>
                        {directoryLoading ? <strong>Loading...</strong> : null}
                      </div>
                      <input
                        type="search"
                        placeholder="Search by name or mobile..."
                        value={memberSearch}
                        onChange={(event) => setMemberSearch(event.target.value)}
                      />
                      <div className="notification-user-list">
                        {memberOptions.length > 0 ? (
                          memberOptions.map((item) => {
                            const memberId = item.reg_id || item.member_id || item.members_id || item.id || "";
                            const checked = selectedMemberIds.includes(memberId);
                            return (
                              <label key={memberId || `${item.name}-${item.mobile}`} className="notification-user-item">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(event) => {
                                    const nextChecked = event.target.checked;
                                    setSelectedMemberIds((current) => {
                                      if (nextChecked) return [...new Set([...current, memberId])];
                                      return current.filter((id) => id !== memberId);
                                    });
                                  }}
                                />
                                <span className="notification-user-copy">
                                  <strong>{item.name || "Unnamed Member"}</strong>
                                  <small>{item.mobile || item.membership_no || "-"}</small>
                                </span>
                              </label>
                            );
                          })
                        ) : (
                          <p className="notification-state">No members found.</p>
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="notification-modal-actions">
                <button type="button" className="notification-soft-btn" onClick={closeCreateForm}>
                  Cancel
                </button>
                <button type="submit" className="notification-submit-btn" disabled={saving || (editingNotification ? !permissions.can_edit : !permissions.can_add)}>
                  {saving ? "Saving..." : "Save Notification"}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </section>
    </PageShell>
  );
}

export default NotificationPage;
