import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronDown, Eye, Loader2, Palette, Pencil, Plus, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTrustDetails } from "../../services/trustService";
import {
  assignTemplateToTrust,
  createCustomTheme,
  fetchCustomTheme,
  fetchCustomThemes,
  updateCustomTheme
} from "../../services/themeService";
import "./ThemePage.css";

const STORAGE_THEME_KEY = "selectedThemeTemplateId";
const SETU_TRUST_ID = "7dfd3e03-7ff9-4543-9485-e169a4586738";

const HOME_LAYOUT_OPTIONS = [
  { key: "trustList", label: "Trust List" },
  { key: "marquee", label: "Marquee" },
  { key: "sponsors", label: "Sponsors" },
  { key: "gallery", label: "Gallery" },
  { key: "quickActions", label: "Quick Actions" },
  { key: "App Gallery", label: "App Gallery" },
  { key: "Product", label: "Product" },
  { key: "Launch App", label: "Launch App" }
];
const LAYOUT_MODE_SECTIONS = ["gallery", "sponsors", "App Gallery", "Product", "Launch App"];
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

function ThemeCard({ theme, active, trustName, onView, onApply, onEdit }) {
  const palette = getPreviewPalette(theme);
  const cardTitle = theme.name || "Unnamed Theme";
  const orgName = trustName || "Org Name";
  const canEdit = theme.is_custom && theme.is_my;

  return (
    <article className={active ? "theme-card active" : "theme-card"}>
      <button type="button" className="theme-card-preview" onClick={onView} aria-label={`View ${cardTitle}`}>
        <div
          className="theme-card-preview-shell"
          style={{
            background: `linear-gradient(135deg, ${palette.sidebar} 0%, ${palette.navbar} 100%)`
          }}
        >
          <div className="theme-card-preview-app" style={{ background: palette.pageBg }}>
            <div className="theme-card-preview-minihead">
              <span style={{ color: palette.heading }}>{orgName}</span>
              <span style={{ color: palette.heading }}>Menu</span>
            </div>
            <div className="theme-card-preview-minirow dark" style={{ background: palette.quickActions, color: palette.quickActionText }}>
              Sample quick action
            </div>
            <div className="theme-card-preview-minirow gold" style={{ background: palette.button, color: palette.buttonText }}>
              Donate Now
            </div>
            <div className="theme-card-preview-minirow dark gradient" style={{ background: `linear-gradient(90deg, ${palette.footer} 0%, ${palette.buttonAlt} 100%)`, color: palette.buttonAltText }}>
              Emergency update running...
            </div>
            <div className="theme-card-preview-minifooter" style={{ background: palette.footer, color: palette.homeFooterText }}>
              Home | Profile
            </div>
          </div>
        </div>
      </button>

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

const DEFAULT_HOME_LAYOUT = ["gallery", "sponsors", "marquee", "trustList", "quickActions"];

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
  return {
    name: theme.name || "",
    description: theme.description || "",
    templateKey: theme.template_key || TEMPLATE_KEY_OPTIONS[0] || "",
    themeConfig: mergeThemeConfig(theme.theme_config),
    homeLayout: Array.isArray(theme.home_layout) && theme.home_layout.length > 0 ? theme.home_layout : DEFAULT_HOME_LAYOUT,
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
                <span>{opt.key}</span>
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

function ThemeEditorModal({ mode, initialTheme, saving, error, onClose, onSubmit }) {
  const [form, setForm] = useState(() => themeToFormValues(initialTheme));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [advancedJson, setAdvancedJson] = useState("");
  const [advancedJsonError, setAdvancedJsonError] = useState("");
  const [showAddSection, setShowAddSection] = useState(false);

  const availableSections = HOME_LAYOUT_OPTIONS.filter((opt) => !form.homeLayout.includes(opt.key));

  const previewTheme = { theme_config: form.themeConfig };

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
    setForm((prev) => ({ ...prev, homeLayout: [...prev.homeLayout, key] }));
  };

  const removeSection = (key) => {
    setForm((prev) => ({
      ...prev,
      homeLayout: prev.homeLayout.filter((item) => item !== key),
      homeLayoutModes: Object.fromEntries(Object.entries(prev.homeLayoutModes).filter(([k]) => k !== key))
    }));
  };

  const moveSection = (index, direction) => {
    setForm((prev) => {
      const next = [...prev.homeLayout];
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= next.length) return prev;
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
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
      homeLayoutModes: form.homeLayoutModes,
      animations: form.animations,
      customCss: form.customCss
    });
  };

  return (
    <div className="theme-modal-overlay" role="presentation" onClick={onClose}>
      <div className="theme-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
        <div className="theme-modal-head">
          <div>
            <h3>{mode === "edit" ? "Edit Theme" : "Create Theme"}</h3>
            <p>Design colors, home sections and animations for this app.</p>
          </div>
          <button type="button" className="theme-modal-close" onClick={onClose} aria-label="Close">x</button>
        </div>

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

              <label className="theme-editor-field">
                <span>Description</span>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Optional short description"
                />
              </label>

              <label className="theme-editor-field">
                <span>Template key</span>
                <select
                  value={form.templateKey}
                  onChange={(e) => setForm((prev) => ({ ...prev, templateKey: e.target.value }))}
                >
                  {TEMPLATE_KEY_OPTIONS.map((key) => (
                    <option key={key} value={key}>{key}</option>
                  ))}
                </select>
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

              <div className="theme-editor-field">
                <span>Colors by section</span>
                <div className="theme-editor-color-groups">
                  {COLOR_GROUPS.map((groupDef) => (
                    <details className="theme-editor-color-group" key={groupDef.group}>
                      <summary>{groupDef.title}</summary>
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
              </div>

              <div className="theme-editor-field">
                <div className="theme-editor-layout-head">
                  <span>Home layout</span>
                  <button type="button" className="theme-editor-add-btn" onClick={() => setShowAddSection(true)}>
                    <Plus size={13} />
                    Add
                  </button>
                </div>
                <div className="theme-editor-layout-list">
                  {form.homeLayout.map((key, index) => {
                    const option = HOME_LAYOUT_OPTIONS.find((opt) => opt.key === key);
                    const mode = form.homeLayoutModes[key] || "content";
                    return (
                      <div className="theme-editor-layout-card" key={key}>
                        <div className="theme-editor-layout-card-info">
                          <strong>{option?.label || key}</strong>
                          <span>{key}</span>
                        </div>

                        {LAYOUT_MODE_SECTIONS.includes(key) ? (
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
                          <button type="button" onClick={() => moveSection(index, 1)} disabled={index === form.homeLayout.length - 1} aria-label={`Move ${key} down`}>
                            <ArrowDown size={13} />
                          </button>
                          <span className="theme-editor-order-badge">{index + 1}</span>
                          <button type="button" className="theme-editor-remove" onClick={() => removeSection(key)} aria-label={`Remove ${key}`}>
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {showAddSection ? (
                <AddSectionModal
                  options={availableSections}
                  onAdd={(key) => addSection(key)}
                  onClose={() => setShowAddSection(false)}
                />
              ) : null}

              <div className="theme-editor-field">
                <span>Animations</span>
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
              </div>

              <button type="button" className="theme-editor-advanced-toggle" onClick={() => setShowAdvanced((prev) => !prev)}>
                <ChevronDown size={16} className={showAdvanced ? "theme-select-chevron open" : "theme-select-chevron"} />
                Advanced
              </button>
              {showAdvanced ? (
                <>
                  <label className="theme-editor-field">
                    <span>Custom CSS</span>
                    <textarea
                      rows={6}
                      value={form.customCss}
                      onChange={(e) => setForm((prev) => ({ ...prev, customCss: e.target.value }))}
                      placeholder="Optional custom CSS overrides"
                    />
                  </label>
                  <label className="theme-editor-field">
                    <span>Full theme config (JSON) — overrides the color pickers above if filled in</span>
                    <textarea
                      rows={10}
                      value={advancedJson}
                      onChange={(e) => setAdvancedJson(e.target.value)}
                      placeholder={JSON.stringify(form.themeConfig, null, 2)}
                    />
                  </label>
                </>
              ) : null}
            </div>

            <div className="theme-editor-preview">
              <span className="theme-editor-preview-label">Live preview</span>
              <div className="theme-card-preview-shell" style={{ background: `linear-gradient(135deg, ${getPreviewPalette(previewTheme).sidebar} 0%, ${getPreviewPalette(previewTheme).navbar} 100%)` }}>
                <div className="theme-card-preview-app" style={{ background: getPreviewPalette(previewTheme).pageBg }}>
                  <div className="theme-card-preview-minihead">
                    <span style={{ color: getPreviewPalette(previewTheme).heading }}>{form.name || "Theme"}</span>
                    <span style={{ color: getPreviewPalette(previewTheme).heading }}>Menu</span>
                  </div>
                  <div className="theme-card-preview-minirow dark" style={{ background: getPreviewPalette(previewTheme).quickActions, color: getPreviewPalette(previewTheme).quickActionText }}>
                    Sample quick action
                  </div>
                  <div className="theme-card-preview-minirow gold" style={{ background: getPreviewPalette(previewTheme).button, color: getPreviewPalette(previewTheme).buttonText }}>
                    Donate Now
                  </div>
                  <div className="theme-card-preview-minirow dark gradient" style={{ background: `linear-gradient(90deg, ${getPreviewPalette(previewTheme).footer} 0%, ${getPreviewPalette(previewTheme).buttonAlt} 100%)`, color: getPreviewPalette(previewTheme).buttonAltText }}>
                    Emergency update running...
                  </div>
                  <div className="theme-card-preview-minifooter" style={{ background: getPreviewPalette(previewTheme).footer, color: getPreviewPalette(previewTheme).homeFooterText }}>
                    Home | Profile
                  </div>
                </div>
              </div>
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
  const [applyingId, setApplyingId] = useState("");
  const [themeFilter, setThemeFilter] = useState("all");
  const [editorState, setEditorState] = useState(null); // { mode: "create" | "edit", theme }
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorError, setEditorError] = useState("");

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

  const activeTemplateId = trust?.template_id || selectedTemplateId || "";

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
          onClick={() => {
            setDetailTheme(null);
            setShowSelectModal(true);
          }}
        >
          <div className="theme-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="theme-modal-head">
              <div>
                <h3>{detailTheme.name}</h3>
                <p>{detailTheme.description || "Manage and customize your app theme"}</p>
              </div>
              <button
                type="button"
                className="theme-modal-close"
                onClick={() => {
                  setDetailTheme(null);
                  setShowSelectModal(true);
                }}
                aria-label="Close"
              >
                x
              </button>
            </div>

            <div className="theme-preview-frame">
              <div className="theme-preview-sidebar" style={{ background: getPreviewPalette(detailTheme).sidebar }}>
                <div className="theme-preview-brand">UP</div>
                <div className="theme-preview-navs">
                  <span>Dashboard</span>
                  <span>Menu</span>
                  <span>Home</span>
                  <span>Settings</span>
                </div>
              </div>

              <div className="theme-preview-phone" style={{ background: getPreviewPalette(detailTheme).pageBg }}>
                <div className="theme-preview-phone-top" style={{ background: getPreviewPalette(detailTheme).navbar }} />
                <div className="theme-preview-phone-body">
                  <div className="theme-preview-chip" style={{ background: getPreviewPalette(detailTheme).quickActions }} />
                  <div className="theme-preview-chip short" style={{ background: getPreviewPalette(detailTheme).button }} />
                  <div className="theme-preview-chip narrow" style={{ background: getPreviewPalette(detailTheme).footer }} />
                </div>
                <div className="theme-preview-phone-footer" style={{ background: getPreviewPalette(detailTheme).footer }} />
              </div>
            </div>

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
