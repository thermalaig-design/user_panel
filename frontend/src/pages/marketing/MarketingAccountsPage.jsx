import { useCallback, useEffect, useMemo, useState } from "react";
import { Info, Link2, X } from "lucide-react";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import EditingHeader from "../../components/common/EditingHeader";
import PageShell from "../../components/layout/PageShell";
import RootTopbar from "../../components/layout/RootTopbar";
import { getLoaderColor, readableTextOn, subscribeLoaderColor } from "../../utils/loaderTheme";
import {
  createMarketingAccount,
  deleteMarketingAccount,
  listMarketingAccounts,
  updateMarketingAccount
} from "../../services/marketingService";
import "./MarketingAccountsPage.css";

const EMPTY_FORM = {
  platform: "facebook",
  page_id: "",
  ad_account_id: "",
  page_access_token: "",
  ads_access_token: "",
  is_active: true
};

function getSelectedTrust() {
  try {
    return JSON.parse(localStorage.getItem("selectedTrust") || "null") || {};
  } catch {
    return {};
  }
}

function formatDateTime(value) {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// The API uses "meta" / "google_ads"; the form and create payload use "facebook" / "google".
const platformLabel = (platform) => (platform === "google_ads" || platform === "google" ? "Google" : "Meta");
const formPlatform = (platform) => (platform === "google_ads" || platform === "google" ? "google" : "facebook");

const STATUS_CLASS = { connected: "ok", pending: "warn", error: "bad", disabled: "off" };
function StatusBadge({ status }) {
  const key = String(status || "pending").toLowerCase();
  return (
    <span className={`ma-badge ma-badge-${STATUS_CLASS[key] || "warn"}`}>
      {key.charAt(0).toUpperCase() + key.slice(1)}
    </span>
  );
}

function TokenInput({ id, label, value, onChange, error, placeholder, disabled, savedNote }) {
  const [show, setShow] = useState(false); // purely client-side
  return (
    <div className="ma-field">
      <label htmlFor={id}>{label}</label>
      <div className="ma-token-wrap">
        <input
          id={id}
          type={show ? "text" : "password"}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete="new-password"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={Boolean(error)}
        />
        <button type="button" className="ma-link-btn" onClick={() => setShow((s) => !s)} disabled={disabled}>
          {show ? "Hide" : "Show"}
        </button>
      </div>
      {savedNote ? <p className="ma-saved">Token saved</p> : null}
      {error ? <p className="ma-error">{error}</p> : null}
    </div>
  );
}

function validate(form, isEdit) {
  const errors = {};
  const t = (v) => String(v || "").trim();
  if (!["facebook", "google"].includes(form.platform)) errors.platform = "Platform is required.";
  if (!t(form.ad_account_id)) errors.ad_account_id = "Ad Account ID is required.";
  if (form.platform === "facebook") {
    if (!t(form.page_id)) errors.page_id = "Page ID is required.";
  }
  if (!isEdit && !t(form.ads_access_token)) errors.ads_access_token = "Ads Access Token is required.";
  return errors;
}

// The selected app's applied theme color (kept in sync by ProtectedRoute).
function useThemeAccent() {
  const [color, setColor] = useState(getLoaderColor);
  useEffect(() => subscribeLoaderColor(() => setColor(getLoaderColor())), []);
  return color;
}

function HintsContent() {
  return (
    <>
      <h4>Where to find these</h4>
            <ul>
              <li><strong>Page ID</strong> - Facebook Page &rarr; About &rarr; Page transparency, or the number in the page URL.</li>
              <li><strong>Ad Account ID</strong> - Meta Ads Manager (act_&hellip;) or the 10-digit ID at the top of Google Ads.</li>
              <li><strong>Access tokens</strong> - Generated in Meta Business Settings (System users) or your Google Ads API credentials. Keep them private.</li>
            </ul>
    </>
  );
}

function MarketingAccountsPage() {
  const trust = useMemo(getSelectedTrust, []);
  const trustId = String(trust?.id || "").trim();
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(""); // row being toggled / deleted
  const accent = useThemeAccent();
  const accentStyle = accent ? { "--ma-accent": accent, "--ma-on-accent": readableTextOn(accent) } : undefined;
  const [hintsOpen, setHintsOpen] = useState(false);
  const isFacebook = form.platform === "facebook";

  const load = useCallback(async () => {
    if (!trustId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setAccounts(await listMarketingAccounts(trustId));
    } catch (err) {
      toast.error(err.message || "Could not load marketing accounts.");
    } finally {
      setLoading(false);
    }
  }, [trustId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!hintsOpen) return undefined;
    const onKey = (e) => e.key === "Escape" && setHintsOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hintsOpen]);

  const setField = (name) => (event) => {
    const value = event.target.value;
    setForm((f) => ({ ...f, [name]: value }));
    setErrors((e) => ({ ...e, [name]: undefined }));
  };

  const reset = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    setEditing(null);
  };

  const startEdit = (row) => {
    setEditing(row);
    setErrors({});
    setForm({
      platform: formPlatform(row.platform),
      page_id: row.page_id || "",
      ad_account_id: row.ad_account_id || "",
      page_access_token: "",
      ads_access_token: "",
      is_active: Boolean(row.is_active)
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const found = validate(form, Boolean(editing));
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    try {
      const pageToken = form.page_access_token.trim();
      const adsToken = form.ads_access_token.trim();
      const payload = {
        ad_account_id: form.ad_account_id.trim(),
        is_active: form.is_active,
        ...(isFacebook ? { page_id: form.page_id.trim() } : {}),
        // Empty token = keep the stored one, so the key is simply not sent.
        ...(isFacebook && pageToken ? { page_access_token: pageToken } : {}),
        ...(adsToken ? { ads_access_token: adsToken } : {})
      };
      const rows = editing
        ? await updateMarketingAccount(trustId, { id: editing.id, ...payload })
        : await createMarketingAccount(trustId, { platform: form.platform, ...payload });
      setAccounts(rows);
      toast.success(editing ? "Account updated successfully." : "Account saved successfully.");
      reset(); // also clears the token inputs
    } catch (err) {
      toast.error(err.message || "Could not save the account.");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (row) => {
    if (busyId) return;
    setBusyId(row.id);
    try {
      setAccounts(await updateMarketingAccount(trustId, { id: row.id, is_active: !row.is_active }));
      toast.success(row.is_active ? "Account deactivated." : "Account activated.");
    } catch (err) {
      toast.error(err.message || "Could not update the account.");
    } finally {
      setBusyId("");
    }
  };

  const removeAccount = async (row) => {
    if (busyId) return;
    const label = platformLabel(row.platform) + " account " + (row.ad_account_id || "");
    if (!window.confirm("Delete the " + label + "? This cannot be undone.")) return;
    setBusyId(row.id);
    try {
      setAccounts(await deleteMarketingAccount(trustId, row.id));
      if (editing?.id === row.id) reset();
      toast.success("Account deleted.");
    } catch (err) {
      toast.error(err.message || "Could not delete the account.");
    } finally {
      setBusyId("");
    }
  };

  return (
    <PageShell
      title="Marketing Accounts"
      headerContent={({ openMobileSidebar }) => (
        <RootTopbar title="Marketing Accounts" openMobileSidebar={openMobileSidebar} />
      )}
    >
      <div className="ma-page" style={accentStyle}>
        <EditingHeader showBanner={false} />

        <section className="ma-info">
          <div>
            <h3>Connect your ad accounts</h3>
            <p>Facebook and Google accounts added here are used to run marketing campaigns for your trust.</p>
          </div>
          <div className="ma-info-icon" aria-hidden="true"><Link2 size={44} strokeWidth={2.2} /></div>
        </section>

        <div className="ma-title-row">
          <h3 className="ma-section-title">{editing ? "Edit marketing account" : "Add marketing account"}</h3>
          <button type="button" className="ma-info-btn" aria-label="Where to find these" onClick={() => setHintsOpen(true)}>
            <Info size={18} />
          </button>
        </div>
        <div className="ma-grid">
          <form className="ma-card" onSubmit={submit} noValidate>
            <div className="ma-field">
              <span className="ma-label" id="ma-platform-label">Platform <span className="ma-req">*</span></span>
              <div className="ma-segment" role="group" aria-labelledby="ma-platform-label">
                {[["facebook", "Meta"], ["google", "Google"]].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={form.platform === value ? "active" : ""}
                    aria-pressed={form.platform === value}
                    disabled={Boolean(editing)}
                    onClick={() => {
                      setForm((f) => ({
                        ...f,
                        platform: value,
                        ...(value === "google" ? { page_id: "", page_access_token: "" } : {})
                      }));
                      setErrors({});
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {errors.platform ? <p className="ma-error">{errors.platform}</p> : null}
            </div>

            <div className="ma-row">
              <div className="ma-field">
                <label htmlFor="ma-page-id">Page ID{isFacebook ? <span className="ma-req"> *</span> : null}</label>
                <input
                  id="ma-page-id"
                  value={form.page_id}
                  onChange={setField("page_id")}
                  disabled={!isFacebook}
                  placeholder={isFacebook ? "e.g. 1029384756" : "Not needed for Google"}
                  aria-invalid={Boolean(errors.page_id)}
                />
                {errors.page_id ? <p className="ma-error">{errors.page_id}</p> : null}
              </div>
              <div className="ma-field">
                <label htmlFor="ma-ad-id">Ad Account ID <span className="ma-req">*</span></label>
                <input
                  id="ma-ad-id"
                  value={form.ad_account_id}
                  onChange={setField("ad_account_id")}
                  placeholder={isFacebook ? "e.g. act_123456789" : "e.g. 123-456-7890"}
                  aria-invalid={Boolean(errors.ad_account_id)}
                />
                {errors.ad_account_id ? <p className="ma-error">{errors.ad_account_id}</p> : null}
              </div>
            </div>

            <div className="ma-row">
              <TokenInput
                id="ma-page-token"
                label="Page Access Token"
                savedNote={Boolean(editing?.has_page_token) && isFacebook}
                value={form.page_access_token}
                onChange={setField("page_access_token")}
                error={errors.page_access_token}
                disabled={!isFacebook}
                placeholder={editing?.has_page_token ? "Leave blank to keep current" : isFacebook ? "Paste token (optional)" : "Not needed for Google"}
              />
              <TokenInput
                id="ma-ads-token"
                label={<>Ads Access Token{!editing ? <span className="ma-req"> *</span> : null}</>}
                savedNote={Boolean(editing?.has_ads_token)}
                value={form.ads_access_token}
                onChange={setField("ads_access_token")}
                error={errors.ads_access_token}
                placeholder={editing?.has_ads_token ? "Leave blank to keep current" : "Paste token"}
              />
            </div>
            <p className="ma-help">Tokens are masked after saving and can only be replaced, not viewed again.</p>

            <div className="ma-actions">
              <button type="button" className="ma-btn ma-btn-ghost" onClick={reset} disabled={saving}>Cancel</button>
              <button type="submit" className="ma-btn ma-btn-primary" disabled={saving || !trustId}>
                {saving ? <><span className="ma-spinner" aria-hidden="true" />Saving...</> : editing ? "Update account" : "Save account"}
              </button>
            </div>
          </form>

          <aside className="ma-card ma-hints ma-hints-desktop">
            <HintsContent />
          </aside>
        </div>

        <h3 className="ma-section-title">Connected accounts</h3>
        <section className="ma-card ma-table-card">
          <div className="ma-table-scroll">
            <table className="ma-table">
              <thead>
                <tr>
                  <th>Platform</th><th>Page ID</th><th>Ad Account ID</th><th>Status</th>
                  <th>Active</th><th>Updated</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="ma-empty">Loading accounts...</td></tr>
                ) : accounts.length === 0 ? (
                  <tr><td colSpan={7} className="ma-empty">No accounts connected yet</td></tr>
                ) : (
                  accounts.map((row) => (
                    <tr key={row.id}>
                      <td className="ma-cap">{platformLabel(row.platform)}</td>
                      <td>{row.platform === "google_ads" ? "-" : row.page_id || "-"}</td>
                      <td>{row.ad_account_id || "-"}</td>
                      <td><StatusBadge status={row.status} /></td>
                      <td>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(row.is_active)}
                          aria-label={(row.is_active ? "Deactivate " : "Activate ") + platformLabel(row.platform) + " account"}
                          className={row.is_active ? "ma-switch on" : "ma-switch"}
                          disabled={Boolean(busyId)}
                          onClick={() => toggleActive(row)}
                        >
                          <span />
                        </button>
                      </td>
                      <td>{formatDateTime(row.updated_at)}</td>
                      <td className="ma-row-actions">
                        <button type="button" className="ma-btn ma-btn-small" onClick={() => startEdit(row)} disabled={Boolean(busyId)}>Edit</button>
                        <button type="button" className="ma-btn ma-btn-small ma-btn-danger" onClick={() => removeAccount(row)} disabled={Boolean(busyId)}>Delete</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      {hintsOpen ? (
        <div className="ma-modal-overlay" onClick={() => setHintsOpen(false)}>
          <div className="ma-card ma-hints ma-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="ma-modal-close" aria-label="Close" onClick={() => setHintsOpen(false)}>
              <X size={18} />
            </button>
            <HintsContent />
          </div>
        </div>
      ) : null}
      <ToastContainer />
    </PageShell>
  );
}

export default MarketingAccountsPage;
