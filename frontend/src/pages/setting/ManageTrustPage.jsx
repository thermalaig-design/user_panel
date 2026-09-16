import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Image, Loader2, Lock, LogOut, Save, Share2, Trash2, Upload, Users } from "lucide-react";
import { FaFacebookF, FaInstagram, FaLinkedinIn, FaWhatsapp, FaYoutube } from "react-icons/fa";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTemplates } from "../../services/themeService";
import { fetchTrustPanelDetails, updateTrustPanelDetails } from "../../services/trustService";
import { prepareImageFileForUpload } from "../../utils/imageUpload";
import "./ManageTrustPage.css";

function getStoredTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function resolveTrustId(locationState) {
  return (
    locationState?.trustId ||
    locationState?.trust?.id ||
    localStorage.getItem("trustId") ||
    getStoredTrust()?.id ||
    ""
  );
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Unable to read selected logo."));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unable to prepare selected logo."));
    image.src = dataUrl;
  });
}

async function createSquareLogoDataUrl({ dataUrl, x, y, zoom }) {
  const image = await loadImage(dataUrl);
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  const imageWidth = image.naturalWidth || image.width;
  const imageHeight = image.naturalHeight || image.height;
  const baseScale = Math.min(size / imageWidth, size / imageHeight);
  const scale = baseScale * Number(zoom || 1);
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;
  const maxShiftX = Math.max(0, Math.abs(size - drawWidth) / 2);
  const maxShiftY = Math.max(0, Math.abs(size - drawHeight) / 2);
  const offsetX = (size - drawWidth) / 2 + (Number(x || 0) / 100) * maxShiftX;
  const offsetY = (size - drawHeight) / 2 + (Number(y || 0) / 100) * maxShiftY;

  context.clearRect(0, 0, size, size);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, offsetX, offsetY, drawWidth, drawHeight);
  return canvas.toDataURL("image/png");
}

