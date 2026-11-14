import { useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Droplet, Eye, GripVertical, LayoutGrid, Loader2, Lock, MousePointerClick, Pencil, Plus, Save, Trash2 } from "lucide-react";
import ThemeLivePreview from "./ThemeLivePreview";
import ColorField from "./ColorField";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

// Desktop (>=768px) layout of the Create Theme page: live preview on the left,
// Colours / Layout panel on the right. Like ThemeEditorMobile it owns no theme
// state - everything comes from ThemeEditorModal.

const BASE_COLORS = [
  { field: "primary_color", label: "Primary", hint: "Navbar, buttons, footer", fallback: "#2563eb", flat: false },
  { field: "secondary_color", label: "Secondary", hint: "Banner, accents", fallback: "#06b6d4", flat: false },
  { field: "icon_color", group: "quick_actions", label: "Icon", hint: "Tile and section icons", fallback: "#ffffff" },
  { field: "icon_bg_color", group: "quick_actions", label: "Icon BG", hint: "Icon background", fallback: "#2563eb", syncAccent: true }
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

function ContrastBadge({ bg, fg }) {
  if (!bg || !fg) return null;
  const [hi, lo] = [luminance(bg), luminance(fg)].sort((x, y) => y - x);
  const ratio = (hi + 0.05) / (lo + 0.05);
  const grade = ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA large" : "Low";
  return <span className={ratio >= 4.5 ? "ted-contrast" : "ted-contrast low"}>{ratio.toFixed(1)} : 1 · {grade}</span>;
}

function ColorRow({ label, value, onChange }) {
  return (
    <label className="ted-row">
      <span className="ted-swatch" style={{ background: value }}>
        <ColorField value={value} onChange={onChange} />
      </span>
      <span className="ted-row-copy"><strong>{label}</strong></span>
      <span className="ted-hex">{String(value).toUpperCase()}</span>
    </label>
  );
}

export default function ThemeEditorDesktop({
  form,
  setForm,
  nameInputRef,
  saving,
  error,
  advancedJsonError,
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
  resetAll,
  setAnimation,
  moveSection,
  layoutPeersOf,
  reorderSection,
  setSectionMode,
  removeSection,
  availableSections,
  onAddSection,
  draftRestored,
  draftSavedAt,
  draftTimeLabel,
  onDiscardDraft
}) {
  const appliedColor = useLoaderColor(); // primary colour of the trust's applied theme
  const [tab, setTab] = useState("colours");
  const [colorSel, setColorSel] = useState({ group: "navbar", label: "Navbar" });
  const [layoutSel, setLayoutSel] = useState(null);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const config = form.themeConfig;

  const interactive =
    tab === "colours"
      ? { mode: "colors", selected: colorSel.group, onSelect: (group, label) => { setColorSel({ group, label }); setSectionsOpen(true); } }
      : { mode: "layout", selected: layoutSel, onSelect: (key) => setLayoutSel(key), onReorder: reorderSection };

  const colorGroup = colorGroups.find((g) => g.group === colorSel.group) || null;
  const layoutKey = layoutSel && visibleLayout.includes(layoutSel) ? layoutSel : null;
  const layoutIndex = layoutKey ? visibleLayout.indexOf(layoutKey) : -1;
  // Position among its peers (sections + the Quick Action block, or tiles inside the grid).
  const layoutPeers = layoutKey ? layoutPeersOf(layoutKey) : [];
  const peerIndex = layoutKey ? layoutPeers.indexOf(layoutKey) : -1;
  const layoutOption = layoutKey ? optionByKey.get(layoutKey) : null;

  return (
    <form
      id="theme-editor-form"
      className="ted"
      onSubmit={onSubmit}
      style={appliedColor ? { "--tab-color": appliedColor, "--tab-text": readableTextOn(appliedColor) } : undefined}
    >
      <div className="ted-head">
        <label className="ted-head-copy">
          <span className="ted-name-label">Theme name <em>*</em></span>
          <span className="ted-name-box">
            <Pencil size={16} />
            <input
              ref={nameInputRef}
              className="ted-name"
              type="text"
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Type a name for your theme, e.g. Festive Blue"
            />
          </span>
        </label>
        <button type="button" className="ted-ghost-btn" onClick={resetAll}>Reset all</button>
        <button type="submit" className="ted-save-btn" disabled={saving}>
          {saving ? <Loader2 className="theme-editor-spin" size={16} /> : null}
          {saving ? "Saving..." : "Save & apply"}
        </button>
      </div>

      {error ? <div className="theme-error">{error}</div> : null}
      {advancedJsonError ? <div className="theme-error">{advancedJsonError}</div> : null}
      {draftRestored ? (
        <div className="theme-draft-banner" role="status">
          <span className="theme-draft-banner-icon"><Save size={18} /></span>
          <div className="theme-draft-banner-copy">
            <strong>Unsaved draft restored</strong>
            <span>
              {draftSavedAt ? `Last auto-saved ${draftTimeLabel}. ` : ""}
              Your earlier changes are back. Keep editing, or start fresh.
            </span>
          </div>
          <button type="button" className="theme-draft-discard" onClick={onDiscardDraft}>
            <Trash2 size={14} />
            Discard draft
          </button>
        </div>
      ) : null}

      <div className="ted-grid">
        <section className="ted-stage">
          <div className="ted-stage-top">
            <span className="ted-live"><i /> Live preview</span>
            <span className="ted-tip">
              <MousePointerClick size={13} />
              {tab === "colours" ? "Click any section to set its own colours" : "Drag a handle to reorder · tap a section to edit"}
            </span>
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

        <aside className="ted-panel">
          <div className="ted-tabs" role="tablist" style={appliedColor ? { "--tab-color": appliedColor, "--tab-text": readableTextOn(appliedColor) } : undefined}>
            <button type="button" role="tab" aria-selected={tab === "colours"} className={tab === "colours" ? "active" : ""} onClick={() => setTab("colours")}>
              <Droplet size={15} /> Colours
            </button>
            <button type="button" role="tab" aria-selected={tab === "layout"} className={tab === "layout" ? "active" : ""} onClick={() => setTab("layout")}>
              <LayoutGrid size={15} /> Layout
            </button>
          </div>

          {tab === "colours" ? (
            <>
              <h3>Theme colours</h3>
              <p className="ted-sub">Applied across the whole app. Click one to open the colour picker.</p>
              <div className="ted-list">
                {BASE_COLORS.map(({ field, group, label, hint, fallback, flat, syncAccent }) => {
                  const value = (group ? config[group]?.[field] : config[field]) || fallback;
                  const onPick = (v) => {
                    if (!group) return flat ? setFlatColor(field, v) : setBaseColor(field, v);
                    if (syncAccent) setFlatColor("accent_color", v);
                    setGroupColor(group, field, v);
                  };
                  return (
                    <label className="ted-row ted-row-card" key={field}>
                      <span className="ted-swatch big" style={{ background: value }}>
                        <ColorField value={value} onChange={onPick} />
                      </span>
                      <span className="ted-row-copy"><strong>{label}</strong><small>{hint}</small></span>
                      <span className="ted-hex">{String(value).toUpperCase()}</span>
                    </label>
                  );
                })}
              </div>

              <div className="ted-divider" />
              <button type="button" className="ted-collapse" aria-expanded={sectionsOpen} onClick={() => setSectionsOpen((v) => !v)}>
                <span className="ted-section-title"><i /> Section colours</span>
                <ChevronDown size={18} className={sectionsOpen ? "open" : ""} />
              </button>
              {sectionsOpen ? (
                <>
                  <p className="ted-sub">Click a section in the preview, or pick one here. These colours override the theme for that section only.</p>
                  <div className="ted-chips">
                {colorGroups.map((g) => (
                  <button
                    type="button"
                    key={g.group}
                    className={colorSel.group === g.group ? "active" : ""}
                    onClick={() => setColorSel({ group: g.group, label: g.title })}
                  >
                    {g.title}
                  </button>
                ))}
              </div>

              {colorGroup ? (
                <div className="ted-detail">
                  <div className="ted-detail-head">
                    <strong>{colorGroup.title}</strong>
                    {config[colorGroup.group]?.bg_color_1 && config[colorGroup.group]?.text_color ? (
                      <ContrastBadge bg={config[colorGroup.group].bg_color_1} fg={config[colorGroup.group].text_color} />
                    ) : null}
                  </div>
                  {colorGroup.fields.map(([field, label]) => (
                    <ColorRow
                      key={field}
                      label={label}
                      value={config[colorGroup.group]?.[field] || "#000000"}
                      onChange={(value) => setGroupColor(colorGroup.group, field, value)}
                    />
                  ))}
                  {(colorGroup.numericFields || []).map(([field, label, range]) => (
                    <label className="ted-row" key={field}>
                      <span className="ted-row-copy"><strong>{label}</strong></span>
                      <input
                        className="ted-number"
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
                  <button type="button" className="ted-link-btn" onClick={() => resetGroupColors(colorGroup.group)}>Reset this section</button>
                </div>
              ) : null}
                </>
              ) : null}
            </>
          ) : (
            <>
              <h3>Home screen layout</h3>
              <div className="ted-hint"><span className="ted-hint-icon"><GripVertical size={14} /></span>Hold the handle on a section in the preview and drag it to a new place.</div>
              <div className="ted-hint"><span className="ted-hint-icon alt"><MousePointerClick size={14} /></span>Click a section in the preview to collapse, expand, move or hide it.</div>

              {layoutKey ? (
                <div className="ted-detail">
                  <div className="ted-detail-head">
                    <div>
                      <strong>{layoutOption?.label || layoutKey}</strong>
                      <small className="ted-block">Position {peerIndex + 1} of {layoutPeers.length}</small>
                    </div>
                    <div className="ted-tools">
                      <button type="button" onClick={() => moveSection(layoutIndex, -1)} disabled={peerIndex <= 0} aria-label="Move up"><ArrowUp size={16} /></button>
                      <button type="button" onClick={() => moveSection(layoutIndex, 1)} disabled={peerIndex === layoutPeers.length - 1} aria-label="Move down"><ArrowDown size={16} /></button>
                      <button type="button" onClick={() => { removeSection(layoutKey); setLayoutSel(null); }} aria-label="Hide section"><Eye size={16} /></button>
                    </div>
                  </div>
                  {hasModeChoice(layoutOption) ? (
                    <div className="ted-mode-row">
                      <div className="ted-mode" role="group" aria-label="Section display mode">
                        {[...layoutModeOptions].reverse().map((opt) => (
                          <button
                            type="button"
                            key={opt.value}
                            className={(effectiveModes[layoutKey] || "content") === opt.value ? "active" : ""}
                            onClick={() => setSectionMode(layoutKey, opt.value)}
                          >
                            {opt.value === "box" ? "Collapse" : "Expand"}
                          </button>
                        ))}
                      </div>
                      <small>{(effectiveModes[layoutKey] || "content") === "box" ? "Shows as a tile" : "Shows full content"}</small>
                    </div>
                  ) : (
                    <p className="ted-sub">This section has a fixed display.</p>
                  )}
                  <button type="button" className="ted-link-btn" onClick={() => setLayoutSel(null)}><Check size={14} /> Done</button>
                </div>
              ) : (
                <div className="ted-detail ted-pinned">
                  <span className="ted-lock"><Lock size={16} /></span>
                  <div>
                    <strong>Navbar</strong>
                    <small className="ted-block">Pinned in place. Select another section to arrange it.</small>
                  </div>
                </div>
              )}

              {availableSections.length > 0 ? (
                <div className="ted-detail">
                  <strong>Hidden sections</strong>
                  {availableSections.map((opt) => (
                    <div className="ted-hidden-row" key={opt.key}>
                      <div>
                        <span>{opt.label}</span>
                        {opt.sublabel ? <small className="ted-block">{opt.sublabel}</small> : null}
                      </div>
                      <button type="button" className="ted-chip-btn" onClick={() => onAddSection(opt.key)}><Plus size={13} /> Show</button>
                    </div>
                  ))}
                </div>
              ) : null}

            </>
          )}
        </aside>
      </div>
    </form>
  );
}
