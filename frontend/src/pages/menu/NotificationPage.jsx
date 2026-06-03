import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { createNotification, fetchNotifications } from "../../services/notificationService";
import "./NotificationPage.css";

const initialForm = {
  title: "",
  message: "",
  type: "general",
  targetAudience: "all",
  isRead: false
};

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

function NotificationPage() {
  const navigate = useNavigate();
  const trustId = useMemo(() => getSelectedTrustId(), []);
  const userId = useMemo(() => getUserId(), []);
  const [notifications, setNotifications] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formState, setFormState] = useState(initialForm);

  const loadNotifications = async () => {
    if (!trustId) {
      setNotifications([]);
      setLoading(false);
      setError("Trust select nahi hua hai. Pehle trust select karo.");
      return;
    }

    try {
      setLoading(true);
      setError("");
      const rows = await fetchNotifications(trustId);
      setNotifications(rows);
    } catch (err) {
      setError(err.message || "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [trustId]);

  const filteredNotifications = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return notifications;

    return notifications.filter((item) =>
      [item.title, item.message, item.type]
        .map((value) => String(value || "").toLowerCase())
        .some((value) => value.includes(query))
    );
  }, [notifications, search]);

  const openCreateForm = () => {
    setFormState(initialForm);
    setError("");
    setIsFormOpen(true);
  };

  const closeCreateForm = () => {
    if (saving) return;
    setIsFormOpen(false);
    setFormState(initialForm);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const title = formState.title.trim();
    const message = formState.message.trim();

    if (!title) {
      setError("Title is required");
      return;
    }
    if (!message) {
      setError("Message is required");
      return;
    }

    try {
      setSaving(true);
      setError("");
      await createNotification({
        trustId,
        userId,
        title,
        message,
        type: formState.type,
        targetAudience: formState.targetAudience,
        isRead: formState.isRead
      });
      await loadNotifications();
      setIsFormOpen(false);
      setFormState(initialForm);
    } catch (err) {
      setError(err.message || "Failed to create notification");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      title="Notification"
      headerContent={
        <div className="notification-header">
          <button type="button" className="notification-back-btn" onClick={() => navigate("/menu")}>
            <ArrowLeft size={18} />
            <span>Back</span>
          </button>
          <div>
            <h2>Notification</h2>
            <p>Manage records from notifications table</p>
          </div>
          <button
            type="button"
            className="notification-create-btn"
            onClick={openCreateForm}
            disabled={saving || !trustId}
          >
            Create Notification
          </button>
        </div>
      }
    >
      <section className="notification-page">
        <div className="notification-toolbar">
          <strong>Total Notifications: {notifications.length}</strong>
          <input
            type="search"
            placeholder="Search by title, message, type..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        {error ? <p className="notification-state error">{error}</p> : null}
        {loading ? <p className="notification-state">Loading notifications...</p> : null}

        {!loading && filteredNotifications.length === 0 ? (
          <article className="notification-empty-card">
            <h3>No Data</h3>
            <p>No notifications data available.</p>
          </article>
        ) : null}

        {filteredNotifications.length > 0 ? (
          <div className="notification-list">
            {filteredNotifications.map((item) => (
              <article key={item.id} className="notification-card">
                <div className="notification-card-top">
                <span className={item.type === "vip" ? "notification-pill vip" : "notification-pill"}>
                  {item.type === "vip" ? "VIP" : "general"}
                </span>
                <span className="notification-audience">{item.target_audience || "all"}</span>
                <time>{formatDate(item.created_at)}</time>
              </div>
                <h3>{item.title}</h3>
                <p>{item.message}</p>
              </article>
            ))}
          </div>
        ) : null}

        {isFormOpen ? (
          <div className="notification-modal-overlay" onClick={closeCreateForm}>
            <form className="notification-modal-card" onSubmit={handleSubmit} onClick={(event) => event.stopPropagation()}>
              <button type="button" className="notification-modal-close" onClick={closeCreateForm}>
                <X size={18} />
              </button>
              <h3>Create Notification</h3>
              <label>
                <span>Title *</span>
                <input
                  type="text"
                  placeholder="Enter notification title"
                  value={formState.title}
                  onChange={(event) => setFormState((prev) => ({ ...prev, title: event.target.value }))}
                />
              </label>
              <label>
                <span>Message *</span>
                <textarea
                  rows={5}
                  placeholder="Enter notification message"
                  value={formState.message}
                  onChange={(event) => setFormState((prev) => ({ ...prev, message: event.target.value }))}
                />
              </label>
              <div className="notification-form-row">
                <label>
                  <span>Type</span>
                  <select
                    value={formState.type}
                    onChange={(event) => setFormState((prev) => ({ ...prev, type: event.target.value }))}
                  >
                    <option value="general">general</option>
                    <option value="vip">VIP</option>
                  </select>
                </label>
                <label>
                  <span>Audience</span>
                  <select
                    value={formState.targetAudience}
                    onChange={(event) => setFormState((prev) => ({ ...prev, targetAudience: event.target.value }))}
                  >
                    <option value="all">all</option>
                    <option value="Trustee">Trustee</option>
                    <option value="Patron">Patron</option>
                    <option value="Doctor">Doctor</option>
                    <option value="Employee">Employee</option>
                  </select>
                </label>
              </div>
              <label className="notification-checkbox">
                <input
                  type="checkbox"
                  checked={formState.isRead}
                  onChange={(event) => setFormState((prev) => ({ ...prev, isRead: event.target.checked }))}
                />
                <span>Mark as read</span>
              </label>
              <div className="notification-modal-actions">
                <button type="button" className="notification-soft-btn" onClick={closeCreateForm}>
                  Cancel
                </button>
                <button type="submit" className="notification-submit-btn" disabled={saving}>
                  {saving ? "Creating..." : "Create Notification"}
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