function isValidOptionalHttpUrl(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return true;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeWhatsAppNumber(value) {
  return String(value || "").replace(/\D/g, "");
}

function buildWhatsAppLink(number, message) {
  const digits = normalizeWhatsAppNumber(number);
  const trimmedMessage = String(message || "").trim();
  if (!digits || !trimmedMessage) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(trimmedMessage)}`;
}

function parseWhatsAppLink(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return { number: "", message: "" };

  try {
    const url = new URL(trimmed);
    const hostname = url.hostname.replace(/^www\./i, "").toLowerCase();
    let number = "";

    if (hostname === "wa.me") {
      number = normalizeWhatsAppNumber(url.pathname.split("/").filter(Boolean)[0] || "");
    } else if (hostname === "api.whatsapp.com" || hostname === "web.whatsapp.com") {
      number = normalizeWhatsAppNumber(url.searchParams.get("phone") || "");
    }

    return {
      number,
      message: url.searchParams.get("text") || ""
    };
  } catch {
    return { number: "", message: "" };
  }
}

const SOCIAL_FIELDS = [
  { key: "instagramLink", label: "Instagram link", placeholder: "Enter your Instagram link" },
  { key: "facebookLink", label: "Facebook link", placeholder: "Enter your Facebook link" },
  { key: "linkedinLink", label: "LinkedIn link", placeholder: "Enter your LinkedIn link" },
  { key: "youtubeUrl", label: "YouTube URL", placeholder: "Enter your YouTube URL" }
];

const STORAGE_THEME_KEY = "selectedThemeTemplateId";

function getAppPreviewPalette(theme) {
  const config = theme?.theme_config || {};
  const sidebar = config.sidebar || {};
  const navbar = config.navbar || {};
  const pageBg = config.page_bg || {};
  const footer = config.footer || {};
  const heading = config.heading || {};
  const quickActions = config.quick_actions || {};
  const quickActionText = config.quick_actions_text || {};
  const appButtons = config.app_buttons || {};
  const buttons = config.buttons || {};
  const accent = config.accent || {};

  const panel = sidebar.bg_color_1 || sidebar.background || footer.bg_color_1 || footer.background || "#211f2a";
  const accentColor = appButtons.bg_color_1 || buttons.bg_color_1 || accent.bg_color_1 || navbar.bg_color_1 || "#d9a62c";
  const mutedAccent = appButtons.bg_color_2 || buttons.bg_color_2 || accent.bg_color_2 || "#8f6b19";
  const textColor = appButtons.text_color || quickActionText.color || quickActionText.text_color || heading.color || "#f4c044";

  return {
    panel,
    panelAlt: footer.bg_color_1 || footer.background || pageBg.bg_color_1 || panel,
    accent: accentColor,
    mutedAccent,
    text: textColor,
    chipBg: quickActions.bg_color_1 || quickActions.background || "rgba(167, 124, 34, 0.18)"
  };
}

function LogoAdjustModal({ crop, saving, onChange, onCancel, onApply }) {
  if (!crop?.dataUrl) return null;

  const previewStyle = {
    "--logo-crop-x": `${Number(crop.x || 0) * 0.35}%`,
    "--logo-crop-y": `${Number(crop.y || 0) * 0.35}%`,
    "--logo-crop-zoom": crop.zoom
  };

  return (
    <div className="manage-trust-modal-overlay" role="presentation" onClick={onCancel}>
      <div className="manage-trust-modal" role="dialog" aria-modal="true" aria-labelledby="logo-adjust-title" onClick={(event) => event.stopPropagation()}>
        <div className="manage-trust-modal-head">
          <div>
            <h2 id="logo-adjust-title">Adjust logo</h2>
            <p>Frame the image as a square logo.</p>
          </div>
          <button type="button" className="manage-trust-modal-close" onClick={onCancel} aria-label="Close">
            x
          </button>
        </div>

        <div className="manage-trust-crop-layout">
          <div className="manage-trust-crop-preview" style={previewStyle}>
            <img src={crop.dataUrl} alt="" />
          </div>

          <div className="manage-trust-crop-controls">
            <label>
              <span>Horizontal alignment</span>
              <input type="range" min="-100" max="100" step="1" value={crop.x} onChange={(event) => onChange({ x: Number(event.target.value) })} />
            </label>

            <label>
              <span>Vertical alignment</span>
              <input type="range" min="-100" max="100" step="1" value={crop.y} onChange={(event) => onChange({ y: Number(event.target.value) })} />
            </label>

            <label>
              <span>Zoom</span>
              <input type="range" min="1" max="3" step="0.01" value={crop.zoom} onChange={(event) => onChange({ zoom: Number(event.target.value) })} />
            </label>
          </div>
        </div>

        <div className="manage-trust-modal-actions">
          <button type="button" className="manage-trust-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="manage-trust-primary" onClick={onApply} disabled={saving}>
            {saving ? <Loader2 className="manage-trust-spin" size={17} /> : <Save size={17} />}
            Apply logo
          </button>
        </div>
      </div>
    </div>
  );
}

function RemoveLogoConfirmModal({ open, saving, onCancel, onConfirm }) {
  if (!open) return null;

  return (
    <div className="manage-trust-modal-overlay" role="presentation" onClick={onCancel}>
      <div className="manage-trust-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="remove-logo-title" onClick={(event) => event.stopPropagation()}>
        <div className="manage-trust-confirm-icon">
          <Trash2 size={22} />
        </div>
        <div className="manage-trust-confirm-copy">
          <h2 id="remove-logo-title">Remove logo?</h2>
          <p>The logo will be removed after you save the trust details.</p>
        </div>
        <div className="manage-trust-modal-actions">
          <button type="button" className="manage-trust-secondary" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="manage-trust-remove-logo confirm" onClick={onConfirm} disabled={saving}>
            <Trash2 size={16} />
            Remove logo
          </button>
        </div>
      </div>
    </div>
  );
}

function AppSidePreview({ appName, logoUrl, socials, palette, onLogoError }) {
  const [previewPrivacyEnabled, setPreviewPrivacyEnabled] = useState(false);
  const displayName = appName || "App name";
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase() || "AP";
  const socialItems = [
    { key: "instagram", active: socials.instagramLink, Icon: FaInstagram },
    { key: "facebook", active: socials.facebookLink, Icon: FaFacebookF },
    { key: "whatsapp", active: socials.whatsappLink, Icon: FaWhatsapp },
    { key: "linkedin", active: socials.linkedinLink, Icon: FaLinkedinIn },
    { key: "youtube", active: socials.youtubeUrl, Icon: FaYoutube }
  ].filter((item) => String(item.active || "").trim());
  const previewStyle = {
    "--app-preview-panel": palette.panel,
    "--app-preview-panel-alt": palette.panelAlt,
    "--app-preview-accent": palette.accent,
    "--app-preview-muted-accent": palette.mutedAccent,
    "--app-preview-text": palette.text,
    "--app-preview-chip-bg": palette.chipBg
  };

  return (
    <aside className="manage-trust-app-preview" aria-label="In app preview">
      <h2>In app preview</h2>
      <div className="manage-trust-phone" style={previewStyle}>
        <div className="manage-trust-phone-accent" />
        <div className="manage-trust-phone-close">x</div>

        <div className="manage-trust-phone-profile">
          <div className="manage-trust-phone-avatar">
            {logoUrl ? (
              <img src={logoUrl} alt="" onError={onLogoError} />
            ) : (
              <span>{initials}</span>
            )}
            <i />
          </div>
          <div className="manage-trust-phone-copy">
            <h3>{displayName}</h3>
            <div className="manage-trust-phone-chips">
              <span>BACKUP</span>
              <span>tg+</span>
            </div>
            <p>View & Edit Profile</p>
          </div>
          <ChevronRight size={18} className="manage-trust-phone-chevron" />
        </div>

        <div className="manage-trust-completion">
          <div>
            <span>Profile Completion</span>
            <strong>43%</strong>
          </div>
          <div className="manage-trust-progress">
            <span />
          </div>
        </div>

        <div className="manage-trust-phone-divider" />

        <div className="manage-trust-phone-menu">
          <div className="manage-trust-phone-row">
            <Users size={23} />
            <span>Other Membership Details</span>
            <em>6</em>
            <ChevronRight size={17} />
          </div>
          <div className="manage-trust-phone-row">
            <Lock size={23} />
            <span>Privacy Mode</span>
            <button
              type="button"
              className={`manage-trust-phone-toggle ${previewPrivacyEnabled ? "on" : ""}`}
              aria-label="Privacy mode toggle"
              aria-pressed={previewPrivacyEnabled}
              onClick={() => setPreviewPrivacyEnabled((current) => !current)}
            >
              <i />
            </button>
          </div>
          <div className="manage-trust-phone-row">
            <Share2 size={23} />
            <span>Share App</span>
          </div>
        </div>

        <div className="manage-trust-phone-footer">
          {socialItems.length > 0 ? (
            <div className="manage-trust-phone-socials">
              {socialItems.map(({ key, Icon }) => (
                <span className={`active ${key}`} key={key}>
                  <Icon aria-hidden="true" />
                </span>
              ))}
            </div>
          ) : null}
          <div className="manage-trust-phone-version">
            <span>VERSION 1.2</span>
            <span>Development Organization</span>
          </div>
          <div className="manage-trust-phone-logout">
            <LogOut size={22} />
            <strong>Logout</strong>
            <ChevronRight size={17} />
          </div>
        </div>
      </div>
    </aside>
  );
}

export default function ManageTrustPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationTrustId = resolveTrustId(location.state);
  const [trustId, setTrustId] = useState(locationTrustId);
  const [trust, setTrust] = useState(null);
  const [form, setForm] = useState({
    name: "",
    iconUrl: "",
    webAppUrl: "",
    instagramLink: "",
    facebookLink: "",
    whatsappLink: "",
    linkedinLink: "",
    youtubeUrl: ""
  });
  const [selectedLogoFile, setSelectedLogoFile] = useState(null);
  const [logoDataUrl, setLogoDataUrl] = useState("");
  const [whatsappDetails, setWhatsappDetails] = useState({ number: "", message: "" });
  const [appPrivacyEnabled, setAppPrivacyEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preparingLogo, setPreparingLogo] = useState(false);
  const [logoCrop, setLogoCrop] = useState(null);
  const [showRemoveLogoConfirm, setShowRemoveLogoConfirm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [imageFailed, setImageFailed] = useState(false);
  const [activeTheme, setActiveTheme] = useState(null);
  const logoInputRef = useRef(null);

  useEffect(() => {
    if (!locationTrustId) {
      navigate("/dashboard", { replace: true });
      return;
    }
    setTrustId(locationTrustId);
  }, [locationTrustId, navigate]);

  useEffect(() => {
    let active = true;

    const loadTrust = async () => {
      if (!locationTrustId) return;
      setLoading(true);
      setError("");
      setNotice("");

      try {
        const [data, templateData] = await Promise.all([
          fetchTrustPanelDetails(locationTrustId),
          fetchTemplates().catch(() => [])
        ]);
        if (!active) return;
        const storedTrust = getStoredTrust();
        const mergedTrust = String(storedTrust?.id || "") === String(locationTrustId || "")
          ? { ...storedTrust, ...data }
          : data;
        const activeTemplateId = mergedTrust?.template_id || localStorage.getItem(STORAGE_THEME_KEY) || "";
        const matchedTheme = (templateData || []).find((item) => String(item?.id || "") === String(activeTemplateId || ""));
        const loadedWhatsappLink = data?.whatsapp_link || "";
        setTrust(mergedTrust);
        setActiveTheme(matchedTheme || null);
        setForm({
          name: data?.name || "",
          iconUrl: data?.icon_url || "",
          webAppUrl: data?.web_app_url || "",
          instagramLink: data?.instagram_link || "",
          facebookLink: data?.facebook_link || "",
          whatsappLink: loadedWhatsappLink,
          linkedinLink: data?.linkedin_link || "",
          youtubeUrl: data?.youtube_url || ""
        });
        setWhatsappDetails(parseWhatsAppLink(loadedWhatsappLink));
        setAppPrivacyEnabled(String(data?.app_visibility || "public").toLowerCase() === "private");
        setImageFailed(false);
      } catch (err) {
        if (active) setError(err.message || "Unable to load trust details.");
      } finally {
        if (active) setLoading(false);
      }
    };

    loadTrust();
    return () => {
      active = false;
    };
  }, [locationTrustId]);

  const trimmedName = form.name.trim();
  const previewLogoUrl = logoDataUrl || form.iconUrl;
  const invalidSocialField = SOCIAL_FIELDS.find((field) => !isValidOptionalHttpUrl(form[field.key]));
  const canSave = useMemo(() => {
    return trimmedName.length > 0 && !saving && !loading;
  }, [loading, saving, trimmedName]);

  const handleChange = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
    setError("");
    setNotice("");
  };

  const handleWhatsappChange = (field) => (event) => {
    const value = event.target.value;
    const next = { ...whatsappDetails, [field]: value };
    const generatedLink = buildWhatsAppLink(next.number, next.message);
    setWhatsappDetails(next);
    setForm((currentForm) => ({ ...currentForm, whatsappLink: generatedLink }));
    setError("");
    setNotice("");
  };

  const handleLogoSelect = async (event) => {
    const file = event.target.files?.[0] || null;
    setError("");
    setNotice("");

    if (!file) return;

    const prepared = await prepareImageFileForUpload(file);
    if (prepared.error) {
      setError(prepared.error.message || "Unable to use selected logo.");
      event.target.value = "";
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(prepared.file);
      setLogoCrop({
        dataUrl,
        file: prepared.file,
        x: 0,
        y: 0,
        zoom: 1
      });
      setImageFailed(false);
    } catch (err) {
      setError(err.message || "Unable to use selected logo.");
      event.target.value = "";
    }
  };

  const handleApplyLogoCrop = async () => {
    if (!logoCrop?.dataUrl) return;
    setPreparingLogo(true);
    setError("");

    try {
      const croppedDataUrl = await createSquareLogoDataUrl(logoCrop);
      setSelectedLogoFile(logoCrop.file);
      setLogoDataUrl(croppedDataUrl);
      setLogoCrop(null);
      setImageFailed(false);
    } catch (err) {
      setError(err.message || "Unable to prepare selected logo.");
    } finally {
      setPreparingLogo(false);
    }
  };

  const handleCancelLogoCrop = () => {
    setLogoCrop(null);
    if (logoInputRef.current) {
      logoInputRef.current.value = "";
    }
  };

  const handleRemoveLogo = () => {
    setShowRemoveLogoConfirm(true);
  };

  const confirmRemoveLogo = () => {
    setForm((current) => ({ ...current, iconUrl: "" }));
    setSelectedLogoFile(null);
    setLogoDataUrl("");
    setImageFailed(false);
    setError("");
    setNotice("");
    setShowRemoveLogoConfirm(false);
    if (logoInputRef.current) {
      logoInputRef.current.value = "";
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!canSave) {
      if (!trimmedName) {
        setError("App name is required.");
        return;
      }
      return;
    }
    if (invalidSocialField) {
      setError(`${invalidSocialField.label} must start with http:// or https://.`);
      return;
    }
    if (!isValidOptionalHttpUrl(form.whatsappLink)) {
      setError("WhatsApp link must start with http:// or https://.");
      return;
    }
    const hasPartialWhatsappDetails = Boolean(whatsappDetails.number.trim() || whatsappDetails.message.trim()) && !form.whatsappLink.trim();
    if (hasPartialWhatsappDetails) {
      setError("Enter both WhatsApp number and WhatsApp message.");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const updatedTrust = await updateTrustPanelDetails(trustId, {
        name: trimmedName,
        iconUrl: form.iconUrl,
        iconDataUrl: logoDataUrl,
        iconFileName: selectedLogoFile?.name || "",
        instagramLink: form.instagramLink,
        facebookLink: form.facebookLink,
        whatsappLink: form.whatsappLink,
        linkedinLink: form.linkedinLink,
        youtubeUrl: form.youtubeUrl,
        appVisibility: appPrivacyEnabled ? "private" : "public"
      });
      setTrust(updatedTrust);
      const savedWhatsappLink = updatedTrust?.whatsapp_link || form.whatsappLink;
      setForm({
        name: updatedTrust?.name || trimmedName,
        iconUrl: updatedTrust?.icon_url || form.iconUrl,
        webAppUrl: updatedTrust?.web_app_url || form.webAppUrl,
        instagramLink: updatedTrust?.instagram_link || form.instagramLink,
        facebookLink: updatedTrust?.facebook_link || form.facebookLink,
        whatsappLink: savedWhatsappLink,
        linkedinLink: updatedTrust?.linkedin_link || form.linkedinLink,
        youtubeUrl: updatedTrust?.youtube_url || form.youtubeUrl
      });
      setWhatsappDetails(parseWhatsAppLink(savedWhatsappLink));
      setAppPrivacyEnabled(String(updatedTrust?.app_visibility || "public").toLowerCase() === "private");
      setSelectedLogoFile(null);
      setLogoDataUrl("");
      setImageFailed(false);
      setNotice("Trust details updated.");
    } catch (err) {
      setError(err.message || "Unable to update trust details.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      title="Manage App"
      hideMobileMenu
      headerContent={
        <div className="manage-trust-header module-page-header">
          <button type="button" className="manage-trust-back module-page-back" onClick={() => navigate("/setting")} aria-label="Back to settings">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Manage App</h2>
            <p>{loading ? "Loading..." : trust?.name || "Selected app"}</p>
          </div>
          <div className="manage-trust-header-actions">
            <button type="submit" form="manage-trust-form" className="manage-trust-primary" disabled={!canSave}>
              {saving ? <Loader2 className="manage-trust-spin" size={17} /> : <Save size={17} />}
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>
      }
    >
      <section className="manage-trust-shell">
        {error ? <div className="manage-trust-alert error">{error}</div> : null}
        {notice ? <div className="manage-trust-alert success">{notice}</div> : null}

        {loading ? (
          <div className="manage-trust-loader">
            <Loader2 className="manage-trust-spin" size={30} />
            <span>Loading trust details...</span>
          </div>
        ) : (
        <div className="manage-trust-content">
          <form id="manage-trust-form" className="manage-trust-form" onSubmit={handleSubmit}>
            <div className="manage-trust-form-privacy">
              <span>App privacy</span>
              <button
                type="button"
                className={`manage-trust-toggle ${appPrivacyEnabled ? "on" : ""}`}
                aria-label={appPrivacyEnabled ? "Disable app privacy" : "Enable app privacy"}
                aria-pressed={appPrivacyEnabled}
                onClick={() => setAppPrivacyEnabled((current) => !current)}
              >
                <span className="manage-trust-toggle-knob" />
              </button>
            </div>

            <div className="manage-trust-preview-panel">
              <div className="manage-trust-logo-frame">
                {previewLogoUrl && !imageFailed ? (
                  <img src={previewLogoUrl} alt={`${trimmedName || "App"} logo`} onError={() => setImageFailed(true)} />
                ) : (
                  <div className="manage-trust-logo-empty">
                    <Image size={30} />
                  </div>
                )}
              </div>
              <div className="manage-trust-field manage-trust-logo-controls">
                <span>Logo image</span>
                <div className="manage-trust-upload-row">
                  <label className="manage-trust-upload-btn">
                    <Upload size={17} />
                    Choose logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleLogoSelect}
                      disabled={loading || saving}
                      ref={logoInputRef}
                    />
                  </label>
                  {previewLogoUrl ? (
                    <button type="button" className="manage-trust-remove-logo" onClick={handleRemoveLogo} disabled={saving}>
                      <Trash2 size={16} />
                      Remove logo
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="manage-trust-fields">
              <label className="manage-trust-field">
                <span>App name</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={handleChange("name")}
                  placeholder="Enter app name"
                  disabled={loading || saving}
                  maxLength={120}
                />
              </label>

              <div className="manage-trust-social-grid">
                {SOCIAL_FIELDS.map((field) => (
                  <label className="manage-trust-field" key={field.key}>
                    <span>{field.label}</span>
                    <input
                      type="url"
                      value={form[field.key]}
                      onChange={handleChange(field.key)}
                      placeholder={field.placeholder}
                      disabled={loading || saving}
                    />
                  </label>
                ))}
                <label className="manage-trust-field">
                  <span>WhatsApp number</span>
                  <input
                    type="tel"
                    value={whatsappDetails.number}
                    onChange={handleWhatsappChange("number")}
                    placeholder="919876543210"
                    disabled={loading || saving}
                    inputMode="tel"
                  />
                </label>
                <label className="manage-trust-field">
                  <span>WhatsApp message</span>
                  <textarea
                    value={whatsappDetails.message}
                    onChange={handleWhatsappChange("message")}
                    placeholder="Hi, I want to know more about your app."
                    disabled={loading || saving}
                    rows={3}
                  />
                </label>
                <label className="manage-trust-field manage-trust-whatsapp-link-field">
                  <span>WhatsApp link</span>
                  <input
                    type="url"
                    value={form.whatsappLink}
                    placeholder="Enter your number and message in above fields"
                    readOnly
                    disabled={loading || saving}
                  />
                </label>
              </div>

            </div>
          </form>
          <AppSidePreview
            appName={trimmedName}
            logoUrl={previewLogoUrl && !imageFailed ? previewLogoUrl : ""}
            socials={form}
            palette={getAppPreviewPalette(activeTheme)}
            onLogoError={() => setImageFailed(true)}
          />
        </div>
        )}
      </section>
      <LogoAdjustModal
        crop={logoCrop}
        saving={preparingLogo}
        onChange={(updates) => setLogoCrop((current) => ({ ...(current || {}), ...updates }))}
        onCancel={handleCancelLogoCrop}
        onApply={handleApplyLogoCrop}
      />
      <RemoveLogoConfirmModal
        open={showRemoveLogoConfirm}
        saving={saving}
        onCancel={() => setShowRemoveLogoConfirm(false)}
        onConfirm={confirmRemoveLogo}
      />
    </PageShell>
  );
}
