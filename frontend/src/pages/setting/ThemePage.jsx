import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, Eye, Loader2, Palette, Pencil, Plus } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTrustDetails, fetchTrustPanelDetails } from "../../services/trustService";
import {
  assignTemplateToTrust,
  createCustomTheme,
  fetchCustomTheme,
  fetchCustomThemes,
  updateCustomTheme
} from "../../services/themeService";
import ThemeLivePreview from "./ThemeLivePreview";
import "./ThemePage.css";

const STORAGE_THEME_KEY = "selectedThemeTemplateId";
const SETU_TRUST_ID = "7dfd3e03-7ff9-4543-9485-e169a4586738";

const HOME_LAYOUT_OPTIONS = [
  { key: "marquee", label: "Marquee" },
  { key: "sponsors", label: "Sponsors" },
  { key: "gallery", label: "Gallery" },
  { key: "App Gallery", label: "App Gallery" },
  { key: "Product", label: "Product" }
];
// Home features the RPC returns that aren't arrangeable home sections, so the
// theme editor never offers them (matched on lowercased feature name).
const EXCLUDED_LAYOUT_FEATURES = ["member banner"];
// Feature names whose saved home_layout key predates the feature-driven list;
// keeping these keys means already-saved themes still line up.
const FEATURE_LAYOUT_KEYS = {
  gallery: "gallery",
  sponsors: "sponsors",
  marquee: "marquee",
  "app gallery": "App Gallery",
  products: "Product"
};
// Layout keys rendered as full-width home sections; any other feature is a
// quick-action style tile.
const SECTION_LAYOUT_KEYS = ["gallery", "sponsors", "marquee", "App Gallery", "Product", "Directory", "Member banner"];
const LAYOUT_MODE_SECTIONS = ["gallery", "sponsors", "App Gallery", "Product", "Directory", "Member banner"];
// Sections that still auto-include like a tile (always on unless removed),
// but keep their own box-vs-content choice - defaults to box on first add so
// existing behavior (a plain tile) doesn't change until an admin opts in.
const AUTO_INCLUDE_BOX_DEFAULT_SECTIONS = ["Product", "Directory"];
// Quick Action isn't backed by a real feature toggle - it's a hardcoded,
// always-on tile so admins can position it among the other home sections.
const QUICK_ACTION_LAYOUT_KEY = "Quick Action";
const QUICK_ACTION_LAYOUT_OPTION = {
  key: QUICK_ACTION_LAYOUT_KEY,
  label: "Quick Action",
  sublabel: "Quick Action",
  builtIn: true,
  autoInclude: true,
  modes: [],
  kind: "tile"
};
const LAYOUT_MODE_OPTIONS = [
  { value: "content", label: "Content" },
  { value: "box", label: "Box" }
];
const ANIMATION_TARGETS = [
  { key: "cards", label: "Cards" },
  { key: "navbar", label: "Navbar" },
  { key: "gallery", label: "Gallery" }
];
const ANIMATION_OPTIONS = [
  { value: "", label: "None" },
  { value: "fadeUp", label: "Fade Up" },
  { value: "fadeSlideDown", label: "Fade Slide Down" },
  { value: "zoomIn", label: "Zoom In" }
];
const TEMPLATE_KEY_OPTIONS = ["mahila"];

function formatTemplateCount(count) {
  return `${count} ${count === 1 ? "template" : "templates"}`;
}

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

function resolveTrustName(trust) {
  return trust?.name || "Selected Trust";
}

// Custom themes (created via the theme_create/theme_update RPC) already
// carry is_mine/is_applied from the backend.
function normalizeCustomThemeList(items) {
  return (items || []).map((item) => ({
    ...item,
    is_my: Boolean(item?.is_mine),
    is_setu: !item?.is_mine,
    is_custom: true
  }));
}

function getPreviewPalette(theme) {
  const config = theme?.theme_config || {};
  const sidebar = config.sidebar || {};
  const navbar = config.navbar || {};
  const pageBg = config.page_bg || {};
  const footer = config.footer || {};
  const card = config.card || {};
  const heading = config.heading || {};
  const subheading = config.subheading || {};
  const quickActions = config.quick_actions || {};
  const quickActionText = config.quick_actions_text || {};
  const appButtons = config.app_buttons || {};
  const buttons = config.buttons || {};
  const accent = config.accent || {};
  const primary = config.primary_color || config.accent_color || "";
  const secondary = config.secondary_color || "";
  const navbarBg = config.navbar_bg || "";
  const accentBg = config.accent_bg || "";

  return {
    sidebar: sidebar.bg_color_1 || sidebar.background || accent.bg_color_1 || primary || "#a4ccea",
    navbar: navbar.bg_color_1 || navbar.background || navbarBg || accent.bg_color_2 || secondary || primary || "#1f296f",
    pageBg: pageBg.bg_color_1 || card.bg_color_1 || card.background || accentBg || "#f6f8fc",
    footer: footer.bg_color_1 || footer.background || navbar.bg_color_2 || secondary || "#1f296f",
    heading: heading.color || heading.text_color || config.heading_color || "#20160f",
    subheading: subheading.color || subheading.text_color || config.subheading_color || "#5f6677",
    quickActions: quickActions.bg_color_1 || quickActions.background || "#ffffff",
    quickActionText: quickActionText.color || quickActionText.text_color || appButtons.text_color || heading.color || "#20160f",
    button: appButtons.bg_color_1 || buttons.bg_color_1 || accent.bg_color_1 || primary || "#4a42e8",
    buttonText: appButtons.text_color || buttons.text_color || accent.text_color || "#ffffff",
    buttonAlt: appButtons.bg_color_2 || buttons.bg_color_2 || accent.bg_color_2 || secondary || "#ff7a1a",
    buttonAltText: appButtons.text_color_2 || buttons.text_color_2 || accent.text_color_2 || "#ffffff",
    homeFooterText: footer.text_color || footer.color || appButtons.text_color || heading.color || "#20160f",
    text: config.text_color || "#1f2937"
  };
}

