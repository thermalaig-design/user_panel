import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Award,
  Bell,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  HandCoins,
  Home,
  Hospital,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Megaphone,
  Menu,
  Package,
  PanelLeft,
  Phone,
  Search,
  Star,
  UsersRound
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTrustPanelDetails, updateTrustFeatures } from "../../services/trustService";
import { MODULE_FLAGS_CHANGED_EVENT } from "../../context/ModuleFlagsContext";
import { getCachedPageData, setCachedPageData } from "../../lib/trustPageDataCache";
import "./FeaturesControlPage.css";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";

const FEATURES_PAGE_CACHE_NS = "features-control-page";
const DESKTOP_QUERY = "(min-width: 901px)";

// Desktop shows a selectable card grid with a details panel; phones keep the
// expand-in-place list.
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

const DISPLAY_LABELS = { home: "Home", sidebar: "Menu", both: "Both" };
const DISPLAY_OPTIONS = [
  { value: "home", label: "Home" },
  { value: "sideBar", label: "Menu" }
];

// Picks a recognisable icon from the feature's name; unknown ones get a generic grid icon.
const FEATURE_ICONS = [
  [/achieve/i, Award],
  [/gallery|photo|album/i, ImageIcon],
  [/contact|phone|call/i, Phone],
  [/notice/i, ClipboardList],
  [/event/i, CalendarDays],
  [/facilit/i, Hospital],
  [/donat/i, HandCoins],
  [/sponsor/i, Star],
  [/member|executive|directory/i, UsersRound],
  [/product|order|shop/i, Package],
  [/marquee|news|announce/i, Megaphone],
  [/notif|alert/i, Bell]
];

function getFeatureIcon(name) {
  const match = FEATURE_ICONS.find(([pattern]) => pattern.test(String(name || "")));
  return match ? match[1] : LayoutGrid;
}

function normalizeDisplayValue(value) {
  return String(value || "").trim().toLowerCase();
}

function getDisplayLabel(value) {
  return DISPLAY_LABELS[normalizeDisplayValue(value)] || value || "—";
}

// Maps any casing variant ("sidebar", "SideBar", ...) back to the exact
// option value the <select> and the backend expect ("home"/"sideBar"/"both").
function toCanonicalDisplayValue(value) {
  const normalized = normalizeDisplayValue(value);
  const match = DISPLAY_OPTIONS.find((option) => normalizeDisplayValue(option.value) === normalized);
  return match?.value || "";
}

// Only a feature whose display_option is "both" has a real choice to make —
// "home"/"sideBar" mean the placement is fixed, so no dropdown is shown.
function isDisplayChoiceEnabled(displayOption) {
  return normalizeDisplayValue(displayOption) === "both";
}

function resolveDisplayInApp(feature) {
  return feature.display_in_app || feature.default_display || feature.display_option || "";
}

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return String(JSON.parse(raw || "null")?.id || "").trim();
  } catch {
    return "";
  }
}

