import { useEffect, useState } from "react";
import { ArrowLeft, Menu } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchTrustDetails, fetchTrustPanelDetails } from "../../services/trustService";
import { createCustomTheme, fetchCustomTheme, updateCustomTheme } from "../../services/themeService";
import { invalidateCachedPageData } from "../../lib/trustPageDataCache";
import { ThemeEditorModal, getStoredTrust, resolveTrustId, resolveTrustName } from "./ThemePage";
import "./ThemePage.css";

const THEME_PAGE_CACHE_NS = "theme-page";
const LIST_PATH = "/setting/theme";

// Full-page version of the "Create Theme" modal on the Theme page.
export default function ThemeCreatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trustId = resolveTrustId(location.state);
  const [trust, setTrust] = useState(location.state?.trust || getStoredTrust());
  const [homeFeatures, setHomeFeatures] = useState([]);
  const [featuresStatus, setFeaturesStatus] = useState("loading");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const themeId = location.state?.themeId || "";
  const isEdit = Boolean(themeId);
  const [theme, setTheme] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [themeLoading, setThemeLoading] = useState(isEdit);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia("(max-width: 767px)").matches);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const onChange = (event) => setIsMobile(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!trustId) navigate("/dashboard", { replace: true });
  }, [trustId, navigate]);

  useEffect(() => {
    if (!trustId) return undefined;
    let active = true;
    fetchTrustPanelDetails(trustId)
      .then((panel) => {
        if (!active) return;
        setHomeFeatures(Array.isArray(panel?.features) ? panel.features : []);
        setFeaturesStatus("ready");
      })
      .catch(() => {
        if (active) setFeaturesStatus("error");
      });
    if (!trust?.name) {
      fetchTrustDetails(trustId)
        .then((data) => active && setTrust(data))
        .catch(() => {});
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trustId]);

  useEffect(() => {
    if (!trustId || !themeId) return undefined;
    let active = true;
    setThemeLoading(true);
    fetchCustomTheme(trustId, themeId)
      .then((data) => active && setTheme(data))
      .catch((err) => active && setError(err.message || "Unable to load theme details."))
      .finally(() => active && setThemeLoading(false));
    return () => {
      active = false;
    };
  }, [trustId, themeId]);

  // Warn before the tab is closed/refreshed with unsaved changes.
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const requestLeave = () => {
    if (dirty && !saving) setConfirmLeave(true);
    else backToList();
  };

  const backToList = () => navigate(LIST_PATH, { state: { trustId, trust } });

  const handleSubmit = async (formValues) => {
    if (!trustId) return;
    setSaving(true);
    setError("");
    try {
      if (isEdit) await updateCustomTheme(trustId, themeId, formValues);
      else await createCustomTheme(trustId, formValues);
      try {
        localStorage.removeItem(`theme-editor-draft:${trustId}:${isEdit ? themeId : "new"}`);
      } catch {
        // ignore
      }
      // Drop the cached list so the new theme shows up immediately.
      invalidateCachedPageData(THEME_PAGE_CACHE_NS, trustId);
      backToList();
    } catch (err) {
      setError(err.message || "Unable to save theme.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell showAppSwitcher
      title={isEdit ? "Edit Theme" : "Create Theme"}
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="theme-page-header theme-editor-page-header module-page-header">
          <button type="button" className="theme-back-btn module-page-back" onClick={requestLeave} aria-label="Back to themes">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>{isEdit ? "Edit Theme" : "Create Theme"}</h2>
            <p>{isEdit ? "Update" : "New"} theme for {resolveTrustName(trust)}</p>
          </div>
          <button type="button" className="theme-page-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      {isEdit && themeLoading ? (
        <div className="theme-editor-layout-note">Loading theme...</div>
      ) : isEdit && !theme ? (
        <div className="theme-error">{error || "Theme not found."}</div>
      ) : (
        <ThemeEditorModal
          key={isEdit ? themeId : "new"}
          asPage
          mode={isEdit ? "edit" : "create"}
          initialTheme={isEdit ? theme : null}
          draftKey={`${trustId}:${isEdit ? themeId : "new"}`}
          trustName={resolveTrustName(trust)}
          homeFeatures={homeFeatures}
          featuresStatus={featuresStatus}
          saving={saving}
          error={error}
          onClose={requestLeave}
          onDirtyChange={setDirty}
          onSubmit={handleSubmit}
        />
      )}
      {confirmLeave ? (
        <div className="ted-confirm-wrap" role="presentation" onClick={() => setConfirmLeave(false)}>
          <div className="ted-confirm" role="alertdialog" aria-modal="true" aria-labelledby="ted-confirm-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="ted-confirm-title">Leave without saving?</h3>
            <p>You have unsaved changes to this theme. If you leave now they won't be applied.</p>
            <div className="ted-confirm-actions">
              <button type="button" className="ted-confirm-stay" onClick={() => setConfirmLeave(false)}>Keep editing</button>
              <button type="button" className="ted-confirm-leave" onClick={backToList}>Leave</button>
            </div>
          </div>
        </div>
      ) : null}
    </PageShell>
  );
}
