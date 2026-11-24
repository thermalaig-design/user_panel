import { useEffect, useMemo, useRef, useState } from "react";
import { syncLoaderColor } from "../../utils/loaderTheme";
import PageLoader from "../../components/common/PageLoader";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, Eye, Loader2, Menu, Palette, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTrustDetails, fetchTrustPanelDetails } from "../../services/trustService";
import {
  assignTemplateToTrust,
  createCustomTheme,
  fetchCustomThemes,
  updateCustomTheme
} from "../../services/themeService";
import ThemeLivePreview from "./ThemeLivePreview";
import ThemeEditorMobile from "./ThemeEditorMobile";
import ThemeEditorDesktop from "./ThemeEditorDesktop";
import { getCachedPageData, setCachedPageData } from "../../lib/trustPageDataCache";
import "./ThemePage.css";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";

const THEME_PAGE_CACHE_NS = "theme-page";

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
  products: "Product",
  trustlist: "trustList"
};
// Keys older themes were saved with, mapped to the current key.
const LEGACY_LAYOUT_KEYS = { Trustlist: "trustList" };
export const normalizeLayoutKey = (key) => LEGACY_LAYOUT_KEYS[key] || key;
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

export function getStoredTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function resolveTrustId(locationState) {
  return (
    locationState?.trustId ||
    locationState?.trust?.id ||
    localStorage.getItem("trustId") ||
    getStoredTrust()?.id ||
    ""
  );
}

