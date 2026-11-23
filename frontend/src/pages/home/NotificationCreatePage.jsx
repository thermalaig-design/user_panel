import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Menu, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { createNotification } from "../../services/notificationService";
import { fetchMembersFullDetailsByTrustId } from "../../services/membersService";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";
import { goBack } from "../../utils/navigation";
import "./NotificationCreatePage.css";

const LIST_ROUTE = "/menu/notifications";

const DURATION_OPTIONS = [
  { value: 1, label: "1 day" },
  { value: 3, label: "3 days" },
  { value: 7, label: "7 days" },
  { value: 14, label: "14 days" },
  { value: 30, label: "30 days" }
];

const CLICK_ACTIONS = [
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

function pad(value) {
  return String(value).padStart(2, "0");
}

// "YYYY-MM-DDTHH:mm" in local time, the format the notification service expects.
function toLocalInputValue(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatExpiry(date) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

// Themed dropdown (replaces the browser's native select list).
function CustomSelect({ value, onChange, options, ariaLabel }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const esc = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("touchstart", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("touchstart", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const selected = options.find((option) => option.value === value) || options[0];

  return (
    <div className="nt3-dd" ref={rootRef}>
      <button type="button" className={open ? "nt3-dd-btn open" : "nt3-dd-btn"} onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel}>
        <span>{selected?.label}</span>
        <ChevronDown size={14} />
      </button>
      {open ? (
        <ul className="nt3-dd-panel" role="listbox">
          {options.map((option) => (
            <li key={option.value}>
              <button
                type="button"
                role="option"
                aria-selected={option.value === value}
                className={option.value === value ? "active" : ""}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                {option.label}
                {option.value === value ? <Check size={14} /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function NotificationCreatePage() {
  const navigate = useNavigate();
  const trustId = useMemo(() => getSelectedTrustId(), []);
  const userId = useMemo(() => getUserId(), []);
  const themeColor = useLoaderColor();

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [audience, setAudience] = useState("all");
  const [days, setDays] = useState(7);
  const [clickAction, setClickAction] = useState("none");
  const [moreOpen, setMoreOpen] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState([]);
  const [selectedRoles, setSelectedRoles] = useState([]);
  const [includeNoRole, setIncludeNoRole] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const expiresAt = useMemo(() => new Date(Date.now() + days * 24 * 60 * 60 * 1000), [days]);

  // Members are fetched once, the first time a non-"all" audience is picked.
  const membersRequestedRef = useRef(false);
  useEffect(() => {
    if (audience === "all" || membersRequestedRef.current || !trustId) return;
    membersRequestedRef.current = true;
    setMembersLoading(true);
    fetchMembersFullDetailsByTrustId(trustId)
      .then((response) => setMembers(Array.isArray(response?.items) ? response.items : []))
      .catch((err) => {
        membersRequestedRef.current = false;
        setError(err.message || "Could not load members.");
      })
      .finally(() => setMembersLoading(false));
  }, [audience, trustId]);

  const memberKey = (item) => String(item.reg_id || item.member_id || item.members_id || item.id || "");

  const visibleMembers = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    if (!query) return members;
    return members.filter((item) =>
      [item.name, item.mobile, item.membership_no, item.member_role].some((value) => String(value || "").toLowerCase().includes(query))
    );
  }, [members, memberSearch]);

  const roleOptions = useMemo(
    () => [...new Set(members.map((item) => String(item.member_role || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [members]
  );
  const hasNoRoleMembers = useMemo(() => members.some((item) => !String(item.member_role || "").trim()), [members]);

  const toggleRole = (role, checked) =>
    setSelectedRoles((current) => (checked ? [...new Set([...current, role])] : current.filter((item) => item !== role)));

  const toggleMember = (id, checked) =>
    setSelectedMemberIds((current) => (checked ? [...new Set([...current, id])] : current.filter((item) => item !== id)));

  const hasTitle = Boolean(title.trim());
  const hasMessage = Boolean(message.trim());
  const needsMembers = audience === "users" && selectedMemberIds.length === 0;
  const needsRoles = audience === "role" && selectedRoles.length === 0 && !includeNoRole;
  const canSend = hasTitle && hasMessage && !needsMembers && !needsRoles && !saving && Boolean(trustId);

  const hint = !hasTitle
    ? "Add a title"
    : !hasMessage
      ? "Add a message"
      : needsMembers
        ? "Pick at least one member"
        : needsRoles
          ? "Pick at least one role"
        : "Ready to send";

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canSend) return;
    try {
      setSaving(true);
      setError("");
      await createNotification({
        trustId,
        userId,
        title: title.trim(),
        message: message.trim(),
        audienceType: audience,
        audiencePayload:
          audience === "users"
            ? { member_ids: selectedMemberIds }
            : audience === "role"
              ? { roles: selectedRoles.length > 0 ? selectedRoles : null, include_null_roles: includeNoRole }
              : {},
        clickAction,
        expiresAt: toLocalInputValue(expiresAt)
      });
      navigate(LIST_ROUTE, { replace: true });
    } catch (err) {
      setError(err.message || "Failed to send notification");
      setSaving(false);
    }
  };

  const sendStyle = themeColor && canSend ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;

  return (
    <PageShell showAppSwitcher
      title="Notification"
      headerContent={({ openMobileSidebar }) => (
        <div className="notification-header module-page-header nt3-header">
          <button type="button" className="nt3-back" aria-label="Go back" onClick={() => goBack(navigate, LIST_ROUTE)}>
            <ChevronLeft size={18} />
          </button>
          <div className="module-page-copy nt3-title">
            <span>Notifications</span>
            <h2>New notification</h2>
          </div>
          <button type="button" className="notification-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="nt3-page">
        <form className="nt3-card" onSubmit={handleSubmit}>
          <div className="nt3-body">
            {error ? <p className="nt3-error" role="alert">{error}</p> : null}

            <label className="nt3-field">
              <span>Title</span>
              <input type="text" placeholder="e.g. Meeting at 5 pm" value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>

            <label className="nt3-field">
              <span>Message</span>
              <textarea rows={4} placeholder="Write what members should read" value={message} onChange={(event) => setMessage(event.target.value)} />
            </label>

            <div className="nt3-field">
              <span>Send to</span>
              <div className="nt3-seg" role="radiogroup" aria-label="Send to">
                <button type="button" role="radio" aria-checked={audience === "all"} className={audience === "all" ? "on" : ""} onClick={() => setAudience("all")}>
                  All members
                </button>
                <button type="button" role="radio" aria-checked={audience === "role"} className={audience === "role" ? "on" : ""} onClick={() => setAudience("role")}>
                  Selected roles
                </button>
                <button type="button" role="radio" aria-checked={audience === "users"} className={audience === "users" ? "on" : ""} onClick={() => setAudience("users")}>
                  Selected members
                </button>
              </div>
            </div>

            {audience === "role" ? (
              <div className="nt3-members">
                <div className="nt3-member-list">
                  {membersLoading ? <p className="nt3-muted">Loading roles...</p> : null}
                  {!membersLoading && roleOptions.length === 0 && !hasNoRoleMembers ? <p className="nt3-muted">No roles available.</p> : null}
                  {roleOptions.map((role) => (
                    <label key={role} className="nt3-member">
                      <input type="checkbox" checked={selectedRoles.includes(role)} onChange={(event) => toggleRole(role, event.target.checked)} />
                      <span>
                        <strong>{role}</strong>
                      </span>
                    </label>
                  ))}
                  {hasNoRoleMembers ? (
                    <label className="nt3-member">
                      <input type="checkbox" checked={includeNoRole} onChange={(event) => setIncludeNoRole(event.target.checked)} />
                      <span>
                        <strong>No role</strong>
                      </span>
                    </label>
                  ) : null}
                </div>
                <small className="nt3-muted">{selectedRoles.length + (includeNoRole ? 1 : 0)} selected</small>
              </div>
            ) : null}

            {audience === "users" ? (
              <div className="nt3-members">
                <label className="nt3-search">
                  <Search size={14} />
                  <input type="search" placeholder="Search by name or mobile" value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} />
                </label>
                <div className="nt3-member-list">
                  {membersLoading ? <p className="nt3-muted">Loading members...</p> : null}
                  {!membersLoading && visibleMembers.length === 0 ? <p className="nt3-muted">No members found.</p> : null}
                  {visibleMembers.map((item) => {
                    const id = memberKey(item);
                    return (
                      <label key={id || `${item.name}-${item.mobile}`} className="nt3-member">
                        <input type="checkbox" checked={selectedMemberIds.includes(id)} onChange={(event) => toggleMember(id, event.target.checked)} />
                        <span>
                          <strong>{item.name || "Unnamed Member"}</strong>
                          <small>{item.mobile || item.membership_no || "-"}</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
                <small className="nt3-muted">{selectedMemberIds.length} selected</small>
              </div>
            ) : null}

            <div className="nt3-field">
              <span>Show it for</span>
              <CustomSelect value={days} onChange={setDays} options={DURATION_OPTIONS} ariaLabel="Show it for" />
              <small className="nt3-note">Hidden from members after {formatExpiry(expiresAt)}.</small>
            </div>

            <div className="nt3-more">
              <button type="button" className="nt3-more-btn" aria-expanded={moreOpen} onClick={() => setMoreOpen((value) => !value)}>
                {moreOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                Open a page or link when tapped (optional)
              </button>
              {moreOpen ? (
                <CustomSelect value={clickAction} onChange={setClickAction} options={CLICK_ACTIONS} ariaLabel="Page to open when tapped" />
              ) : null}
            </div>
          </div>

          <div className="nt3-foot">
            <span className={canSend ? "nt3-hint ready" : "nt3-hint"}>{hint}</span>
            <div className="nt3-foot-actions">
              <button type="button" className="nt3-cancel" onClick={() => goBack(navigate, LIST_ROUTE)} disabled={saving}>
                Cancel
              </button>
              <button type="submit" className="nt3-send" style={sendStyle} disabled={!canSend}>
                {saving ? "Sending..." : "Send notification"}
              </button>
            </div>
          </div>
        </form>
      </section>
    </PageShell>
  );
}

export default NotificationCreatePage;