export default function FeaturesControlPage() {
  const navigate = useNavigate();
  const trustId = getSelectedTrustId();
  const [features, setFeatures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pendingIds, setPendingIds] = useState([]);
  const [error, setError] = useState("");
  const displayNameBaselineRef = useRef({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedId, setExpandedId] = useState("");
  const isDesktop = useIsDesktop();
  const [selectedId, setSelectedId] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [displayDraft, setDisplayDraft] = useState("");
  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--fc-accent": themeColor, "--fc-accent-text": readableTextOn(themeColor) } : undefined;

  useEffect(() => {
    if (!trustId) {
      setLoading(false);
      return;
    }

    const cached = getCachedPageData(FEATURES_PAGE_CACHE_NS, trustId);
    if (cached) {
      setFeatures(cached);
      displayNameBaselineRef.current = Object.fromEntries(
        cached.map((feature) => [feature.features_id, feature.display_name || ""])
      );
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    fetchTrustPanelDetails(trustId)
      .then((trust) => {
        const loaded = trust?.features || [];
        if (!cancelled) {
          setFeatures(loaded);
          displayNameBaselineRef.current = Object.fromEntries(
            loaded.map((feature) => [feature.features_id, feature.display_name || ""])
          );
          setCachedPageData(FEATURES_PAGE_CACHE_NS, trustId, loaded);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Unable to load features.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [trustId]);

  const applyFeatureUpdate = async (featuresId, patch, rollbackPatch, onSuccess) => {
    if (!trustId || pendingIds.includes(featuresId)) return;
    setError("");
    setPendingIds((ids) => [...ids, featuresId]);
    setFeatures((current) => current.map((feature) => (
      feature.features_id === featuresId ? { ...feature, ...patch } : feature
    )));

    try {
      const updatedTrust = await updateTrustFeatures(trustId, [{ features_id: featuresId, ...patch }]);
      if (Array.isArray(updatedTrust?.features)) {
        setFeatures(updatedTrust.features);
        displayNameBaselineRef.current = Object.fromEntries(
          updatedTrust.features.map((feature) => [feature.features_id, feature.display_name || ""])
        );
        setCachedPageData(FEATURES_PAGE_CACHE_NS, trustId, updatedTrust.features);
      }
      window.dispatchEvent(new Event(MODULE_FLAGS_CHANGED_EVENT));
      onSuccess?.();
    } catch (err) {
      setFeatures((current) => current.map((feature) => (
        feature.features_id === featuresId ? { ...feature, ...rollbackPatch } : feature
      )));
      setError(err.message || "Unable to update feature.");
    } finally {
      setPendingIds((ids) => ids.filter((id) => id !== featuresId));
    }
  };

  const handleToggle = (feature) => {
    const nextEnabled = feature.is_enabled !== true;
    applyFeatureUpdate(
      feature.features_id,
      { is_enabled: nextEnabled },
      { is_enabled: feature.is_enabled }
    );
  };

  const handleDisplayChange = (feature, nextValue) => {
    applyFeatureUpdate(
      feature.features_id,
      { display_in_app: nextValue },
      { display_in_app: feature.display_in_app }
    );
  };

  const handleDisplayNameInput = (featuresId, value) => {
    setFeatures((current) => current.map((feature) => (
      feature.features_id === featuresId ? { ...feature, display_name: value } : feature
    )));
  };

  const handleDisplayNameBlur = (feature) => {
    const trimmed = (feature.display_name || "").trim();
    const baseline = displayNameBaselineRef.current[feature.features_id] || "";
    if (trimmed === baseline) return;

    applyFeatureUpdate(
      feature.features_id,
      { display_name: trimmed },
      { display_name: baseline },
      () => {
        displayNameBaselineRef.current[feature.features_id] = trimmed;
      }
    );
  };

  const enabledCount = features.filter((feature) => feature.is_enabled === true).length;
  const selectedFeature = features.find((feature) => feature.features_id === selectedId) || null;

  // Desktop: keep a feature selected for the side panel.
  useEffect(() => {
    if (!isDesktop || features.length === 0) return;
    if (!features.some((feature) => feature.features_id === selectedId)) setSelectedId(features[0].features_id);
  }, [isDesktop, features, selectedId]);

  // Reset the panel's drafts whenever another feature is picked.
  useEffect(() => {
    if (!selectedFeature) return;
    setNameDraft(displayNameBaselineRef.current[selectedFeature.features_id] ?? selectedFeature.display_name ?? "");
    setDisplayDraft(toCanonicalDisplayValue(resolveDisplayInApp(selectedFeature)) || DISPLAY_OPTIONS[0].value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const handlePanelSave = () => {
    if (!selectedFeature) return;
    const baselineName = displayNameBaselineRef.current[selectedFeature.features_id] || "";
    const trimmed = nameDraft.trim();
    const currentDisplay = toCanonicalDisplayValue(resolveDisplayInApp(selectedFeature)) || DISPLAY_OPTIONS[0].value;
    const patch = {};
    const rollback = {};
    if (trimmed !== baselineName) {
      patch.display_name = trimmed;
      rollback.display_name = baselineName;
    }
    if (isDisplayChoiceEnabled(selectedFeature.display_option) && displayDraft !== currentDisplay) {
      patch.display_in_app = displayDraft;
      rollback.display_in_app = selectedFeature.display_in_app;
    }
    if (Object.keys(patch).length === 0) return;
    applyFeatureUpdate(selectedFeature.features_id, patch, rollback, () => {
      if ("display_name" in patch) displayNameBaselineRef.current[selectedFeature.features_id] = trimmed;
      setNameDraft(trimmed);
    });
  };

  const visibleFeatures = useMemo(() => {
    const term = search.trim().toLowerCase();
    return features.filter((feature) => {
      const enabled = feature.is_enabled === true;
      if (statusFilter === "on" && !enabled) return false;
      if (statusFilter === "off" && enabled) return false;
      if (!term) return true;
      return `${feature.name || ""} ${feature.display_name || ""}`.toLowerCase().includes(term);
    });
  }, [features, search, statusFilter]);

  return (
    <PageShell showAppSwitcher
      title="Features control"
      headerContent={({ openMobileSidebar }) => (
        <div className="features-control-header module-page-header">
          <button type="button" className="features-control-back module-page-back" onClick={() => goBack(navigate, "/setting")} aria-label="Back to settings">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Features control</h2>
            <p className="fc2-header-sub">Turn modules on or off for this app</p>
          </div>
          <button type="button" className="features-control-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="features-control-shell fc2" style={themeStyle}>
        {error ? <div className="features-control-alert">{error}</div> : null}

        {loading ? (
          <div className="features-control-loader">
            <Loader2 className="features-control-spin" size={28} />
            <span>Loading features...</span>
          </div>
        ) : features.length === 0 ? (
          <div className="features-control-empty">No features are configured for this app yet.</div>
        ) : (
          <>
            <div className="fc2-tools">
              <label className="fc2-search">
                <Search size={16} aria-hidden="true" />
                <input placeholder="Search features" value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              <div className="fc2-filter" role="tablist" aria-label="Filter features">
                {[
                  ["all", "All"],
                  ["on", "On"],
                  ["off", "Off"]
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === value}
                    className={statusFilter === value ? "active" : ""}
                    onClick={() => setStatusFilter(value)}
                  >
                    {label}
                    <span className="fc2-filter-count">
                      {value === "all" ? features.length : value === "on" ? enabledCount : features.length - enabledCount}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="fc2-list">
              {visibleFeatures.length === 0 ? <p className="fc2-empty">No features match.</p> : null}
              {visibleFeatures.map((feature, index) => {
                const enabled = feature.is_enabled === true;
                const isPending = pendingIds.includes(feature.features_id);
                const hasChoice = isDisplayChoiceEnabled(feature.display_option);
                const selectedDisplay = resolveDisplayInApp(feature);
                const canonical = toCanonicalDisplayValue(selectedDisplay) || DISPLAY_OPTIONS[0].value;
                const Icon = getFeatureIcon(feature.name);
                const open = !isDesktop && expandedId === feature.features_id;
                const selected = isDesktop && selectedId === feature.features_id;
                const label = feature.display_name || feature.name;

                return (
                  <article key={feature.features_id} className={`fc2-card${open ? " open" : ""}${selected ? " selected" : ""}${enabled ? "" : " off"}`}>
                    <div className="fc2-row">
                      <span className={`fc2-icon tone-${index % 6}`}>
                        <Icon size={20} />
                      </span>
                      <button
                        type="button"
                        className="fc2-main"
                        aria-expanded={isDesktop ? undefined : open}
                        aria-pressed={isDesktop ? selected : undefined}
                        onClick={() => (isDesktop ? setSelectedId(feature.features_id) : setExpandedId(open ? "" : feature.features_id))}
                      >
                        <strong>{label}</strong>
                        <span className={enabled ? "fc2-status on" : "fc2-status"}>
                          {enabled ? `On · ${getDisplayLabel(selectedDisplay)}` : "Off · hidden from members"}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="fc2-chevron"
                        aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
                        onClick={() => setExpandedId(open ? "" : feature.features_id)}
                      >
                        <ChevronDown size={18} />
                      </button>
                      <button
                        type="button"
                        className={`features-control-toggle fc2-switch ${enabled ? "on" : ""}`}
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`Toggle ${label}`}
                        disabled={isPending}
                        onClick={() => handleToggle(feature)}
                      >
                        <i />
                      </button>
                    </div>

                    {open ? (
                      <div className="fc2-details">
                        <label className="fc2-field">
                          <span>Name members see</span>
                          <input
                            type="text"
                            value={feature.display_name || ""}
                            placeholder={feature.name}
                            disabled={isPending}
                            onChange={(event) => handleDisplayNameInput(feature.features_id, event.target.value)}
                            onBlur={() => handleDisplayNameBlur(feature)}
                          />
                        </label>

                        <div className="fc2-field">
                          <span>Show in</span>
                          {hasChoice ? (
                            <div className="fc2-segment" role="radiogroup" aria-label={`Where ${label} appears`}>
                              {DISPLAY_OPTIONS.map((option) => (
                                <button
                                  key={option.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={canonical === option.value}
                                  className={canonical === option.value ? "active" : ""}
                                  disabled={isPending || !enabled}
                                  onClick={() => handleDisplayChange(feature, option.value)}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="fc2-fixed">{getDisplayLabel(feature.display_option)} only</span>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>

            {isDesktop && selectedFeature ? (() => {
              const feature = selectedFeature;
              const enabled = feature.is_enabled === true;
              const isPending = pendingIds.includes(feature.features_id);
              const hasChoice = isDisplayChoiceEnabled(feature.display_option);
              const fixedDisplay = toCanonicalDisplayValue(feature.display_option);
              const currentDisplay = toCanonicalDisplayValue(resolveDisplayInApp(feature)) || DISPLAY_OPTIONS[0].value;
              const shownDisplay = hasChoice ? displayDraft : fixedDisplay || currentDisplay;
              const Icon = getFeatureIcon(feature.name);
              const toneIndex = Math.max(features.findIndex((item) => item.features_id === feature.features_id), 0) % 6;
              const label = feature.display_name || feature.name;
              const dirty =
                nameDraft.trim() !== (displayNameBaselineRef.current[feature.features_id] || "") ||
                (hasChoice && displayDraft !== currentDisplay);

              return (
                <aside className="fc2-panel" aria-label={`${label} settings`}>
                  <div className={`fc2-panel-head${enabled ? "" : " off"}`}>
                    <span className={`fc2-icon tone-${toneIndex}`}>
                      <Icon size={22} />
                    </span>
                    <div>
                      <strong>{label}</strong>
                      <span className={enabled ? "fc2-status on" : "fc2-status"}>
                        {enabled ? `On · ${getDisplayLabel(resolveDisplayInApp(feature))}` : "Off · hidden from members"}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={`features-control-toggle fc2-switch ${enabled ? "on" : ""}`}
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Toggle ${label}`}
                      disabled={isPending}
                      onClick={() => handleToggle(feature)}
                    >
                      <i />
                    </button>
                  </div>

                  <label className="fc2-field">
                    <span>Name members see</span>
                    <input
                      type="text"
                      value={nameDraft}
                      placeholder={feature.name}
                      disabled={isPending}
                      onChange={(event) => setNameDraft(event.target.value)}
                      onKeyDown={(event) => event.key === "Enter" && handlePanelSave()}
                    />
                    <small>Shown as the module&apos;s title in the member app.</small>
                  </label>

                  <div className="fc2-field">
                    <span>Show in</span>
                    <div className="fc2-place" role="radiogroup" aria-label={`Where ${label} appears`}>
                      {DISPLAY_OPTIONS.map((option) => {
                        const active = shownDisplay === option.value;
                        const PlaceIcon = option.value === "home" ? Home : PanelLeft;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={active ? "active" : ""}
                            disabled={isPending || !enabled || !hasChoice}
                            onClick={() => setDisplayDraft(option.value)}
                          >
                            <PlaceIcon size={16} />
                            <strong>{option.label} only</strong>
                            <span>{option.value === "home" ? "On the home screen" : "In the app menu"}</span>
                          </button>
                        );
                      })}
                    </div>
                    {!hasChoice ? (
                      <small>This module can only be shown in the {getDisplayLabel(feature.display_option).toLowerCase()}.</small>
                    ) : null}
                  </div>

                  <button type="button" className="fc2-save" onClick={handlePanelSave} disabled={isPending || !dirty}>
                    {isPending ? "Saving..." : "Save changes"}
                  </button>
                </aside>
              );
            })() : null}
          </>
        )}
      </section>
    </PageShell>
  );
}
