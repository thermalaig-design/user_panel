import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronRight, Copy, Eye, Loader2, Lock, LogOut, MessageCircle, Save, Share2, Trash2, Upload, Users, Menu, X } from "lucide-react";
import { FaFacebookF, FaInstagram, FaLinkedinIn, FaWhatsapp, FaYoutube } from "react-icons/fa";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchCustomThemes, fetchTemplates } from "../../services/themeService";
import { fetchTrustPanelDetails, updateTrustPanelDetails } from "../../services/trustService";
import { prepareImageFileForUpload } from "../../utils/imageUpload";
import { getCachedPageData, setCachedPageData, invalidateCachedPageData } from "../../lib/trustPageDataCache";
import "./ManageTrustPage.css";
import { goBack } from "../../utils/navigation";

const MANAGE_TRUST_CACHE_NS = "manage-trust-page";
const DESKTOP_QUERY = "(min-width: 901px)";

// Desktop gets the card layout; phones keep the original single form.
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => setIsDesktop(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return isDesktop;
}

const DESKTOP_SOCIAL_ICONS = {
  instagramLink: FaInstagram,
  facebookLink: FaFacebookF,
  linkedinLink: FaLinkedinIn,
  youtubeUrl: FaYoutube
};

const DESKTOP_SOCIAL_PLACEHOLDERS = {
  instagramLink: "https://instagram.com/yourpage",
  facebookLink: "https://facebook.com/yourpage",
  linkedinLink: "https://linkedin.com/company/...",
  youtubeUrl: "https://youtube.com/@yourchannel"
};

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
  const baseScale = Math.max(size / imageWidth, size / imageHeight);
  const scale = baseScale * Number(zoom || 1);
  const drawWidth = imageWidth * scale;
  const drawHeight = imageHeight * scale;
  const maxShiftX = Math.abs(size - drawWidth) / 2;
  const maxShiftY = Math.abs(size - drawHeight) / 2;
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

const DEFAULT_WHATSAPP_MESSAGE = "Hi, I’d like to know more about your services.";

const STORAGE_THEME_KEY = "selectedThemeTemplateId";

// Same sidebar colours the Theme page's live preview uses.
function getAppPreviewPalette(theme) {
  const config = theme?.theme_config || {};
  const sidebar = config.sidebar || {};
  const primary = config.primary_color || "#2563eb";
  const panel = sidebar.bg_color_1 || "#0f172a";
  const button = sidebar.button_color || primary;

  return {
    panel,
    panelAlt: sidebar.bg_color_2 || panel,
    accent: button,
    mutedAccent: button,
    text: sidebar.text_color || "#ffffff",
    chipBg: button,
    chipText: sidebar.button_text_color || "#ffffff"
  };
}

const LOGO_MIN_ZOOM = 0.1;
const LOGO_MAX_ZOOM = 6;

