import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Menu, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTrustPanelDetails, updateTrustFeatures } from "../../services/trustService";
import { getCachedPageData, setCachedPageData } from "../../lib/trustPageDataCache";
import "./FeaturesControlPage.css";

const FEATURES_PAGE_CACHE_NS = "features-control-page";

const DISPLAY_LABELS = { home: "Home", sidebar: "Sidebar", both: "Both" };
const DISPLAY_OPTIONS = [
  { value: "home", label: "Home" },
  { value: "sideBar", label: "Sidebar" }
];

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

  return (
    <PageShell
      title="Features control"
      headerContent={({ openMobileSidebar }) => (
        <div className="features-control-header module-page-header">
          <button type="button" className="features-control-back module-page-back" onClick={() => navigate("/setting")} aria-label="Back to settings">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Features control</h2>
            <p>Turn modules on or off for this app</p>
          </div>
          <button type="button" className="features-control-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="features-control-shell">
        {error ? <div className="features-control-alert">{error}</div> : null}

        {loading ? (
          <div className="features-control-loader">
            <Loader2 className="features-control-spin" size={28} />
            <span>Loading features...</span>
          </div>
        ) : features.length === 0 ? (
          <div className="features-control-empty">No features are configured for this app yet.</div>
        ) : (
          <div className="features-control-table-wrap">
            <table className="features-control-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Display name</th>
                  <th>Enabled</th>
                  <th>Display in app</th>
                </tr>
              </thead>
              <tbody>
                {features.map((feature) => {
                  const enabled = feature.is_enabled === true;
                  const isPending = pendingIds.includes(feature.features_id);
                  const hasChoice = isDisplayChoiceEnabled(feature.display_option);
                  const selectedDisplay = resolveDisplayInApp(feature);

                  return (
                    <tr key={feature.features_id}>
                      <td data-label="Feature">
                        <span className="features-control-title">{feature.name}</span>
                      </td>
                      <td data-label="Display name">
                        <input
                          type="text"
                          className="features-control-input"
                          value={feature.display_name || ""}
                          placeholder={feature.name}
                          disabled={isPending}
                          onChange={(event) => handleDisplayNameInput(feature.features_id, event.target.value)}
                          onBlur={() => handleDisplayNameBlur(feature)}
                        />
                      </td>
                      <td data-label="Enabled">
                        <button
                          type="button"
                          className={`features-control-toggle ${enabled ? "on" : ""}`}
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`Toggle ${feature.display_name || feature.name}`}
                          disabled={isPending}
                          onClick={() => handleToggle(feature)}
                        >
                          <i />
                        </button>
                      </td>
                      <td data-label="Display in app">
                        {hasChoice ? (
                          <select
                            className="features-control-select"
                            value={toCanonicalDisplayValue(selectedDisplay) || DISPLAY_OPTIONS[0].value}
                            disabled={isPending || !enabled}
                            onChange={(event) => handleDisplayChange(feature, event.target.value)}
                          >
                            {DISPLAY_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="features-control-badge">{getDisplayLabel(feature.display_option)}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </PageShell>
  );
}