export function resolveTrustName(trust) {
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
  const cardHomeLayout = [...new Set((theme.home_layout || []).map(normalizeLayoutKey))].filter((key) => optionKeys.has(key));

  return (
    <article
      className={active ? "theme-card active" : "theme-card"}
      style={{ "--tc": palette.navbar, "--tc-btn": palette.button }}
    >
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
        <div className="theme-card-mini" aria-hidden="true">
          <span className="theme-card-mini-phone">
            <i className="mini-head" />
            <i className="mini-bar" />
            <i className="mini-dot" />
            <i className="mini-line" />
            <i className="mini-line short" />
          </span>
        </div>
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
          <div className="theme-card-title-row">
            <h3 style={{ color: palette.heading }}>{cardTitle}</h3>
            {canEdit ? (
              <button type="button" className="theme-card-edit-icon" onClick={onEdit} aria-label={`Edit ${cardTitle}`}>
                <Pencil size={15} />
              </button>
            ) : null}
          </div>
          <div className="theme-card-badges">
            <span className={theme.is_my ? "theme-badge my" : "theme-badge setu"}>
              <span className="theme-label-long">{theme.is_my ? "MY" : "SETU"}</span>
              <span className="theme-label-short">{theme.is_my ? "My theme" : "Setu"}</span>
            </span>
            {active ? <span className="theme-badge applied-mobile">Applied</span> : null}
          </div>
        </div>

        <div className={active ? "theme-card-actions single" : "theme-card-actions"}>
          <button type="button" className={active ? "theme-action applied" : "theme-action apply"} onClick={onApply}>
            {active ? <Check size={16} /> : null}
            {active ? "Applied" : "Apply"}
          </button>
          <button type="button" className="theme-action ghost theme-action-view" onClick={onView}>
            <Eye size={16} />
            <span className="theme-label-long">View Theme</span>
            <span className="theme-label-short">View</span>
          </button>
          {canEdit ? (
            <button type="button" className="theme-action ghost theme-action-edit" onClick={onEdit}>
              <Pencil size={16} />
              Edit
            </button>
          ) : null}
        </div>
      </div>
    </article>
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
  text_color: "#1e3a8a",
  navbar_bg: "#0f172a",
  navbar: { bg_color_1: "#0f172a", bg_color_2: "#1d4ed8", text_color: "#f8fafc", gradient_type: "linear" },
  sidebar: { bg_color_1: "#0f172a", bg_color_2: "#1e293b", text_color: "#f8fafc", button_color: "#2563eb", button_text_color: "#ffffff", gradient_type: "linear" },
  footer: { bg_color_1: "#0f172a", bg_color_2: "#1e3a8a", text_color: "#f8fafc", gradient_type: "linear" },
  marquee: { bg_color_1: "#1d4ed8", bg_color_2: "#06b6d4", text_color: "#ffffff", gradient_type: "linear" },
  page_bg: { bg_color_1: "#f8fafc", bg_color_2: "#e0f2fe", gradient_type: "linear" },
  app_buttons: { bg_color_1: "#2563eb", bg_color_2: "#06b6d4", icon_color: "#ffffff", text_color: "#ffffff", gradient_type: "linear" },
  quick_actions: { bg_color_1: "#ffffff", bg_color_2: "#dbeafe", text_color: "#1e3a8a", icon_color: "#ffffff", icon_bg_color: "#2563eb", gradient_type: "linear" },
  advertisement: {
    bg_color: "#6B0F2A",
    bg_opacity: 0,
    title_color: "#FFFFFF",
    card_bg_color: "#6B0F2A",
    badge_bg_color: "#FFFFFF",
    subtitle_color: "#FFD6E0",
    badge_dot_color: "#FF4D6D",
    badge_text_color: "#6B0F2A",
    card_border_color: "#FF6B8A",
    card_shadow_color: "#3D0015",
    description_color: "#F9A8C0"
  }
};

const COLOR_GROUPS = [
  { group: "navbar", title: "Navbar", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"]] },
  { group: "sidebar", title: "Sidebar", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"], ["button_color", "Button"], ["button_text_color", "Button Text"]] },
  { group: "footer", title: "Footer", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"]] },
  { group: "marquee", title: "Marquee", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"]] },
  { group: "page_bg", title: "Page Background", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"]] },
  { group: "app_buttons", title: "App Buttons", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["icon_color", "Icon"], ["text_color", "Text"]] },
  { group: "quick_actions", title: "Quick Actions", fields: [["bg_color_1", "BG 1"], ["bg_color_2", "BG 2"], ["text_color", "Text"], ["icon_color", "Icon"], ["icon_bg_color", "Icon BG"]] },
  {
    group: "advertisement",
    title: "Advertisement",
    fields: [
      ["bg_color", "Section Background"],
      ["title_color", "Title Color"],
      ["card_bg_color", "Card Background"],
      ["badge_bg_color", "Badge Background"],
      ["subtitle_color", "Subtitle Color"],
      ["badge_dot_color", "Badge Dot Color"],
      ["badge_text_color", "Badge Text Color"],
      ["card_border_color", "Card Border Color"],
      ["card_shadow_color", "Card Shadow Color"],
      ["description_color", "Description Color"]
    ],
    numericFields: [["bg_opacity", "Section Transparency", { min: 0, max: 1, step: 0.01 }]]
  }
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

function hexToRgb(hex) {
  let value = String(hex || "").replace("#", "").trim();
  if (value.length === 3) value = value.split("").map((ch) => ch + ch).join("");
  if (!/^[0-9a-f]{6}$/i.test(value)) return [0, 0, 0];
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
}

function rgbToHex(rgb) {
  return `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;
}

// t = 0 returns `a`, t = 1 returns `b`.
function mixColors(a, b, t) {
  const from = hexToRgb(a);
  const to = hexToRgb(b);
  return rgbToHex(from.map((channel, i) => channel * (1 - t) + to[i] * t));
}

// Picks white or dark text, whichever reads better on `bg`.
function readableOn(bg) {
  const [r, g, b] = hexToRgb(bg).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#0f172a" : "#ffffff";
}

// Builds every color the guided editor knows about from just the three base
// colors, so the user doesn't have to pick each element by hand.
function deriveThemeColors(primary, secondary, text, accent = primary) {
  const dark1 = mixColors(primary, "#000000", 0.62);
  const dark2 = mixColors(primary, "#000000", 0.38);
  return {
    flat: {
      accent_color: primary,
      accent_bg: mixColors(primary, "#ffffff", 0.86),
      navbar_bg: primary
    },
    groups: {
      navbar: { bg_color_1: primary, bg_color_2: secondary, text_color: readableOn(primary) },
      sidebar: {
        bg_color_1: dark1,
        bg_color_2: dark2,
        text_color: readableOn(dark1),
        button_color: secondary,
        button_text_color: readableOn(secondary)
      },
      footer: { bg_color_1: dark1, bg_color_2: dark2, text_color: readableOn(dark1) },
      marquee: { bg_color_1: primary, bg_color_2: secondary, text_color: readableOn(primary) },
      page_bg: { bg_color_1: mixColors(primary, "#ffffff", 0.96), bg_color_2: mixColors(secondary, "#ffffff", 0.9) },
      app_buttons: { bg_color_1: primary, bg_color_2: secondary, icon_color: readableOn(primary), text_color: readableOn(primary) },
      // Tile label follows Primary, the tile icon glyph follows Text, the icon background follows Icon (accent).
      quick_actions: { bg_color_1: "#ffffff", bg_color_2: mixColors(primary, "#ffffff", 0.88), text_color: primary, icon_color: text, icon_bg_color: accent }
    }
  };
}

// Advertisement colors from the four base colors. bg_opacity is not derived;
// the saved/default value is kept.
function deriveAdvertisementColors(primary, secondary, text, accent) {
  return {
    bg_color: mixColors(primary, "#ffffff", 0.94),
    title_color: primary,
    card_bg_color: mixColors(primary, "#ffffff", 0.86),
    badge_bg_color: "#ffffff",
    subtitle_color: secondary,
    badge_dot_color: accent || primary,
    badge_text_color: primary,
    card_border_color: primary,
    card_shadow_color: mixColors(primary, "#000000", 0.7),
    description_color: secondary
  };
}

// Re-derives the Advertisement colors, leaving "advertisement.<field>" keys in `manual` alone.
function applyAdvertisementColors(config, manual) {
  const derived = deriveAdvertisementColors(config.primary_color, config.secondary_color, config.text_color, config.accent_color);
  const advertisement = { ...(config.advertisement || {}) };
  for (const [field, value] of Object.entries(derived)) {
    if (!manual.includes(`advertisement.${field}`)) advertisement[field] = value;
  }
  return { ...config, advertisement };
}

// Saved Advertisement colors count as manual so opening a saved theme never recolors them.
function savedAdvertisementKeys(theme) {
  const saved = theme?.theme_config?.advertisement;
  if (!saved || typeof saved !== "object") return [];
  return Object.keys(deriveAdvertisementColors("#000000", "#000000", "#000000", "#000000")).map((field) => `advertisement.${field}`);
}

// Every field the base colors drive, as "accent_color" / "group.field" keys.
function allDerivedFieldKeys() {
  const derived = deriveThemeColors("#000000", "#000000", "#000000");
  return [
    ...Object.keys(derived.flat),
    ...Object.entries(derived.groups).flatMap(([group, fields]) => Object.keys(fields).map((field) => `${group}.${field}`))
  ];
}

// Re-derives colors from the base colors, leaving fields in `manual` alone.
function applyDerivedColors(config, manual) {
  const accent = manual.includes("accent_color") ? config.accent_color : config.primary_color;
  const derived = deriveThemeColors(config.primary_color, config.secondary_color, config.text_color, accent);
  const next = { ...config };
  for (const [key, value] of Object.entries(derived.flat)) {
    if (!manual.includes(key)) next[key] = value;
  }
  for (const [group, fields] of Object.entries(derived.groups)) {
    next[group] = { ...(next[group] || {}) };
    for (const [field, value] of Object.entries(fields)) {
      if (!manual.includes(`${group}.${field}`)) next[group][field] = value;
    }
  }
  return applyAdvertisementColors(next, manual);
}

function draftStorageKey(key) {
  return `theme-editor-draft:${key}`;
}

function loadThemeDraft(key) {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(draftStorageKey(key));
    const draft = raw ? JSON.parse(raw) : null;
    return draft && typeof draft === "object" && draft.form ? draft : null;
  } catch {
    return null;
  }
}

function saveThemeDraft(key, draft) {
  if (!key) return;
  try {
    localStorage.setItem(draftStorageKey(key), JSON.stringify(draft));
  } catch {
    // storage unavailable/full - the draft just isn't kept
  }
}

function formatDraftTime(timestamp) {
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return new Date(timestamp).toLocaleString([], { hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });
}

function clearThemeDraft(key) {
  if (!key) return;
  try {
    localStorage.removeItem(draftStorageKey(key));
  } catch {
    // ignore
  }
}

const DEFAULT_HOME_LAYOUT =["gallery", "sponsors", "marquee"];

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
export function buildLayoutOptions(features) {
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
  themeConfig: applyAdvertisementColors(mergeThemeConfig(null), []),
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
    // A theme saved without Advertisement colors gets them derived from its base colors.
    themeConfig: theme.theme_config?.advertisement
      ? mergeThemeConfig(theme.theme_config)
      : applyAdvertisementColors(mergeThemeConfig(theme.theme_config), []),
    // Older saves (or a feature getting re-matched under a different alias)
    // could leave the same section key in here twice, which doubles its tile
    // in the editor/preview - dedupe on load so re-saving cleans it up.
    homeLayout: [...new Set(savedLayout.map(normalizeLayoutKey))],
    homeLayoutModes: Object.fromEntries(
      Object.entries(theme.home_layout_modes || {}).map(([key, value]) => [normalizeLayoutKey(key), value])
    ),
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

// The parts of the form that count as "the user has started designing" - the
// auto-synced home layout is left out so an untouched editor isn't a draft.
function draftSignature(form) {
  return JSON.stringify([form.name, form.description, form.templateKey, form.themeConfig, form.animations, form.customCss]);
}

export function ThemeEditorModal({ mode, initialTheme, draftKey, trustName, homeFeatures, featuresStatus, saving, error, onClose, onSubmit, onDirtyChange, asPage = false }) {
  const initialDraftRef = useRef(undefined);
  if (initialDraftRef.current === undefined) initialDraftRef.current = loadThemeDraft(draftKey);
  const restoredDraft = initialDraftRef.current;
  const baselineRef = useRef(null);
  const [form, setForm] = useState(() => {
    const base = themeToFormValues(initialTheme);
    baselineRef.current = draftSignature(base);
    return restoredDraft ? { ...base, ...restoredDraft.form, themeConfig: mergeThemeConfig(restoredDraft.form.themeConfig) } : base;
  });
  // Fields the user picked by hand; everything else follows the base colors.
  // A saved theme starts with all of them manual so opening it never recolors it.
  const [manualFields, setManualFields] = useState(() =>
    restoredDraft && Array.isArray(restoredDraft.manualFields) ? restoredDraft.manualFields : mode === "edit" ? [...allDerivedFieldKeys(), ...savedAdvertisementKeys(initialTheme)] : []
  );
  const baseUnlockedRef = useRef(false);
  const [draftRestored, setDraftRestored] = useState(Boolean(restoredDraft));
  const [advancedJson, setAdvancedJson] = useState("");
  const [advancedJsonError, setAdvancedJsonError] = useState("");
  const [showAddSection, setShowAddSection] = useState(false);
  const [showMobilePreview, setShowMobilePreview] = useState(false);
  const [homeLayoutExpanded, setHomeLayoutExpanded] = useState(true);
  const [isMobileEditor, setIsMobileEditor] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const onChange = (event) => setIsMobileEditor(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  const layoutTouchedRef = useRef(Boolean(restoredDraft));
  const layoutSyncedRef = useRef(false);

  const isDirty = draftSignature(form) !== baselineRef.current;
  useEffect(() => {
    onDirtyChange?.(isDirty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDirty]);

  const [draftSavedAt, setDraftSavedAt] = useState(restoredDraft?.savedAt || null);
  const editorColor = getLoaderColor();
  const editorThemeStyle = editorColor ? { "--ta": editorColor, "--ta-text": readableTextOn(editorColor) } : undefined;
  const [editorToast, setEditorToast] = useState("");
  const toastTimerRef = useRef(null);
  const draftSkipFirstRef = useRef(Boolean(restoredDraft));
  const nameInputRef = useRef(null);

  const showEditorToast = (message) => {
    setEditorToast(message);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setEditorToast(""), 2200);
  };

  // Keep the work-in-progress in localStorage so closing the modal by accident
  // doesn't lose it.
  useEffect(() => {
    if (!isDirty) {
      clearThemeDraft(draftKey);
      return undefined;
    }
    const timer = setTimeout(() => {
      const savedAt = Date.now();
      saveThemeDraft(draftKey, { form, manualFields, savedAt });
      setDraftSavedAt(savedAt);
      // Don't announce the save that just re-writes a restored draft on open.
      if (draftSkipFirstRef.current) {
        draftSkipFirstRef.current = false;
        return;
      }
      showEditorToast("Draft saved");
    }, 300);
    return () => clearTimeout(timer);
  }, [form, manualFields, isDirty, draftKey]);

  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  const discardDraft = () => {
    clearThemeDraft(draftKey);
    const base = themeToFormValues(initialTheme);
    if (mode === "create" && featuresStatus === "ready") {
      const layout = defaultLayoutFor(layoutOptions);
      base.homeLayout = layout;
      base.homeLayoutModes = withBoxDefaults(layout, base.homeLayoutModes);
    }
    setForm(base);
    setManualFields(mode === "edit" ? [...allDerivedFieldKeys(), ...savedAdvertisementKeys(initialTheme)] : []);
    setDraftRestored(false);
  };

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

  const markManual = (key) => {
    setManualFields((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };

  // Primary / secondary / text drive every other color that hasn't been
  // picked by hand.
  const setBaseColor = (field, value) => {
    // A saved theme opens with every derived colour locked so it isn't recoloured
    // on open. The first deliberate base-colour change releases that lock, so
    // Primary/Secondary/Text actually flow into the sections and live preview.
    let activeManual = manualFields;
    if (mode === "edit" && !baseUnlockedRef.current) {
      baseUnlockedRef.current = true;
      const locked = new Set([...allDerivedFieldKeys(), ...savedAdvertisementKeys(initialTheme)]);
      activeManual = manualFields.filter((key) => !locked.has(key));
      setManualFields(activeManual);
    }
    setForm((prev) => ({
      ...prev,
      themeConfig: applyDerivedColors({ ...prev.themeConfig, [field]: value }, activeManual)
    }));
  };

  const setFlatColor = (field, value) => {
    markManual(field);
    setForm((prev) => {
      const themeConfig = { ...prev.themeConfig, [field]: value };
      // Accent is the fourth source for the Advertisement colors only.
      if (field !== "accent_color") return { ...prev, themeConfig };
      const withAds = applyAdvertisementColors(themeConfig, manualFields);
      // Icon colour also drives the quick-action tile icon background.
      if (manualFields.includes("quick_actions.icon_bg_color")) return { ...prev, themeConfig: withAds };
      return { ...prev, themeConfig: { ...withAds, quick_actions: { ...(withAds.quick_actions || {}), icon_bg_color: value } } };
    });
  };

  const setGroupColor = (group, field, value) => {
    markManual(`${group}.${field}`);
    setForm((prev) => ({
      ...prev,
      themeConfig: { ...prev.themeConfig, [group]: { ...(prev.themeConfig[group] || {}), [field]: value } }
    }));
  };

  // Back to the auto-derived colours for one group (mobile section sheet).
  const resetGroupColors = (group) => {
    const def = COLOR_GROUPS.find((item) => item.group === group);
    if (!def) return;
    const keys = def.fields.map(([field]) => `${group}.${field}`);
    const nextManual = manualFields.filter((key) => !keys.includes(key));
    setManualFields(nextManual);
    setForm((prev) => ({ ...prev, themeConfig: applyDerivedColors(prev.themeConfig, nextManual) }));
  };

  // Hides a section; it can be brought back with Add section.
  const removeSection = (key) => {
    layoutTouchedRef.current = true;
    setForm((prev) => ({ ...prev, homeLayout: prev.homeLayout.filter((item) => item !== key) }));
  };

  // Drag and drop: moves `fromKey` into `toKey`'s place in the full saved layout.
  const reorderSection = (fromKey, toKey) => {
    layoutTouchedRef.current = true;
    setForm((prev) => {
      if (!prev.homeLayout.includes(fromKey) || !prev.homeLayout.includes(toKey)) return prev;
      const from = prev.homeLayout.indexOf(fromKey);
      const to = prev.homeLayout.indexOf(toKey);
      const next = prev.homeLayout.filter((item) => item !== fromKey);
      next.splice(from < to ? next.indexOf(toKey) + 1 : next.indexOf(toKey), 0, fromKey);
      return { ...prev, homeLayout: next };
    });
  };

  const resetToAutoColors = () => {
    setManualFields([]);
    setForm((prev) => ({ ...prev, themeConfig: applyDerivedColors(prev.themeConfig, []) }));
  };

  const addSection = (key) => {
    layoutTouchedRef.current = true;
    setForm((prev) => ({ ...prev, homeLayout: [...prev.homeLayout, key] }));
  };

  // `index` is a position in the visible list; swap the two visible keys in
  // the full saved layout so hidden sections keep their positions.
  // Tiles live inside the Quick Action grid; everything else (sections and the
  // Quick Action block itself) is a block on the home screen. Moving only swaps
  // with a peer of the same kind so a move is always visible in the preview.
  const isGridKey = (key) =>
    key !== QUICK_ACTION_LAYOUT_KEY &&
    (optionByKey.get(key)?.kind === "tile" ||
      (["App Gallery", "Product", "Directory"].includes(key) && effectiveModes[key] === "box"));
  const layoutPeersOf = (key) => {
    const grid = isGridKey(key);
    // Without a Quick Action entry the tiles stay in the flat list as before.
    if (!visibleLayout.includes(QUICK_ACTION_LAYOUT_KEY)) return visibleLayout;
    return visibleLayout.filter((item) => isGridKey(item) === grid);
  };

  const moveSection = (index, direction) => {
    const key = visibleLayout[index];
    const peers = layoutPeersOf(key);
    const otherKey = peers[peers.indexOf(key) + direction];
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
    if (saving) return;
    if (!form.name.trim()) {
      showEditorToast("Theme name is mandatory");
      nameInputRef.current?.focus();
      return;
    }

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

  if (asPage && isMobileEditor) {
    return (
      <div style={editorThemeStyle}>
        <ThemeEditorMobile
          mode={mode}
          form={form}
          setForm={setForm}
          nameInputRef={nameInputRef}
          saving={saving}
          error={error}
          advancedJsonError={advancedJsonError}
          onBack={onClose}
          onSubmit={handleSubmit}
          trustName={trustName}
          colorGroups={COLOR_GROUPS}
          animationTargets={ANIMATION_TARGETS}
          animationOptions={ANIMATION_OPTIONS}
          layoutModeOptions={LAYOUT_MODE_OPTIONS}
          layoutOptions={layoutOptions}
          optionByKey={optionByKey}
          visibleLayout={visibleLayout}
          effectiveModes={effectiveModes}
          featuresLoading={featuresLoading}
          memberBannerEnabled={memberBannerEnabled}
          hasModeChoice={hasModeChoice}
          setBaseColor={setBaseColor}
          setFlatColor={setFlatColor}
          setGroupColor={setGroupColor}
          resetGroupColors={resetGroupColors}
          setAnimation={setAnimation}
          moveSection={moveSection}
          layoutPeersOf={layoutPeersOf}
          reorderSection={reorderSection}
          setSectionMode={setSectionMode}
          removeSection={removeSection}
          availableSections={availableSections}
          onAddSection={addSection}
        />
        {showAddSection ? (
          <AddSectionModal options={availableSections} onAdd={(key) => addSection(key)} onClose={() => setShowAddSection(false)} />
        ) : null}
        {editorToast ? <div className="theme-float-toast theme-float-toast--top" role="status">{editorToast}</div> : null}
      </div>
    );
  }

  if (asPage) {
    return (
      <div style={editorThemeStyle}>
        <ThemeEditorDesktop
          form={form}
          setForm={setForm}
          nameInputRef={nameInputRef}
          saving={saving}
          error={error}
          advancedJsonError={advancedJsonError}
          onSubmit={handleSubmit}
          trustName={trustName}
          colorGroups={COLOR_GROUPS}
          animationTargets={ANIMATION_TARGETS}
          animationOptions={ANIMATION_OPTIONS}
          layoutModeOptions={LAYOUT_MODE_OPTIONS}
          layoutOptions={layoutOptions}
          optionByKey={optionByKey}
          visibleLayout={visibleLayout}
          effectiveModes={effectiveModes}
          featuresLoading={featuresLoading}
          memberBannerEnabled={memberBannerEnabled}
          hasModeChoice={hasModeChoice}
          setBaseColor={setBaseColor}
          setFlatColor={setFlatColor}
          setGroupColor={setGroupColor}
          resetGroupColors={resetGroupColors}
          resetAll={resetToAutoColors}
          setAnimation={setAnimation}
          moveSection={moveSection}
          layoutPeersOf={layoutPeersOf}
          reorderSection={reorderSection}
          setSectionMode={setSectionMode}
          removeSection={removeSection}
          availableSections={availableSections}
          onAddSection={addSection}
          draftRestored={draftRestored}
          draftSavedAt={draftSavedAt}
          draftTimeLabel={draftSavedAt ? formatDraftTime(draftSavedAt) : ""}
          onDiscardDraft={discardDraft}
        />
        {editorToast ? <div className="theme-float-toast theme-float-toast--top" role="status">{editorToast}</div> : null}
      </div>
    );
  }

  return (
    <>
    <div
      className={asPage ? "theme-modal-overlay theme-editor-as-page" : "theme-modal-overlay"}
      role="presentation"
      style={editorThemeStyle}
      onClick={asPage || isDirty ? undefined : onClose}
    >
      <div
        className="theme-modal theme-editor-modal"
        role={asPage ? undefined : "dialog"}
        aria-modal={asPage ? undefined : "true"}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="theme-modal-head theme-editor-modal-head">
          {asPage && draftRestored ? (
            <div className="theme-draft-banner theme-draft-banner-inhead" role="status" style={{ flex: 1, minWidth: 0 }}>
              <span className="theme-draft-banner-icon">
                <Save size={18} />
              </span>
              <div className="theme-draft-banner-copy">
                <strong>Unsaved draft restored</strong>
                <span>
                  {draftSavedAt ? `Last auto-saved ${formatDraftTime(draftSavedAt)}. ` : ""}
                  Your earlier changes are back. Keep editing, or start fresh.
                </span>
              </div>
              <button type="button" className="theme-draft-discard" onClick={discardDraft}>
                <Trash2 size={14} />
                Discard draft
              </button>
            </div>
          ) : (
            <div>
              <h3>{mode === "edit" ? "Edit Theme" : "Create Theme"}</h3>
            </div>
          )}
          <div className="theme-modal-head-actions">
            <button type="button" className="theme-mobile-preview-btn" onClick={() => setShowMobilePreview(true)}>
              <Eye size={14} />
              Live preview
            </button>
            <button type="submit" form="theme-editor-form" className="theme-editor-save-btn" disabled={saving}>
              {saving ? <Loader2 className="theme-editor-spin" size={16} /> : <Check size={16} />}
              {saving ? "Saving..." : mode === "edit" ? "Save Changes" : "Save Theme"}
            </button>
            <button type="button" className="theme-modal-close" onClick={onClose} aria-label={asPage ? "Cancel" : "Close"}>x</button>
          </div>
        </div>

        <div className="theme-editor-modal-body">
        <form id="theme-editor-form" className="theme-editor-form" onSubmit={handleSubmit}>
          {error ? <div className="theme-error">{error}</div> : null}
          {draftRestored && asPage ? null : draftRestored ? (
            <div className="theme-draft-banner" role="status">
              <span className="theme-draft-banner-icon">
                <Save size={18} />
              </span>
              <div className="theme-draft-banner-copy">
                <strong>Unsaved draft restored</strong>
                <span>
                  {draftSavedAt ? `Last auto-saved ${formatDraftTime(draftSavedAt)}. ` : ""}
                  Your earlier changes are back. Keep editing, or start fresh.
                </span>
              </div>
              <button type="button" className="theme-draft-discard" onClick={discardDraft}>
                <Trash2 size={14} />
                Discard draft
              </button>
            </div>
          ) : isDirty && draftSavedAt ? (
            <div className="theme-draft-status" role="status">
              <Save size={13} />
              Draft auto-saved {formatDraftTime(draftSavedAt)}
            </div>
          ) : null}
          {advancedJsonError ? <div className="theme-error">{advancedJsonError}</div> : null}

          <div className="theme-editor-grid">
            <div className="theme-editor-fields">
              <label className="theme-editor-field">
                <span>Theme name</span>
                <input
                  ref={nameInputRef}
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Festive Blue"
                />
              </label>

              <div className="theme-editor-color-row">
                <label className="theme-editor-field">
                  <span>Primary color</span>
                  <input
                    type="color"
                    value={form.themeConfig.primary_color || "#2563eb"}
                    onChange={(e) => setBaseColor("primary_color", e.target.value)}
                  />
                </label>
                <label className="theme-editor-field">
                  <span>Secondary color</span>
                  <input
                    type="color"
                    value={form.themeConfig.secondary_color || "#06b6d4"}
                    onChange={(e) => setBaseColor("secondary_color", e.target.value)}
                  />
                </label>
                <label className="theme-editor-field">
                  <span>Text color</span>
                  <input
                    type="color"
                    value={form.themeConfig.text_color || "#1e3a8a"}
                    onChange={(e) => setBaseColor("text_color", e.target.value)}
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

              <div className="theme-editor-layout-note">
                Navbar, sidebar, footer, buttons and the other sections pick their colors from these three automatically.
                Change any of them under "Colors by section" to override it.
                {manualFields.length > 0 ? (
                  <button type="button" className="theme-editor-add-btn" onClick={resetToAutoColors}>
                    Auto-fill all colors
                  </button>
                ) : null}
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
                        {(groupDef.numericFields || []).map(([field, label, range]) => (
                          <label className="theme-editor-field" key={field}>
                            <span>{label}</span>
                            <input
                              type="number"
                              min={range.min}
                              max={range.max}
                              step={range.step}
                              value={form.themeConfig[groupDef.group]?.[field] ?? 0}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                if (e.target.value === "" || Number.isNaN(parsed)) return;
                                setGroupColor(groupDef.group, field, Math.min(range.max, Math.max(range.min, parsed)));
                              }}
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
                              <div className="theme-editor-mode-toggle" role="group" aria-label="Section display mode">
                                {LAYOUT_MODE_OPTIONS.map((opt) => (
                                  <button
                                    type="button"
                                    key={opt.value}
                                    className={mode === opt.value ? "active" : ""}
                                    aria-pressed={mode === opt.value}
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

        </form>
        </div>
      </div>
    </div>

    {editorToast ? <div className="theme-float-toast theme-float-toast--top" role="status">{editorToast}</div> : null}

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
  const [detailTheme, setDetailTheme] = useState(null);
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
      const normalizedThemes = normalizeCustomThemeList(themes);
      setCustomThemes(normalizedThemes);
      setCachedPageData(THEME_PAGE_CACHE_NS, locationTrustId, { trust, customThemes: normalizedThemes });
    } catch {
      // Custom themes are additive; a failure here shouldn't block preset themes from showing.
    }
  };

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!locationTrustId) return;
      setError("");

      const cached = getCachedPageData(THEME_PAGE_CACHE_NS, locationTrustId);
      if (cached) {
        setCustomThemes(cached.customThemes);
        setTrust(cached.trust);
        setSelectedTemplateId(cached.trust?.template_id || localStorage.getItem(STORAGE_THEME_KEY) || "");
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const [trustData, customThemeData] = await Promise.all([
          fetchTrustDetails(locationTrustId),
          fetchCustomThemes(locationTrustId)
        ]);

        if (!active) return;

        const normalizedThemes = normalizeCustomThemeList(customThemeData);
        setCustomThemes(normalizedThemes);
        setTrust(trustData);
        setSelectedTemplateId(trustData?.template_id || localStorage.getItem(STORAGE_THEME_KEY) || "");
        setCachedPageData(THEME_PAGE_CACHE_NS, locationTrustId, { trust: trustData, customThemes: normalizedThemes });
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

  const appliedTheme = [...myThemes, ...otherThemes].find(isThemeApplied);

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
  };

  const handleViewTheme = (theme) => {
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
      const updatedThemes = customThemes.map((item) => ({
        ...item,
        is_applied: item.id === theme.id
      }));
      setCustomThemes(updatedThemes);
      setDetailTheme((current) => (current?.id === theme.id ? { ...current } : current));
      setCachedPageData(THEME_PAGE_CACHE_NS, trustId, { trust: updatedTrust, customThemes: updatedThemes });
    } catch (err) {
      setError(err.message || "Unable to apply theme.");
    } finally {
      setApplyingId("");
    }
  };

  // Create now has its own page; the modal editor is still used for editing.
  const openCreateEditor = () => {
    navigate("/setting/theme/create", { state: { trustId, trust } });
  };

  const openEditEditor = (theme) => {
    navigate("/setting/theme/create", { state: { trustId, trust, themeId: theme.id } });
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
      clearThemeDraft(`${trustId}:${editorState?.mode === "edit" ? editorState.theme?.id : "new"}`);
      await loadCustomThemes();
      setEditorState(null);
    } catch (err) {
      setEditorError(err.message || "Unable to save theme.");
    } finally {
      setEditorSaving(false);
    }
  };

  // Keep the loader up until the themes and the section options the cards use are both ready.
  const pageLoading = loading || featuresStatus === "loading";

  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--ta": themeColor, "--ta-text": readableTextOn(themeColor) } : undefined;

  return (
    <PageShell showAppSwitcher
      title="Theme"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="theme-page-header module-page-header">
          <button type="button" className="theme-back-btn module-page-back" onClick={() => goBack(navigate, "/setting")} aria-label="Back to settings">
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
          </div>
          <button type="button" className="theme-page-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="theme-root-panel" style={themeStyle} key={trustId}>
        <div className="theme-mobile-head">
          <div className="theme-mobile-head-copy">
            <h2>Choose a theme</h2>
            {appliedTheme ? (
              <p className="theme-applied-hint">
                {resolveTrustName(trust)} is using <strong>{appliedTheme.name || "Unnamed Theme"}</strong>
              </p>
            ) : null}
          </div>
          <button type="button" className="theme-mobile-create" onClick={openCreateEditor}>
            <Plus size={14} />
            Create theme
          </button>
        </div>

        {error ? <div className="theme-error">{error}</div> : null}

        {pageLoading ? <PageLoader overlay /> : null}

        {!pageLoading && customThemes.length === 0 ? (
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
            {!pageLoading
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
          {!pageLoading && visibleThemes.length === 0 ? (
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

      {detailTheme ? (
        <div
          className="theme-modal-overlay"
          role="presentation"
          style={themeStyle}
          onClick={closeDetailTheme}
        >
          <div className="theme-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="theme-modal-head">
              <div>
                <h3>{detailTheme.name}</h3>
              </div>
              <div className="theme-modal-head-actions">
                {(() => {
                  const detailApplied = String(activeTemplateId || "") === String(detailTheme.id || "");
                  return (
                    <button
                      type="button"
                      className={detailApplied ? "theme-detail-apply applied" : "theme-detail-apply"}
                      onClick={() => handleAssign(detailTheme)}
                    >
                      {detailApplied ? <Check size={16} /> : null}
                      {detailApplied ? "Applied" : "Apply"}
                    </button>
                  );
                })()}
                <button
                  type="button"
                  className="theme-modal-close"
                  onClick={closeDetailTheme}
                  aria-label="Close"
                >
                  x
                </button>
              </div>
            </div>

            {(() => {
              const detailLayoutOptions = buildLayoutOptions(featuresStatus === "error" ? null : homeFeatures || []);
              const detailOptionKeys = new Set(detailLayoutOptions.map((opt) => opt.key));
              const detailSavedLayout = [...new Set((detailTheme.home_layout || []).map(normalizeLayoutKey))];
              const detailHomeLayout = featuresStatus === "error"
                ? detailSavedLayout
                : detailSavedLayout.filter((key) => detailOptionKeys.has(key));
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

          </div>
        </div>
      ) : null}

      {editorState ? (
        <ThemeEditorModal
          mode={editorState.mode}
          initialTheme={editorState.theme}
          draftKey={`${trustId}:${editorState.mode === "edit" ? editorState.theme?.id : "new"}`}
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