function clampValue(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// How far (as a fraction of the square frame) the image can shift each way at
// the given zoom - the same maxShift createSquareLogoDataUrl uses, so a drag in
// the preview maps 1:1 to what Apply produces.
function getLogoMaxShiftFractions(naturalSize, zoom) {
  if (!naturalSize?.width || !naturalSize?.height) return null;
  const baseScale = Math.max(1 / naturalSize.width, 1 / naturalSize.height);
  const scale = baseScale * Number(zoom || 1);
  // Smaller than the frame: can move only inside it. Larger: always covers it.
  return {
    x: Math.abs(naturalSize.width * scale - 1) / 2,
    y: Math.abs(naturalSize.height * scale - 1) / 2
  };
}

function LogoAdjustModal({ crop, saving, onChange, onCancel, onApply }) {
  const frameRef = useRef(null);
  const cropRef = useRef(crop);
  cropRef.current = crop;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const naturalSizeRef = useRef(null);
  const [naturalSize, setNaturalSize] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const gestureRef = useRef({ pointers: new Map(), startX: 0, startY: 0, startZoom: 1, startCenter: { x: 0, y: 0 }, startDistance: 0, size: 1 });
  const hasImage = Boolean(crop?.dataUrl);

  useEffect(() => {
    if (!crop?.dataUrl) return undefined;
    let active = true;
    loadImage(crop.dataUrl)
      .then((image) => {
        if (!active) return;
        const size = { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
        naturalSizeRef.current = size;
        setNaturalSize(size);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [crop?.dataUrl]);

  // Native non-passive wheel listener: React's onWheel is passive, so a trackpad
  // pinch (ctrl+wheel) would zoom the whole page instead of the logo.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !hasImage) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      if (savingRef.current) return;
      const delta = event.ctrlKey ? clampValue(-event.deltaY * 0.01, -0.2, 0.2) : event.deltaY > 0 ? -0.08 : 0.08;
      onChangeRef.current({ zoom: clampValue(Number(cropRef.current.zoom || 1) + delta, LOGO_MIN_ZOOM, LOGO_MAX_ZOOM) });
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [hasImage]);

  if (!crop?.dataUrl) return null;

  const getPoints = () => Array.from(gestureRef.current.pointers.values());
  const getCenter = (points) => ({
    x: points.reduce((sum, point) => sum + point.x, 0) / (points.length || 1),
    y: points.reduce((sum, point) => sum + point.y, 0) / (points.length || 1)
  });
  const getDistance = (points) => (points.length < 2 ? 0 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y));

  const resetBaseline = (frame) => {
    const gesture = gestureRef.current;
    const points = getPoints();
    gesture.startX = Number(cropRef.current.x || 0);
    gesture.startY = Number(cropRef.current.y || 0);
    gesture.startZoom = Number(cropRef.current.zoom || 1);
    gesture.startCenter = getCenter(points);
    gesture.startDistance = getDistance(points);
    gesture.size = frame?.clientWidth || 1;
  };

  const handlePointerDown = (event) => {
    if (saving) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    gestureRef.current.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    resetBaseline(event.currentTarget);
    setIsDragging(true);
  };

  const handlePointerMove = (event) => {
    const gesture = gestureRef.current;
    if (saving || !gesture.pointers.has(event.pointerId)) return;
    event.preventDefault();
    gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    const points = getPoints();
    const center = getCenter(points);
    const zoom = points.length >= 2 && gesture.startDistance > 0
      ? clampValue(gesture.startZoom * (getDistance(points) / gesture.startDistance), LOGO_MIN_ZOOM, LOGO_MAX_ZOOM)
      : gesture.startZoom;

    // The image follows the finger: convert the pixel drag into the -100..100
    // alignment units using the real max shift at the current zoom.
    const maxShift = getLogoMaxShiftFractions(naturalSizeRef.current, zoom);
    const dxFraction = (center.x - gesture.startCenter.x) / gesture.size;
    const dyFraction = (center.y - gesture.startCenter.y) / gesture.size;
    onChangeRef.current({
      zoom,
      x: maxShift?.x ? clampValue(gesture.startX + (dxFraction / maxShift.x) * 100, -100, 100) : gesture.startX,
      y: maxShift?.y ? clampValue(gesture.startY + (dyFraction / maxShift.y) * 100, -100, 100) : gesture.startY
    });
  };

  const handlePointerEnd = (event) => {
    const gesture = gestureRef.current;
    if (!gesture.pointers.has(event.pointerId)) return;
    gesture.pointers.delete(event.pointerId);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (gesture.pointers.size > 0) {
      // One finger lifted mid-pinch: re-baseline so the image doesn't jump.
      queueMicrotask(() => resetBaseline(event.currentTarget));
      return;
    }
    setIsDragging(false);
  };

  // Lay the image out exactly like createSquareLogoDataUrl does (cover scale *
  // zoom, centered, shifted by x/y of the max shift), as fractions of the frame,
  // so the preview shows - and dragging reveals - the same pixels Apply saves.
  let previewImageStyle = { visibility: "hidden" };
  if (naturalSize?.width && naturalSize?.height) {
    const baseScale = Math.max(1 / naturalSize.width, 1 / naturalSize.height);
    const scale = baseScale * Number(crop.zoom || 1);
    const drawW = naturalSize.width * scale;
    const drawH = naturalSize.height * scale;
    const maxShiftX = Math.abs(1 - drawW) / 2;
    const maxShiftY = Math.abs(1 - drawH) / 2;
    previewImageStyle = {
      width: `${drawW * 100}%`,
      height: `${drawH * 100}%`,
      left: `${((1 - drawW) / 2 + (Number(crop.x || 0) / 100) * maxShiftX) * 100}%`,
      top: `${((1 - drawH) / 2 + (Number(crop.y || 0) / 100) * maxShiftY) * 100}%`
    };
  }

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
          <div
            ref={frameRef}
            className={`manage-trust-crop-preview is-draggable${isDragging ? " is-dragging" : ""}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            role="presentation"
          >
            <img src={crop.dataUrl} alt="" draggable={false} style={previewImageStyle} />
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
              <input type="range" min="0.1" max="6" step="0.01" value={crop.zoom} onChange={(event) => onChange({ zoom: Number(event.target.value) })} />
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

function AppSidePreview({ socials, palette, desktop = false }) {
  const [previewPrivacyEnabled, setPreviewPrivacyEnabled] = useState(false);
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
    "--app-preview-chip-bg": palette.chipBg,
    "--app-preview-chip-text": palette.chipText
  };

  return (
    <aside className="manage-trust-app-preview" aria-label="In app preview">
      {desktop ? (
        <div className="mt2-preview-head">
          <strong>Live preview</strong>
          <span>Updates as you type</span>
        </div>
      ) : (
        <h2>In app preview</h2>
      )}
      <div className="manage-trust-phone" style={previewStyle}>
        <div className="manage-trust-phone-accent" />
        <div className="manage-trust-phone-close">x</div>

        <div className="manage-trust-phone-profile">
          <div className="manage-trust-phone-avatar">
            <span>M</span>
            <i />
          </div>
          <div className="manage-trust-phone-copy">
            <h3>Member Name</h3>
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
  const [whatsappDetails, setWhatsappDetails] = useState({
    number: "",
    message: DEFAULT_WHATSAPP_MESSAGE
  });
  // Message defaults to non-empty text, so the partial-details check below
  // must only fire once the user has actually edited one of these fields -
  // not just because that default is always present.
  const [whatsappTouched, setWhatsappTouched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preparingLogo, setPreparingLogo] = useState(false);
  const [logoCrop, setLogoCrop] = useState(null);
  const [showRemoveLogoConfirm, setShowRemoveLogoConfirm] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [imageFailed, setImageFailed] = useState(false);
  const [activeTheme, setActiveTheme] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const isDesktop = useIsDesktop();
  const logoInputRef = useRef(null);

  useEffect(() => {
    if (!locationTrustId) {
      navigate("/dashboard", { replace: true });
      return;
    }
    setTrustId(locationTrustId);
  }, [locationTrustId, navigate]);

  const applyTrustData = (data, templateData, customThemes = []) => {
    const storedTrust = getStoredTrust();
    const mergedTrust = String(storedTrust?.id || "") === String(locationTrustId || "")
      ? { ...storedTrust, ...data }
      : data;
    const activeTemplateId = mergedTrust?.template_id || localStorage.getItem(STORAGE_THEME_KEY) || "";
    // Same resolution order as the loader colour: applied custom theme, then a
    // custom theme matching the template id, then the preset template.
    const sameId = (item) => activeTemplateId && String(item?.id || "") === String(activeTemplateId);
    const matchedTheme =
      (customThemes || []).find((item) => item?.is_applied) ||
      (customThemes || []).find(sameId) ||
      (templateData || []).find(sameId);
    const loadedWhatsappLink = data?.whatsapp_link || "";
    const parsedWhatsapp = parseWhatsAppLink(loadedWhatsappLink);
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
    setWhatsappDetails({
      number: parsedWhatsapp.number,
      message: parsedWhatsapp.message || DEFAULT_WHATSAPP_MESSAGE
    });
    setImageFailed(false);
    setDirty(false);
  };

  useEffect(() => {
    let active = true;

    const loadTrust = async () => {
      if (!locationTrustId) return;
      setError("");
      setNotice("");

      const cached = getCachedPageData(MANAGE_TRUST_CACHE_NS, locationTrustId);
      if (cached) {
        applyTrustData(cached.data, cached.templateData, cached.customThemes);
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const [data, templateData, customThemes] = await Promise.all([
          fetchTrustPanelDetails(locationTrustId),
          fetchTemplates().catch(() => []),
          fetchCustomThemes(locationTrustId).catch(() => [])
        ]);
        if (!active) return;
        applyTrustData(data, templateData, customThemes);
        setCachedPageData(MANAGE_TRUST_CACHE_NS, locationTrustId, { data, templateData, customThemes });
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
    setDirty(true);
    setError("");
    setNotice("");
  };

  const handleWhatsappChange = (field) => (event) => {
    // Digits only for the number field - WhatsApp numbers can't contain
    // letters, and E.164 numbers top out at 15 digits.
    const value = field === "number" ? event.target.value.replace(/\D/g, "").slice(0, 15) : event.target.value;
    const next = { ...whatsappDetails, [field]: value };
    const generatedLink = buildWhatsAppLink(next.number, next.message);
    setWhatsappDetails(next);
    setWhatsappTouched(true);
    setForm((currentForm) => ({ ...currentForm, whatsappLink: generatedLink }));
    setDirty(true);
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
      setDirty(true);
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
    setDirty(true);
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

  const handleCopyWhatsappLink = async () => {
    if (!form.whatsappLink) return;
    try {
      await navigator.clipboard.writeText(form.whatsappLink);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1600);
    } catch {
      window.prompt("Copy WhatsApp link", form.whatsappLink);
    }
  };

  const socialAddedCount = SOCIAL_FIELDS.filter((field) => String(form[field.key] || "").trim()).length;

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
    const hasPartialWhatsappDetails = whatsappTouched && Boolean(whatsappDetails.number.trim() || whatsappDetails.message.trim()) && !form.whatsappLink.trim();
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
        youtubeUrl: form.youtubeUrl
      });
      setTrust(updatedTrust);
      invalidateCachedPageData(MANAGE_TRUST_CACHE_NS, trustId);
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
      setSelectedLogoFile(null);
      setLogoDataUrl("");
      setImageFailed(false);
      setDirty(false);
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
      headerContent={({ openMobileSidebar }) => (
        <div className="manage-trust-header module-page-header">
          <button type="button" className="manage-trust-back module-page-back" onClick={() => goBack(navigate, "/setting")} aria-label="Back to settings">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Manage App</h2>
            <p className="mt2-header-sub">{loading ? "Loading..." : trust?.name || "Selected app"}</p>
          </div>
          <button type="button" className="module-page-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
          <div className="manage-trust-header-actions">
            {!loading ? <span className={dirty ? "mt2-save-state dirty" : "mt2-save-state"}>{dirty ? "Unsaved changes" : "All changes saved"}</span> : null}
            <button type="submit" form="manage-trust-form" className="manage-trust-primary" disabled={!canSave}>
              {saving ? <Loader2 className="manage-trust-spin" size={17} /> : <Save size={17} />}
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>
      )}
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
          <form id="manage-trust-form" className="manage-trust-form mt2-form" onSubmit={handleSubmit}>
              <>
                <section className="mt2-card">
                  <div className="mt2-card-head">
                    <div>
                      <h3>App identity</h3>
                      <p>The logo and name members see on their phone.</p>
                    </div>
                    <button type="button" className="mt2-preview-btn" onClick={() => setPreviewOpen(true)}>
                      <Eye size={16} />
                      Preview
                    </button>
                  </div>
                  <div className="mt2-identity">
                    <div className="mt2-logo">
                      {previewLogoUrl && !imageFailed ? (
                        <img src={previewLogoUrl} alt={`${trimmedName || "App"} logo`} onError={() => setImageFailed(true)} />
                      ) : (
                        <span>{(trimmedName || "A").charAt(0).toUpperCase()}</span>
                      )}
                    </div>
                    <div className="mt2-identity-fields">
                      <label className="mt2-field">
                        <span>
                          App name <em>*</em>
                        </span>
                        <input
                          type="text"
                          value={form.name}
                          onChange={handleChange("name")}
                          placeholder="Enter app name"
                          disabled={loading || saving}
                          maxLength={120}
                        />
                      </label>
                      <div className="mt2-logo-actions">
                        <label className="mt2-btn">
                          <Upload size={15} />
                          {previewLogoUrl ? "Change logo" : "Add logo"}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            onChange={handleLogoSelect}
                            disabled={loading || saving}
                            ref={logoInputRef}
                          />
                        </label>
                        {previewLogoUrl ? (
                          <button type="button" className="mt2-link-danger" onClick={handleRemoveLogo} disabled={saving}>
                            Remove<span className="mt2-phone-only"> logo</span>
                          </button>
                        ) : null}
                        <small>Square image · PNG or JPG</small>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="mt2-card">
                  <div className="mt2-card-head">
                    <div>
                      <h3>Social links</h3>
                      <p>Only the links you fill in show up in the app.</p>
                    </div>
                    <span className="mt2-badge">
                      {socialAddedCount} of {SOCIAL_FIELDS.length} added
                    </span>
                  </div>
                  <div className="mt2-grid">
                    {SOCIAL_FIELDS.map((field) => {
                      const SocialIcon = DESKTOP_SOCIAL_ICONS[field.key];
                      return (
                        <label className="mt2-field" key={field.key}>
                          <span>{field.label.replace(/ (link|URL)$/i, "")}</span>
                          <div className="mt2-input-icon">
                            {SocialIcon ? (
                              <i aria-hidden="true">
                                <SocialIcon />
                              </i>
                            ) : null}
                            <input
                              type="url"
                              value={form[field.key]}
                              onChange={handleChange(field.key)}
                              placeholder={DESKTOP_SOCIAL_PLACEHOLDERS[field.key] || field.placeholder}
                              disabled={loading || saving}
                            />
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </section>

                <section className="mt2-card">
                  <div className="mt2-card-head">
                    <div className="mt2-card-title-icon">
                      <span className="mt2-wa-icon" aria-hidden="true">
                        <MessageCircle size={18} />
                      </span>
                      <div>
                        <h3>WhatsApp contact</h3>
                        <p>Members tap a button in the app to message you with this text.</p>
                      </div>
                    </div>
                  </div>
                  <div className="mt2-grid">
                    <label className="mt2-field">
                      <span>WhatsApp number</span>
                      <input
                        type="tel"
                        value={whatsappDetails.number}
                        onChange={handleWhatsappChange("number")}
                        placeholder="919876543210"
                        disabled={loading || saving}
                        inputMode="tel"
                      />
                      <small>Country code first, no + or spaces</small>
                    </label>
                    <label className="mt2-field">
                      <span>First message</span>
                      <textarea
                        value={whatsappDetails.message}
                        onChange={handleWhatsappChange("message")}
                        placeholder={DEFAULT_WHATSAPP_MESSAGE}
                        disabled={loading || saving}
                        rows={3}
                      />
                    </label>
                  </div>
                  <div className="mt2-wa-link">
                    <div>
                      <strong>Link made for you</strong>
                      <span>{form.whatsappLink || "Add a number above and the link appears here"}</span>
                    </div>
                    <button type="button" className="mt2-btn" onClick={handleCopyWhatsappLink} disabled={!form.whatsappLink}>
                      {linkCopied ? <Check size={15} /> : <Copy size={15} />}
                      {linkCopied ? "Copied" : "Copy"}
                    </button>
                  </div>
                </section>
              </>
          </form>
          {isDesktop ? (
            <AppSidePreview
              socials={form}
              palette={getAppPreviewPalette(activeTheme)}
              desktop
            />
          ) : null}
        </div>
        )}
      </section>
      {!loading ? (
        <div className="mt2-mobile-bar">
          <span className={dirty ? "dirty" : ""}>{dirty ? "Unsaved changes" : "All saved"}</span>
          <button type="submit" form="manage-trust-form" className="manage-trust-primary" disabled={!canSave}>
            {saving ? <Loader2 className="manage-trust-spin" size={17} /> : null}
            {saving ? "Saving..." : "Save changes"}
          </button>
        </div>
      ) : null}
      {previewOpen && !isDesktop ? (
        <div className="mt2-preview-sheet" role="dialog" aria-modal="true" aria-label="App preview" onClick={() => setPreviewOpen(false)}>
          <div className="mt2-preview-sheet-body" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="mt2-preview-close" onClick={() => setPreviewOpen(false)} aria-label="Close preview">
              <X size={18} />
            </button>
            <AppSidePreview socials={form} palette={getAppPreviewPalette(activeTheme)} />
          </div>
        </div>
      ) : null}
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