function ThemeCard({ theme, active, trustName, layoutOptions, onView, onApply, onEdit }) {
  const palette = getPreviewPalette(theme);
  const cardTitle = theme.name || "Unnamed Theme";
  const orgName = trustName || "Org Name";
  const canEdit = theme.is_custom && theme.is_my;
  const optionKeys = new Set((layoutOptions || []).map((opt) => opt.key));
  const cardHomeLayout = [...new Set(theme.home_layout || [])].filter((key) => optionKeys.has(key));

  return (
    <article className={active ? "theme-card active" : "theme-card"}>
      <div
        className="theme-card-preview"
        role="button"
        tabIndex={0}
        onClick={onView}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onView();
          }
        }}
        aria-label={`View ${cardTitle}`}
      >
        <div className="theme-card-preview-shell">
          <div className="theme-card-preview-live">
            <ThemeLivePreview
              themeConfig={theme.theme_config}
              homeLayout={cardHomeLayout}
              layoutOptions={layoutOptions}
              homeLayoutModes={theme.home_layout_modes || {}}
              animations={theme.animations || {}}
              trustName={orgName}
              compact
            />
          </div>
        </div>
      </div>

      <div className="theme-card-body">
        <div className="theme-card-top">
          <div>
            <h3 style={{ color: palette.heading }}>{cardTitle}</h3>
          </div>
          <div className="theme-card-badges">
            <span className={theme.is_my ? "theme-badge my" : "theme-badge setu"}>{theme.is_my ? "MY" : "SETU"}</span>
          </div>
        </div>

        <div className="theme-card-actions">
          <button type="button" className={active ? "theme-action applied" : "theme-action apply"} onClick={onApply}>
            {active ? <Check size={16} /> : null}
            {active ? "Applied" : "Apply"}
          </button>
          <button type="button" className="theme-action ghost" onClick={onView}>
            <Eye size={16} />
            View Theme
          </button>
          {canEdit ? (
            <button type="button" className="theme-action ghost" onClick={onEdit}>
              <Pencil size={16} />
              Edit
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function ThemePickRow({ theme, active, showBadge, onView, onApply, onEdit }) {
  const palette = getPreviewPalette(theme);
  const canEdit = theme.is_custom && theme.is_my;
  return (
    <div className={active ? "theme-pick-row active" : "theme-pick-row"}>
      <div className="theme-pick-mini" style={{ background: `linear-gradient(135deg, ${palette.sidebar} 0%, ${palette.navbar} 100%)` }}>
        <span />
      </div>
      <div className="theme-pick-info">
        <div className="theme-pick-title">
          <strong style={{ color: palette.heading }}>{theme.name || "Unnamed Theme"}</strong>
          {showBadge ? (
            <span className={theme.is_my ? "theme-badge my" : "theme-badge setu"}>{theme.is_my ? "MY" : "SETU"}</span>
          ) : null}
        </div>
      </div>
      <div className="theme-pick-actions">
        <button type="button" className="theme-action ghost" onClick={() => onView(theme)}>
          <Eye size={16} />
          View
        </button>
        {canEdit ? (
          <button type="button" className="theme-action ghost" onClick={() => onEdit(theme)}>
            <Pencil size={16} />
            Edit
          </button>
        ) : null}
        <button type="button" className={active ? "theme-action applied" : "theme-action apply"} onClick={() => onApply(theme)}>
          {active ? <Check size={16} /> : null}
          {active ? "Applied" : "Apply"}
        </button>
      </div>
    </div>
  );
}

function ThemeSelectSection({ title, tone, themes, emptyLabel, activeTemplateId, onView, onApply, onEdit, showBadge }) {
  const [expanded, setExpanded] = useState(true);
  return (
    <section className="theme-select-section">
      <button
        type="button"
        className="theme-select-section-head"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <h4 className={tone ? `theme-select-heading ${tone}` : "theme-select-heading"}>{title}</h4>
        <ChevronDown size={18} className={expanded ? "theme-select-chevron open" : "theme-select-chevron"} />
      </button>
      {expanded ? (
        <div className="theme-select-list">
          {themes.length > 0 ? themes.map((theme) => (
            <ThemePickRow
              key={theme.id}
              theme={theme}
              active={String(activeTemplateId || "") === String(theme.id || "")}
              showBadge={showBadge}
              onView={onView}
              onApply={onApply}
              onEdit={onEdit}
            />
          )) : <div className="theme-empty-inline">{emptyLabel}</div>}
        </div>
      ) : null}
    </section>
  );
}

function ThemeSelectModal({ myThemes, otherThemes, activeTemplateId, onClose, onView, onApply, onEdit }) {
  return (
    <div className="theme-modal-overlay" role="presentation" onClick={onClose}>
      <div className="theme-modal theme-modal-select" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="theme-modal-head">
          <div>
            <h3>Select Theme</h3>
            <p>Choose a theme from My Themes or Setu Themes.</p>
          </div>
          <button type="button" className="theme-modal-close" onClick={onClose} aria-label="Close">x</button>
        </div>

        <div className="theme-select-groups">
          <ThemeSelectSection
            title="My Themes"
            tone="mine"
            themes={myThemes}
            emptyLabel="No themes are available for your trust yet."
            activeTemplateId={activeTemplateId}
            onView={onView}
            onApply={onApply}
            onEdit={onEdit}
            showBadge={false}
          />
          <ThemeSelectSection
            title="Setu Themes"
            tone="setu"
            themes={otherThemes}
            emptyLabel="No Setu themes are available yet."
            activeTemplateId={activeTemplateId}
            onView={onView}
            onApply={onApply}
            onEdit={onEdit}
            showBadge={false}
          />
        </div>

        <div className="theme-detail-actions" />
      </div>
    </div>
  );
}

// Every nested color group the real manage_user_panel_by_trust_details RPC
// accepts under p_theme_config (footer/navbar/marquee/page_bg/sidebar/
// app_buttons/quick_actions), each with sensible starting colors.
const DEFAULT_THEME_CONFIG = {
  primary_color: "#2563eb",
  secondary_color: "#06b6d4",
  accent_color: "#2563eb",
  accent_bg: "#dbeafe",
  navbar_bg: "#0f172a",
  navbar: { bg_color_1: "#0f172a", bg_color_2: "#1d4ed8", text_color: "#f8fafc", gradient_type: "linear" },
  sidebar: { bg_color_1: "#0f172a", bg_color_2: "#1e293b", text_color: "#f8fafc", button_color: "#2563eb", button_text_color: "#ffffff", gradient_type: "linear" },
  footer: { bg_color_1: "#0f172a", bg_color_2: "#1e3a8a", text_color: "#f8fafc", gradient_type: "linear" },
  marquee: { bg_color_1: "#1d4ed8", bg_color_2: "#06b6d4", text_color: "#ffffff", gradient_type: "linear" },
  page_bg: { bg_color_1: "#f8fafc", bg_color_2: "#e0f2fe", gradient_type: "linear" },
  app_buttons: { bg_color_1: "#2563eb", bg_color_2: "#06b6d4", icon_color: "#ffffff", text_color: "#ffffff", gradient_type: "linear" },
  quick_actions: { bg_color_1: "#ffffff", bg_color_2: "#dbeafe", text_color: "#1e3a8a", icon_bg_color: "#2563eb", gradient_type: "linear" }
};

const COLOR_GROUPS = [
  { group: "navbar", title: "Navbar", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"]] },
  { group: "sidebar", title: "Sidebar", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"], ["button_color", "Button"], ["button_text_color", "Button Text"]] },
  { group: "footer", title: "Footer", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"]] },
  { group: "marquee", title: "Marquee", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"]] },
  { group: "page_bg", title: "Page Background", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"]] },
  { group: "app_buttons", title: "App Buttons", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["icon_color", "Icon"], ["text_color", "Text"]] },
  { group: "quick_actions", title: "Quick Actions", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"], ["icon_bg_color", "Icon BG"]] }
];

// Merges only the groups/fields present in an existing theme's config over
// the defaults, so unfamiliar extra keys (e.g. blur/opacity/advertisement)
// coming back from the RPC are preserved rather than dropped by the guided
// color pickers, which only know about the fields above.
function mergeThemeConfig(existing) {
  const merged = JSON.parse(JSON.stringify(DEFAULT_THEME_CONFIG));
  const source = existing && typeof existing === "object" ? existing : {};
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      merged[key] = { ...(merged[key] || {}), ...value };
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

const DEFAULT_HOME_LAYOUT = ["gallery", "sponsors", "marquee"];

function normalizeDisplay(value) {
  return String(value || "").trim().toLowerCase();
}

// display_option "home" = the feature can only live on home, so it goes
// straight into the layout.
function isFixedHomeFeature(feature) {
  return normalizeDisplay(feature?.display_option) === "home";
}

// Enabled features that belong on home: fixed-home ones, plus "both" ones the
// admin pointed at home in Features control (display_in_app, with the same
// default_display fallback that page uses).
function isHomeFeature(feature) {
  if (feature?.is_enabled !== true) return false;
  if (isFixedHomeFeature(feature)) return true;
  const chosen = normalizeDisplay(feature?.display_in_app || feature?.default_display);
  return normalizeDisplay(feature?.display_option) === "both" && chosen === "home";
}

// display_feature is a comma-separated list from the RPC ("box" or
// "box, content"); only known modes are kept.
function parseDisplayModes(value) {
  const known = LAYOUT_MODE_OPTIONS.map((opt) => opt.value);
  return String(value || "")
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part, index, list) => known.includes(part) && list.indexOf(part) === index);
}

// Built-in sections (and the offline fallback list) have no display_feature,
// so they keep the old hardcoded rule.
function staticModesFor(key) {
  return LAYOUT_MODE_SECTIONS.includes(key) ? LAYOUT_MODE_OPTIONS.map((opt) => opt.value) : [];
}

// The mode a section actually uses: the saved choice if it's allowed, else
// the only allowed mode, else "content" (the historical default). With no
// mode info at all, the saved choice is left alone.
function effectiveLayoutMode(option, savedMode) {
  const modes = option?.modes || [];
  if (modes.length === 0) return savedMode || "content";
  if (modes.includes(savedMode)) return savedMode;
  if (modes.length === 1) return modes[0];
  return modes.includes("content") ? "content" : modes[0];
}

function hasModeChoice(option) {
  return (option?.modes || []).length > 1;
}

function featureLayoutKey(feature) {
  const name = String(feature?.name || "").trim();
  return FEATURE_LAYOUT_KEYS[name.toLowerCase()] || name;
}

// Home layout options for the editor: the trust's enabled home features (from
// the manage_user_panel_by_trust_details view response) plus the built-in
// sections. `features === null` means they couldn't be loaded, so fall back to
// the static list rather than blocking theme editing.
function buildLayoutOptions(features) {
  if (!Array.isArray(features)) {
    return [
      ...HOME_LAYOUT_OPTIONS.map((opt) => ({
        ...opt,
        sublabel: opt.key,
        builtIn: false,
        modes: staticModesFor(opt.key),
        kind: SECTION_LAYOUT_KEYS.includes(opt.key) ? "section" : "tile"
      })),
      QUICK_ACTION_LAYOUT_OPTION
    ];
  }

  const options = [QUICK_ACTION_LAYOUT_OPTION];
  const seen = new Set();
  for (const feature of features.filter(isHomeFeature)) {
    if (EXCLUDED_LAYOUT_FEATURES.includes(String(feature.name || "").trim().toLowerCase())) continue;
    const key = featureLayoutKey(feature);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const kind = SECTION_LAYOUT_KEYS.includes(key) ? "section" : "tile";
    options.push({
      key,
      label: String(feature.display_name || "").trim() || feature.name,
      sublabel: feature.name,
      builtIn: false,
      // Tile-kind features (Achievements, Donation, Events...) only ever
      // render as a quick-action tile, so there's no reason to gate them
      // behind Add - they're always on, like a fixed-home feature. Product
      // and Directory keep their box/content toggle but also always show
      // (defaulting to box - see the layout-sync effect below).
      autoInclude: isFixedHomeFeature(feature) || kind === "tile" || AUTO_INCLUDE_BOX_DEFAULT_SECTIONS.includes(key),
      modes: parseDisplayModes(feature.display_feature),
      kind
    });
  }
  return options;
}

// Starting layout for a new theme: the usual default order first, then the
// remaining fixed-home features. "both" features stay opt-in via Add.
function defaultLayoutFor(options) {
  const starters = new Set(options.filter((opt) => opt.autoInclude).map((opt) => opt.key));
  const base = DEFAULT_HOME_LAYOUT.filter((key) => starters.has(key));
  const extras = options.filter((opt) => opt.autoInclude && !base.includes(opt.key)).map((opt) => opt.key);
  return [...base, ...extras];
}

// Seeds "box" as the mode for any of AUTO_INCLUDE_BOX_DEFAULT_SECTIONS that
// just got added to the layout and doesn't already have a saved mode choice.
function withBoxDefaults(addedKeys, modes) {
  const toSeed = AUTO_INCLUDE_BOX_DEFAULT_SECTIONS.filter((key) => addedKeys.includes(key) && !modes[key]);
  if (toSeed.length === 0) return modes;
  const seeded = { ...modes };
  for (const key of toSeed) seeded[key] = "box";
  return seeded;
}

const EMPTY_THEME_FORM = {
  name: "",
  description: "",
  templateKey: TEMPLATE_KEY_OPTIONS[0] || "",
  themeConfig: mergeThemeConfig(null),
  homeLayout: DEFAULT_HOME_LAYOUT,
  homeLayoutModes: {},
  animations: {},
  customCss: ""
};

function themeToFormValues(theme) {
  if (!theme) return EMPTY_THEME_FORM;
  const savedLayout = Array.isArray(theme.home_layout) && theme.home_layout.length > 0 ? theme.home_layout : DEFAULT_HOME_LAYOUT;
  return {
    name: theme.name || "",
    description: theme.description || "",
    templateKey: theme.template_key || TEMPLATE_KEY_OPTIONS[0] || "",
    themeConfig: mergeThemeConfig(theme.theme_config),
    // Older saves (or a feature getting re-matched under a different alias)
    // could leave the same section key in here twice, which doubles its tile
    // in the editor/preview - dedupe on load so re-saving cleans it up.
    homeLayout: [...new Set(savedLayout)],
    homeLayoutModes: theme.home_layout_modes || {},
    animations: theme.animations || {},
    customCss: theme.custom_css || ""
  };
}

function AddSectionModal({ options, onAdd, onClose }) {
  return (
    <div className="theme-modal-overlay" role="presentation" onClick={onClose}>
      <div className="theme-add-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="theme-modal-head">
          <div>
            <h3>Add Section</h3>
            <p>Enabled home sections for this theme.</p>
          </div>
          <button type="button" className="theme-modal-close" onClick={onClose} aria-label="Close">x</button>
        </div>
        <div className="theme-add-modal-list">
          {options.length > 0 ? options.map((opt) => (
            <div className="theme-add-modal-row" key={opt.key}>
              <div>
                <strong>{opt.label}</strong>
                <span>{opt.sublabel}</span>
              </div>
              <button type="button" className="theme-add-modal-btn" onClick={() => onAdd(opt.key)}>
                Add
              </button>
            </div>
          )) : (
            <div className="theme-empty-inline">All sections have been added.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function ThemeEditorModal({ mode, initialTheme, trustName, homeFeatures, featuresStatus, saving, error, onClose, onSubmit }) {
  const [form, setForm] = useState(() => themeToFormValues(initialTheme));
  const [advancedJson, setAdvancedJson] = useState("");
  const [advancedJsonError, setAdvancedJsonError] = useState("");
  const [showAddSection, setShowAddSection] = useState(false);
  const [showMobilePreview, setShowMobilePreview] = useState(false);
  const [homeLayoutExpanded, setHomeLayoutExpanded] = useState(true);
  const layoutTouchedRef = useRef(false);
  const layoutSyncedRef = useRef(false);

  const featuresLoading = featuresStatus === "loading";
  const layoutOptions = useMemo(
    () => buildLayoutOptions(featuresStatus === "error" ? null : homeFeatures || []),
    [homeFeatures, featuresStatus]
  );
  // "Member banner" is excluded from layoutOptions (it isn't arrangeable),
  // but its is_enabled still controls whether the preview shows it at all.
  // Fails open (loading/error/missing) to match the rest of the app's
  // is_enabled conventions.
  const memberBannerEnabled = useMemo(() => {
    if (featuresLoading || featuresStatus === "error" || !Array.isArray(homeFeatures)) return true;
    const feature = homeFeatures.find((f) => String(f?.name || "").trim().toLowerCase() === "member banner");
    return !feature || feature.is_enabled !== false;
  }, [homeFeatures, featuresStatus, featuresLoading]);
  const optionByKey = useMemo(() => new Map(layoutOptions.map((opt) => [opt.key, opt])), [layoutOptions]);

  // Once features arrive: a new theme starts from the default layout; a saved
  // theme gets any fixed-home feature it's missing appended, since those always
  // show directly. Runs once, so removing one afterwards sends it to Add.
  useEffect(() => {
    if (featuresStatus !== "ready" || layoutSyncedRef.current || layoutTouchedRef.current) return;
    layoutSyncedRef.current = true;
    if (mode === "create") {
      const layout = defaultLayoutFor(layoutOptions);
      setForm((prev) => ({
        ...prev,
        homeLayout: layout,
        homeLayoutModes: withBoxDefaults(layout, prev.homeLayoutModes)
      }));
      return;
    }
    setForm((prev) => {
      const missing = layoutOptions
        .filter((opt) => opt.autoInclude && !prev.homeLayout.includes(opt.key))
        .map((opt) => opt.key);
      if (missing.length === 0) return prev;
      return {
        ...prev,
        homeLayout: [...prev.homeLayout, ...missing],
        homeLayoutModes: withBoxDefaults(missing, prev.homeLayoutModes)
      };
    });
  }, [mode, featuresStatus, layoutOptions]);

  // Saved sections whose feature is now off (or moved to the sidebar) stay in
  // form.homeLayout so they come back in place if re-enabled, but are hidden
  // here. If features failed to load, nothing is hidden.
  const visibleLayout = featuresStatus === "error"
    ? form.homeLayout
    : form.homeLayout.filter((key) => optionByKey.has(key));

  const availableSections = layoutOptions.filter((opt) => !form.homeLayout.includes(opt.key));

  // Modes resolved against each feature's display_feature, so a box-only
  // feature is always saved and previewed as box. Hidden sections keep
  // whatever was saved for them.
  const effectiveModes = useMemo(() => {
    const next = { ...form.homeLayoutModes };
    for (const key of form.homeLayout) {
      const option = optionByKey.get(key);
      if (!option) continue;
      next[key] = effectiveLayoutMode(option, form.homeLayoutModes[key]);
    }
    return next;
  }, [form.homeLayout, form.homeLayoutModes, optionByKey]);

  const setFlatColor = (field, value) => {
    setForm((prev) => ({ ...prev, themeConfig: { ...prev.themeConfig, [field]: value } }));
  };

  const setGroupColor = (group, field, value) => {
    setForm((prev) => ({
      ...prev,
      themeConfig: { ...prev.themeConfig, [group]: { ...(prev.themeConfig[group] || {}), [field]: value } }
    }));
  };

  const addSection = (key) => {
    layoutTouchedRef.current = true;
    setForm((prev) => ({ ...prev, homeLayout: [...prev.homeLayout, key] }));
  };

  // `index` is a position in the visible list; swap the two visible keys in
  // the full saved layout so hidden sections keep their positions.
  const moveSection = (index, direction) => {
    const key = visibleLayout[index];
    const otherKey = visibleLayout[index + direction];
    if (!key || !otherKey) return;
    layoutTouchedRef.current = true;
    setForm((prev) => {
      const next = [...prev.homeLayout];
      const from = next.indexOf(key);
      const to = next.indexOf(otherKey);
      if (from < 0 || to < 0) return prev;
      [next[from], next[to]] = [next[to], next[from]];
      return { ...prev, homeLayout: next };
    });
  };

  const setSectionMode = (key, value) => {
    setForm((prev) => ({ ...prev, homeLayoutModes: { ...prev.homeLayoutModes, [key]: value } }));
  };

  const setAnimation = (target, value) => {
    setForm((prev) => {
      const next = { ...prev.animations };
      if (value) next[target] = value;
      else delete next[target];
      return { ...prev, animations: next };
    });
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    if (!form.name.trim() || saving) return;

    let themeConfig = form.themeConfig;
    if (advancedJson.trim()) {
      try {
        themeConfig = JSON.parse(advancedJson);
      } catch {
        setAdvancedJsonError("Advanced theme config is not valid JSON.");
        return;
      }
    }
    setAdvancedJsonError("");

    onSubmit({
      name: form.name.trim(),
      description: form.description.trim(),
      templateKey: form.templateKey.trim(),
      themeConfig,
      homeLayout: form.homeLayout,
      homeLayoutModes: effectiveModes,
      animations: form.animations,
      customCss: form.customCss
    });
  };

  return (
    <>
    <div className="theme-modal-overlay" role="presentation" onClick={onClose}>
      <div className="theme-modal theme-editor-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="theme-modal-head theme-editor-modal-head">
          <div>
            <h3>{mode === "edit" ? "Edit Theme" : "Create Theme"}</h3>
            <p>Design colors, home sections and animations for this app.</p>
          </div>
          <div className="theme-modal-head-actions">
            <button type="button" className="theme-mobile-preview-btn" onClick={() => setShowMobilePreview(true)}>
              <Eye size={14} />
              Live preview
            </button>
            <button type="button" className="theme-modal-close" onClick={onClose} aria-label="Close">x</button>
          </div>
        </div>

        <div className="theme-editor-modal-body">
        <form className="theme-editor-form" onSubmit={handleSubmit}>
          {error ? <div className="theme-error">{error}</div> : null}
          {advancedJsonError ? <div className="theme-error">{advancedJsonError}</div> : null}

          <div className="theme-editor-grid">
            <div className="theme-editor-fields">
              <label className="theme-editor-field">
                <span>Theme name</span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Festive Blue"
                  required
                />
              </label>

              <div className="theme-editor-color-row">
                <label className="theme-editor-field">
                  <span>Primary color</span>
                  <input
                    type="color"
                    value={form.themeConfig.primary_color || "#2563eb"}
                    onChange={(e) => setFlatColor("primary_color", e.target.value)}
                  />
                </label>
                <label className="theme-editor-field">
                  <span>Secondary color</span>
                  <input
                    type="color"
                    value={form.themeConfig.secondary_color || "#06b6d4"}
                    onChange={(e) => setFlatColor("secondary_color", e.target.value)}
                  />
                </label>
                <label className="theme-editor-field">
                  <span>Accent color</span>
                  <input
                    type="color"
                    value={form.themeConfig.accent_color || "#2563eb"}
                    onChange={(e) => setFlatColor("accent_color", e.target.value)}
                  />
                </label>
              </div>

              <details className="theme-editor-field theme-editor-color-section">
                <summary>
                  Colors by section
                  <span className="theme-editor-color-section-icon">
                    <ChevronDown size={18} />
                  </span>
                </summary>
                <div className="theme-editor-color-groups">
                  {COLOR_GROUPS.map((groupDef) => (
                    <details className="theme-editor-color-group" key={groupDef.group}>
                      <summary>
                        {groupDef.title}
                        <ChevronDown size={16} className="theme-editor-color-group-icon" />
                      </summary>
                      <div className="theme-editor-color-grid">
                        {groupDef.fields.map(([field, label]) => (
                          <label className="theme-editor-field" key={field}>
                            <span>{label}</span>
                            <input
                              type="color"
                              value={form.themeConfig[groupDef.group]?.[field] || "#000000"}
                              onChange={(e) => setGroupColor(groupDef.group, field, e.target.value)}
                            />
                          </label>
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              </details>

              <div className="theme-editor-field">
                <div className="theme-editor-layout-head">
                  <button
                    type="button"
                    className="theme-editor-layout-collapse"
                    onClick={() => setHomeLayoutExpanded((prev) => !prev)}
                    aria-expanded={homeLayoutExpanded}
                  >
                    <ChevronDown size={16} className={homeLayoutExpanded ? "theme-select-chevron open" : "theme-select-chevron"} />
                    <span>Home layout</span>
                  </button>
                  <button type="button" className="theme-editor-add-btn" onClick={() => setShowAddSection(true)} disabled={featuresLoading}>
                    <Plus size={13} />
                    Add
                  </button>
                </div>
                {homeLayoutExpanded ? (
                  <>
                    {featuresStatus === "error" ? (
                      <div className="theme-editor-layout-note">Couldn't load features, so showing the default sections.</div>
                    ) : null}
                    {featuresStatus === "ready" && !layoutOptions.some((opt) => !opt.builtIn) ? (
                      <div className="theme-editor-layout-note">No features are enabled for the home page. Turn some on in Features control.</div>
                    ) : null}
                    {featuresLoading ? (
                      <div className="theme-editor-layout-note">
                        <Loader2 className="theme-editor-spin" size={14} />
                        Loading features...
                      </div>
                    ) : (
                    <div className="theme-editor-layout-list">
                      {visibleLayout.map((key, index) => {
                        const option = optionByKey.get(key);
                        const mode = effectiveModes[key] || "content";
                        return (
                          <div className="theme-editor-layout-card" key={key}>
                            <div className="theme-editor-layout-card-info">
                              <strong>{option?.label || key}</strong>
                              <span>
                                {option?.sublabel || key}
                              </span>
                            </div>

                            {hasModeChoice(option) ? (
                              <div className="theme-editor-mode-toggle">
                                {LAYOUT_MODE_OPTIONS.map((opt) => (
                                  <button
                                    type="button"
                                    key={opt.value}
                                    className={mode === opt.value ? "active" : ""}
                                    onClick={() => setSectionMode(key, opt.value)}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            ) : null}

                            <div className="theme-editor-layout-card-actions">
                              <button type="button" onClick={() => moveSection(index, -1)} disabled={index === 0} aria-label={`Move ${key} up`}>
                                <ArrowUp size={13} />
                              </button>
                              <button type="button" onClick={() => moveSection(index, 1)} disabled={index === visibleLayout.length - 1} aria-label={`Move ${key} down`}>
                                <ArrowDown size={13} />
                              </button>
                              <span className="theme-editor-order-badge">{index + 1}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    )}
                  </>
                ) : null}
              </div>

              {showAddSection ? (
                <AddSectionModal
                  options={availableSections}
                  onAdd={(key) => addSection(key)}
                  onClose={() => setShowAddSection(false)}
                />
              ) : null}

              <details className="theme-editor-field theme-editor-color-section">
                <summary>
                  Animations
                  <span className="theme-editor-color-section-icon">
                    <ChevronDown size={18} />
                  </span>
                </summary>
                <div className="theme-editor-animations">
                  {ANIMATION_TARGETS.map((target) => (
                    <label className="theme-editor-field" key={target.key}>
                      <span>{target.label}</span>
                      <select
                        value={form.animations[target.key] || ""}
                        onChange={(e) => setAnimation(target.key, e.target.value)}
                      >
                        {ANIMATION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </details>
            </div>

            <div className="theme-editor-preview">
              <span className="theme-editor-preview-label">Live preview</span>
              <ThemeLivePreview
                themeConfig={form.themeConfig}
                homeLayout={featuresLoading ? [] : visibleLayout}
                layoutOptions={layoutOptions}
                homeLayoutModes={effectiveModes}
                animations={form.animations}
                trustName={trustName}
                memberBannerEnabled={memberBannerEnabled}
              />
            </div>
          </div>

          <div className="theme-detail-actions">
            <button type="button" className="theme-action ghost" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="theme-action apply" disabled={saving || !form.name.trim()}>
              {saving ? <Loader2 className="theme-editor-spin" size={16} /> : null}
              {saving ? "Saving..." : mode === "edit" ? "Save Changes" : "Create Theme"}
            </button>
          </div>
        </form>
        </div>
      </div>
    </div>

    {showMobilePreview ? (
      <div className="theme-modal-overlay theme-mobile-preview-overlay" role="presentation" onClick={() => setShowMobilePreview(false)}>
        <div className="theme-mobile-preview-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
          <div className="theme-modal-head">
            <div>
              <h3>Live preview</h3>
            </div>
            <button type="button" className="theme-modal-close" onClick={() => setShowMobilePreview(false)} aria-label="Close">x</button>
          </div>
          <ThemeLivePreview
            themeConfig={form.themeConfig}
            homeLayout={featuresLoading ? [] : visibleLayout}
            layoutOptions={layoutOptions}
            homeLayoutModes={effectiveModes}
            animations={form.animations}
            trustName={trustName}
            memberBannerEnabled={memberBannerEnabled}
          />
        </div>
      </div>
    ) : null}
    </>
  );
}

export default function ThemePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationTrustId = resolveTrustId(location.state);
  const [trustId, setTrustId] = useState(locationTrustId);
  const [trust, setTrust] = useState(location.state?.trust || getStoredTrust());
  const [customThemes, setCustomThemes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState(() => localStorage.getItem(STORAGE_THEME_KEY) || "");
  const [showSelectModal, setShowSelectModal] = useState(false);
  const [detailTheme, setDetailTheme] = useState(null);
  // True when the detail modal was opened from the Select Theme modal, so
  // closing it returns there instead of to the page grid.
  const [detailFromSelectModal, setDetailFromSelectModal] = useState(false);
  const [applyingId, setApplyingId] = useState("");
  const [themeFilter, setThemeFilter] = useState("all");
  const [editorState, setEditorState] = useState(null); // { mode: "create" | "edit", theme }
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorError, setEditorError] = useState("");
  const [homeFeatures, setHomeFeatures] = useState([]);
  const [featuresStatus, setFeaturesStatus] = useState("loading"); // loading | ready | error

  useEffect(() => {
    if (!locationTrustId) {
      navigate("/dashboard", { replace: true });
      return;
    }
    setTrustId(locationTrustId);
  }, [locationTrustId, navigate]);

  const loadCustomThemes = async () => {
    if (!locationTrustId) return;
    try {
      const themes = await fetchCustomThemes(locationTrustId);
      setCustomThemes(normalizeCustomThemeList(themes));
    } catch {
      // Custom themes are additive; a failure here shouldn't block preset themes from showing.
    }
  };

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!locationTrustId) return;
      setLoading(true);
      setError("");

      try {
        const [trustData, customThemeData] = await Promise.all([
          fetchTrustDetails(locationTrustId),
          fetchCustomThemes(locationTrustId)
        ]);

        if (!active) return;

        setCustomThemes(normalizeCustomThemeList(customThemeData));
        setTrust(trustData);
        setSelectedTemplateId(trustData?.template_id || localStorage.getItem(STORAGE_THEME_KEY) || "");
      } catch (err) {
        if (active) setError(err.message || "Unable to load themes.");
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [locationTrustId]);

  // Features (manage_user_panel_by_trust_details view) drive which sections the
  // theme editor's Home layout offers. Loaded separately so a failure here
  // never blocks the theme list.
  useEffect(() => {
    if (!locationTrustId) return undefined;
    let active = true;
    setFeaturesStatus("loading");
    fetchTrustPanelDetails(locationTrustId)
      .then((panel) => {
        if (!active) return;
        setHomeFeatures(Array.isArray(panel?.features) ? panel.features : []);
        setFeaturesStatus("ready");
      })
      .catch(() => {
        if (active) setFeaturesStatus("error");
      });
    return () => {
      active = false;
    };
  }, [locationTrustId]);

  const activeTemplateId = trust?.template_id || selectedTemplateId || "";

  const cardLayoutOptions = useMemo(
    () => buildLayoutOptions(featuresStatus === "error" ? null : homeFeatures || []),
    [homeFeatures, featuresStatus]
  );

  const allThemeItems = customThemes;

  const myThemes = useMemo(() => allThemeItems.filter((item) => item.is_my), [allThemeItems]);
  const otherThemes = useMemo(
    () =>
      allThemeItems.filter((item) => {
        if (item.is_my) return false;
        const itemTrustId = String(item.trust_id || "").trim();
        return itemTrustId === SETU_TRUST_ID;
      }),
    [allThemeItems]
  );
  const visibleTemplateCount = myThemes.length + otherThemes.length;
  const isThemeApplied = (theme) =>
    String(activeTemplateId || "") === String(theme.id || "") || Boolean(theme.is_applied);

  const sortAppliedFirst = (list) => {
    const applied = list.filter(isThemeApplied);
    const rest = list.filter((theme) => !isThemeApplied(theme));
    return [...applied, ...rest];
  };

  const visibleThemes = useMemo(() => {
    if (themeFilter === "setu") return sortAppliedFirst(otherThemes);
    if (themeFilter === "all") return sortAppliedFirst([...myThemes, ...otherThemes]);
    return sortAppliedFirst(myThemes);
  }, [myThemes, otherThemes, themeFilter, activeTemplateId]);

  const closeDetailTheme = () => {
    setDetailTheme(null);
    if (detailFromSelectModal) setShowSelectModal(true);
  };

  const handleViewTheme = (theme) => {
    setDetailFromSelectModal(false);
    setDetailTheme(theme);
  };

  const handleAssign = async (theme) => {
    if (!trustId || !theme?.id) return;
    const normalizedThemeTrustId = String(theme?.trust_id || "").trim();
    const normalizedCurrentTrustId = String(trustId || "").trim();
    if (!(normalizedThemeTrustId === normalizedCurrentTrustId || normalizedThemeTrustId === SETU_TRUST_ID)) return;

    setApplyingId(theme.id);
    try {
      const payload = await assignTemplateToTrust(trustId, theme.id);
      const updatedTrust = payload?.data || { ...(trust || {}), template_id: theme.id };
      setTrust(updatedTrust);
      setSelectedTemplateId(theme.id);
      localStorage.setItem(STORAGE_THEME_KEY, theme.id);
      setCustomThemes((current) =>
        current.map((item) => ({
          ...item,
          is_applied: item.id === theme.id
        }))
      );
      setDetailTheme((current) => (current?.id === theme.id ? { ...current } : current));
    } catch (err) {
      setError(err.message || "Unable to apply theme.");
    } finally {
      setApplyingId("");
    }
  };

  const openCreateEditor = () => {
    setEditorError("");
    setEditorState({ mode: "create", theme: null });
  };

  const openEditEditor = async (theme) => {
    setEditorError("");
    try {
      const fullTheme = await fetchCustomTheme(trustId, theme.id);
      setEditorState({ mode: "edit", theme: fullTheme });
    } catch (err) {
      setError(err.message || "Unable to load theme details.");
    }
  };

  const closeEditor = () => {
    if (editorSaving) return;
    setEditorState(null);
    setEditorError("");
  };

  const handleSubmitTheme = async (formValues) => {
    if (!trustId) return;
    setEditorSaving(true);
    setEditorError("");
    try {
      if (editorState?.mode === "edit" && editorState.theme?.id) {
        await updateCustomTheme(trustId, editorState.theme.id, formValues);
      } else {
        await createCustomTheme(trustId, formValues);
      }
      await loadCustomThemes();
      setEditorState(null);
    } catch (err) {
      setEditorError(err.message || "Unable to save theme.");
    } finally {
      setEditorSaving(false);
    }
  };

  return (
    <PageShell
      title="Theme"
      hideMobileMenu
      headerContent={
        <div className="theme-page-header module-page-header">
          <button type="button" className="theme-back-btn module-page-back" onClick={() => navigate("/setting")} aria-label="Back to settings">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Theme</h2>
            <p>Manage themes for {resolveTrustName(trust)}</p>
          </div>
          <div className="theme-page-header-actions">
            <button type="button" className="theme-select-btn theme-create-btn" onClick={openCreateEditor}>
              <Plus size={16} />
              Create Theme
            </button>
            <button
              type="button"
              className="theme-select-btn"
              onClick={() => {
                setShowSelectModal(true);
              }}
            >
              Select Theme
            </button>
          </div>
        </div>
      }
    >
      <section className="theme-root-panel">
        {error ? <div className="theme-error">{error}</div> : null}

        {loading ? <div className="theme-loading">Loading themes...</div> : null}

        {!loading && customThemes.length === 0 ? (
          <div className="theme-empty">
            <Palette size={24} />
            <h3>No themes found</h3>
            <p>No theme templates available.</p>
          </div>
        ) : null}

        <div className="theme-filter-bar" role="tablist" aria-label="Theme filters">
          <button
            type="button"
            className={themeFilter === "all" ? "theme-filter-btn active" : "theme-filter-btn"}
            onClick={() => setThemeFilter("all")}
          >
            All <span>{visibleTemplateCount}</span>
          </button>
          <button
            type="button"
            className={themeFilter === "my" ? "theme-filter-btn active" : "theme-filter-btn"}
            onClick={() => setThemeFilter("my")}
          >
            My <span>{myThemes.length}</span>
          </button>
          <button
            type="button"
            className={themeFilter === "setu" ? "theme-filter-btn active" : "theme-filter-btn"}
            onClick={() => setThemeFilter("setu")}
          >
            Setu <span>{otherThemes.length}</span>
          </button>
        </div>

        <div className="theme-group">
          <div className="theme-group-head">
            <h2>{themeFilter === "all" ? "All Themes" : themeFilter === "setu" ? "Setu Themes" : "My Themes"}</h2>
            <span>{formatTemplateCount(visibleThemes.length)}</span>
          </div>
          <div className="theme-grid">
            {!loading
              ? visibleThemes.map((theme) => (
                  <ThemeCard
                    key={theme.id}
                    theme={theme}
                    trustName={resolveTrustName(trust)}
                    layoutOptions={cardLayoutOptions}
                    active={String(activeTemplateId || "") === String(theme.id || "") || Boolean(theme.is_applied)}
                    onView={() => handleViewTheme(theme)}
                    onApply={() => handleAssign(theme)}
                    onEdit={() => openEditEditor(theme)}
                  />
                ))
              : null}
          </div>
          {!loading && visibleThemes.length === 0 ? (
            <div className="theme-empty-inline">
              {themeFilter === "all"
                ? "No themes are available yet."
                : themeFilter === "setu"
                  ? "No Setu themes are available yet."
                  : "No themes are available for your trust yet."}
            </div>
          ) : null}
        </div>

      </section>

      {showSelectModal ? (
        <ThemeSelectModal
          myThemes={sortAppliedFirst(myThemes)}
          otherThemes={sortAppliedFirst(otherThemes)}
          activeTemplateId={activeTemplateId}
          onClose={() => setShowSelectModal(false)}
          onView={(theme) => {
            setShowSelectModal(false);
            setDetailFromSelectModal(true);
            setDetailTheme(theme);
          }}
          onApply={handleAssign}
          onEdit={(theme) => {
            setShowSelectModal(false);
            openEditEditor(theme);
          }}
        />
      ) : null}

      {detailTheme ? (
        <div
          className="theme-modal-overlay"
          role="presentation"
          onClick={closeDetailTheme}
        >
          <div className="theme-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="theme-modal-head">
              <div>
                <h3>{detailTheme.name}</h3>
              </div>
              <button
                type="button"
                className="theme-modal-close"
                onClick={closeDetailTheme}
                aria-label="Close"
              >
                x
              </button>
            </div>

            {(() => {
              const detailLayoutOptions = buildLayoutOptions(featuresStatus === "error" ? null : homeFeatures || []);
              const detailOptionKeys = new Set(detailLayoutOptions.map((opt) => opt.key));
              const detailHomeLayout = featuresStatus === "error"
                ? detailTheme.home_layout || []
                : (detailTheme.home_layout || []).filter((key) => detailOptionKeys.has(key));
              return (
                <div className="theme-detail-preview">
                  <ThemeLivePreview
                    themeConfig={detailTheme.theme_config}
                    homeLayout={detailHomeLayout}
                    layoutOptions={detailLayoutOptions}
                    homeLayoutModes={detailTheme.home_layout_modes || {}}
                    animations={detailTheme.animations || {}}
                    trustName={resolveTrustName(trust)}
                  />
                </div>
              );
            })()}

            <div className="theme-detail-actions">
              <button type="button" className={String(activeTemplateId || "") === String(detailTheme.id || "") ? "theme-action applied" : "theme-action apply"} onClick={() => handleAssign(detailTheme)}>
                {String(activeTemplateId || "") === String(detailTheme.id || "") ? <Check size={16} /> : null}
                {String(activeTemplateId || "") === String(detailTheme.id || "") ? "Applied" : "Apply"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editorState ? (
        <ThemeEditorModal
          mode={editorState.mode}
          initialTheme={editorState.theme}
          trustName={resolveTrustName(trust)}
          homeFeatures={homeFeatures}
          featuresStatus={featuresStatus}
          saving={editorSaving}
          error={editorError}
          onClose={closeEditor}
          onSubmit={handleSubmitTheme}
        />
      ) : null}

      {applyingId ? <div className="theme-float-toast">Applying theme...</div> : null}
    </PageShell>
  );
}
