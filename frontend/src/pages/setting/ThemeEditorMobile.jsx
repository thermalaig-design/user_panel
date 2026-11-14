import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Droplet, Eye, EyeOff, LayoutGrid, Loader2, Plus, Check, GripVertical, MousePointerClick } from "lucide-react";
import ThemeLivePreview from "./ThemeLivePreview";
import ColorField from "./ColorField";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

// Mobile (<768px) layout of the Create Theme page. It owns no theme state: the
// form, colour handlers and layout handlers all come from ThemeEditorModal, so it
// edits exactly the same data as the desktop editor - it only lays it out as
// Colours / Layout tabs with the live preview doubling as the picker.

const BASE_COLORS = [
  { field: "primary_color", label: "Primary", fallback: "#2563eb", flat: false },
  { field: "secondary_color", label: "Secondary", fallback: "#06b6d4", flat: false },
  { field: "icon_color", group: "quick_actions", label: "Icon", fallback: "#ffffff" },
  { field: "icon_bg_color", group: "quick_actions", label: "Icon BG", fallback: "#2563eb", syncAccent: true }
];

function luminance(hex) {
  let value = String(hex || "").replace("#", "").trim();
  if (value.length === 3) value = value.split("").map((ch) => ch + ch).join("");
  if (!/^[0-9a-f]{6}$/i.test(value)) return 0;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const s = parseInt(value.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function ContrastBadge({ bg, fg }) {
  if (!bg || !fg) return null;
  const ratio = contrast(bg, fg);
  const grade = ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA large" : "Low";
  return <span className={ratio >= 4.5 ? "tem-contrast" : "tem-contrast low"}>{ratio.toFixed(1)} : 1 · {grade}</span>;
}

function ColorRow({ label, value, onChange }) {
  return (
    <label className="tem-color-row">
      <span className="tem-swatch" style={{ background: value }}>
        <ColorField value={value} onChange={onChange} />
      </span>
      <span className="tem-color-label">{label}</span>
      <span className="tem-color-hex">{String(value).toUpperCase()}</span>
    </label>
  );
}

export default function ThemeEditorMobile({
  mode,
  form,
  setForm,
  nameInputRef,
  saving,
  error,
  advancedJsonError,
  onBack,
  onSubmit,
  trustName,
  colorGroups,
  animationTargets,
  animationOptions,
  layoutModeOptions,
  layoutOptions,
  optionByKey,
  visibleLayout,
  effectiveModes,
  featuresLoading,
  memberBannerEnabled,
  hasModeChoice,
  setBaseColor,
  setFlatColor,
  setGroupColor,
  resetGroupColors,
  setAnimation,
  moveSection,
  layoutPeersOf,
  reorderSection,
  setSectionMode,
  removeSection,
  availableSections,
  onAddSection
}) {
  const appliedColor = useLoaderColor(); // primary colour of the trust's applied theme
  const [tab, setTab] = useState("colours");
  const [sheet, setSheet] = useState(null); // { type: "color", group, label } | { type: "layout", key }
  const config = form.themeConfig;

  const interactive =
    tab === "colours"
      ? { mode: "colors", selected: sheet?.type === "color" ? sheet.group : null, onSelect: (group, label) => setSheet({ type: "color", group, label }) }
      : { mode: "layout", selected: sheet?.type === "layout" ? sheet.key : null, onSelect: (key) => setSheet({ type: "layout", key }), onReorder: reorderSection };

  const switchTab = (next) => {
    setSheet(null);
    setTab(next);
  };

  const colorGroup = sheet?.type === "color" ? colorGroups.find((g) => g.group === sheet.group) : null;
  const layoutKey = sheet?.type === "layout" && visibleLayout.includes(sheet.key) ? sheet.key : null;
  const layoutIndex = layoutKey ? visibleLayout.indexOf(layoutKey) : -1;
  // Position among its peers (sections + the Quick Action block, or tiles inside the grid).
  const layoutPeers = layoutKey ? layoutPeersOf(layoutKey) : [];
  const peerIndex = layoutKey ? layoutPeers.indexOf(layoutKey) : -1;
  const layoutOption = layoutKey ? optionByKey.get(layoutKey) : null;

  return (
    <form
      id="theme-editor-form"
      className="tem"
      onSubmit={onSubmit}
      style={appliedColor ? { "--tab-color": appliedColor, "--tab-text": readableTextOn(appliedColor) } : undefined}
    >
      <div className="tem-name-row">
        <label className="tem-name">
          <span>Theme name</span>
          <input
            ref={nameInputRef}
            type="text"
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="e.g. Festive Blue"
          />
        </label>
        <button type="submit" className="tem-save" disabled={saving}>
          {saving ? <Loader2 className="theme-editor-spin" size={16} /> : null}
          {saving ? "Saving" : "Save"}
        </button>
      </div>

      {error ? <div className="theme-error tem-error">{error}</div> : null}
      {advancedJsonError ? <div className="theme-error tem-error">{advancedJsonError}</div> : null}

      <div className="tem-tabs" role="tablist" style={appliedColor ? { "--tab-color": appliedColor, "--tab-text": readableTextOn(appliedColor) } : undefined}>
        <button type="button" role="tab" aria-selected={tab === "colours"} className={tab === "colours" ? "active" : ""} onClick={() => switchTab("colours")}>
          <Droplet size={15} /> Colours
        </button>
        <button type="button" role="tab" aria-selected={tab === "layout"} className={tab === "layout" ? "active" : ""} onClick={() => switchTab("layout")}>
          <LayoutGrid size={15} /> Layout
        </button>
      </div>

      {tab === "colours" ? (
        <section className="tem-panel">
          <h3>Theme colours</h3>
          <p>Applied across the whole app. Click one to open the colour picker.</p>
          <div className="tem-base">
            {BASE_COLORS.map(({ field, group, label, fallback, flat, syncAccent }) => {
              const value = (group ? config[group]?.[field] : config[field]) || fallback;
              const onPick = (v) => {
                if (!group) return flat ? setFlatColor(field, v) : setBaseColor(field, v);
                if (syncAccent) setFlatColor("accent_color", v);
                setGroupColor(group, field, v);
              };
              return (
                <label className="tem-base-card" key={field}>
                  <span className="tem-base-dot" style={{ background: value }} />
                  <strong>{label}</strong>
                  <em>{String(value).toUpperCase()}</em>
                  <ColorField value={value} onChange={onPick} />
                </label>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="tem-panel">
          <h3>Home screen layout</h3>
          <div className="tem-hint">
            <span className="tem-hint-icon"><GripVertical size={14} /></span>
            Hold the handle on a section in the preview and drag it to a new place.
          </div>
          <div className="tem-hint">
            <span className="tem-hint-icon alt"><MousePointerClick size={14} /></span>
            Tap a section in the preview to collapse, expand, move or hide it.
          </div>
          {availableSections.length > 0 ? (
            <div className="tem-hidden">
              <strong>Hidden sections</strong>
              {availableSections.map((opt) => (
                <div className="tem-hidden-row" key={opt.key}>
                  <div>
                    <span>{opt.label}</span>
                    {opt.sublabel ? <small>{opt.sublabel}</small> : null}
                  </div>
                  <button type="button" className="tem-chip-btn" onClick={() => onAddSection(opt.key)}>
                    <Plus size={13} /> Show
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      )}

      <section className="tem-preview">
        <div className="tem-preview-head">
          <span className="tem-live-dot" /> Live preview
        </div>
        <div className="tem-preview-tip">
          <MousePointerClick size={13} />
          {tab === "colours" ? "Tap any section to set its own colours" : "Drag a handle to reorder · tap a section to edit"}
        </div>
        <ThemeLivePreview
          themeConfig={form.themeConfig}
          homeLayout={featuresLoading ? [] : visibleLayout}
          layoutOptions={layoutOptions}
          homeLayoutModes={effectiveModes}
          animations={form.animations}
          trustName={trustName}
          memberBannerEnabled={memberBannerEnabled}
          interactive={interactive}
        />
      </section>

      {colorGroup ? (
        <div className="tem-sheet-wrap" role="presentation" onClick={() => setSheet(null)}>
          <div className="tem-sheet" role="dialog" aria-label={`${sheet.label} colours`} onClick={(e) => e.stopPropagation()}>
            <span className="tem-sheet-grip" />
            <div className="tem-sheet-head">
              <strong><i className="tem-dot" />{sheet.label || colorGroup.title}</strong>
              {config[colorGroup.group]?.bg_color_1 && config[colorGroup.group]?.text_color ? (
                <ContrastBadge bg={config[colorGroup.group].bg_color_1} fg={config[colorGroup.group].text_color} />
              ) : null}
            </div>
            <div className="tem-sheet-body">
              {colorGroup.fields.map(([field, label]) => (
                <ColorRow
                  key={field}
                  label={label}
                  value={config[colorGroup.group]?.[field] || "#000000"}
                  onChange={(value) => setGroupColor(colorGroup.group, field, value)}
                />
              ))}
              {(colorGroup.numericFields || []).map(([field, label, range]) => (
                <label className="tem-color-row" key={field}>
                  <span className="tem-color-label">{label}</span>
                  <input
                    className="tem-number"
                    type="number"
                    min={range.min}
                    max={range.max}
                    step={range.step}
                    value={config[colorGroup.group]?.[field] ?? 0}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      if (e.target.value === "" || Number.isNaN(parsed)) return;
                      setGroupColor(colorGroup.group, field, Math.min(range.max, Math.max(range.min, parsed)));
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="tem-sheet-actions">
              <button type="button" className="tem-ghost" onClick={() => resetGroupColors(colorGroup.group)}>Reset</button>
              <button type="button" className="tem-primary" onClick={() => setSheet(null)}>Done</button>
            </div>
          </div>
        </div>
      ) : null}

      {layoutKey ? (
        <div className="tem-sheet-wrap" role="presentation" onClick={() => setSheet(null)}>
          <div className="tem-sheet" role="dialog" aria-label="Section options" onClick={(e) => e.stopPropagation()}>
            <span className="tem-sheet-grip" />
            <div className="tem-sheet-head">
              <div className="tem-sheet-title">
                <span className="tem-sheet-icon"><LayoutGrid size={16} /></span>
                <div>
                  <strong>{layoutOption?.label || layoutKey}</strong>
                  <small>Position {peerIndex + 1} of {layoutPeers.length}</small>
                </div>
              </div>
              <div className="tem-sheet-tools">
                <button type="button" onClick={() => moveSection(layoutIndex, -1)} disabled={peerIndex <= 0} aria-label="Move up"><ArrowUp size={16} /></button>
                <button type="button" onClick={() => moveSection(layoutIndex, 1)} disabled={peerIndex === layoutPeers.length - 1} aria-label="Move down"><ArrowDown size={16} /></button>
                <button
                  type="button"
                  // Only marks the section to be hidden; it is applied when Done is tapped.
                  onClick={() => setSheet((prev) => ({ ...prev, hide: !prev.hide }))}
                  aria-label={sheet.hide ? "Keep section visible" : "Hide section"}
                  aria-pressed={Boolean(sheet.hide)}
                  className={sheet.hide ? "active" : ""}
                >
                  {sheet.hide ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            {hasModeChoice(layoutOption) ? (
              <div className="tem-mode-row">
                <div className="tem-mode" role="group" aria-label="Section display mode">
                  {[...layoutModeOptions].reverse().map((opt) => (
                    <button
                      type="button"
                      key={opt.value}
                      className={(effectiveModes[layoutKey] || "content") === opt.value ? "active" : ""}
                      aria-pressed={(effectiveModes[layoutKey] || "content") === opt.value}
                      onClick={() => setSectionMode(layoutKey, opt.value)}
                    >
                      {opt.value === "box" ? "Collapse" : "Expand"}
                    </button>
                  ))}
                </div>
                <small>{(effectiveModes[layoutKey] || "content") === "box" ? "Shows as a tile" : "Shows full content"}</small>
              </div>
            ) : (
              <p className="tem-fixed">This section has a fixed display.</p>
            )}
            <button
              type="button"
              className="tem-primary wide"
              onClick={() => {
                if (sheet.hide) removeSection(layoutKey);
                setSheet(null);
              }}
            >
              <Check size={16} /> Done
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
