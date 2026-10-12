import EditingHeader from "../../components/common/EditingHeader";
import PageShell from "../../components/layout/PageShell";
import RootTopbar from "../../components/layout/RootTopbar";
import { ChevronRight, FileText, Landmark, Lock, Megaphone, Palette, PhoneCall, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchHomeActionsByTrust } from "../../services/homeActionsService";
import { fetchMenuActionsByTrust } from "../../services/menuActionsService";
import { getLoaderColor } from "../../utils/loaderTheme";
import { fetchTrustPanelDetails, updateTrustAppVisibility } from "../../services/trustService";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
import { isModuleEnabled, useModuleFlags } from "../../context/ModuleFlagsContext";
import "./SettingPage.css";

function getSelectedTrustId() {
  try {
    return String(JSON.parse(localStorage.getItem("selectedTrust") || "null")?.id || "").trim();
  } catch {
    return "";
  }
}

function getCachedIsPrivate() {
  try {
    const trust = JSON.parse(localStorage.getItem("selectedTrust") || "null");
    return String(trust?.app_visibility || "public").toLowerCase() === "private";
  } catch {
    return false;
  }
}

function SettingPage() {
  const navigate = useNavigate();
  const [moduleStates, setModuleStates] = useState({ home: {}, menu: {} });
  const { permissions, loading: permissionsLoading } = usePermissions();
  const { flags, loading: flagsLoading } = useModuleFlags();
  const [cardsAnimateIn, setCardsAnimateIn] = useState(false);
  const [isPrivate, setIsPrivate] = useState(getCachedIsPrivate);
  const [privacyLoaded, setPrivacyLoaded] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyError, setPrivacyError] = useState("");
  const themeColor = getLoaderColor();

  useEffect(() => {
    let cancelled = false;
    const trustId = getSelectedTrustId();
    if (!trustId) return undefined;
    fetchTrustPanelDetails(trustId)
      .then((trust) => {
        if (cancelled) return;
        setIsPrivate(String(trust?.app_visibility || "public").toLowerCase() === "private");
        setPrivacyLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setPrivacyLoaded(true);
      });
    const onChange = (event) => setIsPrivate(!event.detail?.isPublic);
    window.addEventListener("app-visibility-changed", onChange);
    return () => {
      cancelled = true;
      window.removeEventListener("app-visibility-changed", onChange);
    };
  }, []);

  const handleTogglePrivate = async () => {
    const trustId = getSelectedTrustId();
    if (!trustId || privacySaving || !privacyLoaded) return;
    const next = !isPrivate;
    setIsPrivate(next);
    setPrivacySaving(true);
    setPrivacyError("");
    try {
      await updateTrustAppVisibility(trustId, next ? "private" : "public");
    } catch (err) {
      setIsPrivate(!next);
      setPrivacyError(err?.message || "Unable to update app privacy. Please try again.");
    } finally {
      setPrivacySaving(false);
    }
  };

  useEffect(() => {
    setCardsAnimateIn(true);
    const timeout = window.setTimeout(() => setCardsAnimateIn(false), 900);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let trustId = "";
    try {
      const raw = localStorage.getItem("selectedTrust");
      trustId = String(JSON.parse(raw || "null")?.id || "").trim();
    } catch {
      trustId = "";
    }

    if (!trustId) return undefined;

    Promise.all([
      fetchHomeActionsByTrust(trustId).catch(() => ({})),
      fetchMenuActionsByTrust(trustId).catch(() => ({}))
    ]).then(([home, menu]) => {
      if (!cancelled) setModuleStates({ home, menu });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const isVisible = (id) =>
    (flagsLoading || isModuleEnabled(flags, id)) && (permissionsLoading || canViewModule(permissions, id));

  const groups = [
    {
      key: "look",
      label: "Look & identity",
      items: [
        { key: "theme", title: "Theme", description: "Preview and choose app colours", icon: Palette, tone: "rose", path: "/setting/theme" },
        { key: "manage", title: "Manage app", description: "Change app name and logo", icon: Landmark, tone: "teal", path: "/setting/manage-trust" }
      ]
    },
    {
      key: "content",
      label: "App content",
      items: [
        {
          key: "marquee",
          title: moduleStates.home?.marquee?.display_name || "Marquee",
          description: moduleStates.home?.marquee?.tagline || "Scrolling news banner on the home screen",
          icon: Megaphone,
          tone: "orange",
          path: "/home/marquee",
          moduleId: "marquee"
        },
        { key: "terms", title: "Terms & policies", description: "Review terms and privacy policy", icon: FileText, tone: "blue", path: "/setting/terms-and-policies" },
        {
          key: "contact",
          title: moduleStates.menu?.["contact-us"]?.display_name || "Contact us",
          description: moduleStates.menu?.["contact-us"]?.tagline || "Manage contact details",
          icon: PhoneCall,
          tone: "purple",
          path: "/contact-us",
          moduleId: "contact-us"
        }
      ]
    },
    {
      key: "controls",
      label: "Controls",
      items: [
        { key: "features", title: "Features control", description: "Turn app modules on or off", icon: SlidersHorizontal, tone: "amber", path: "/setting/features-control" }
      ]
    }
  ]
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.moduleId || isVisible(item.moduleId)) }))
    .filter((group) => group.items.length > 0);

  return (
    <PageShell
      title="Setting"
      headerContent={({ openMobileSidebar }) => <RootTopbar title="Setting" openMobileSidebar={openMobileSidebar} />}
    >
      <section className={`setting-shell setting-groups${cardsAnimateIn ? " modules-animate-in" : ""}`}>
        <EditingHeader showBanner={false} />

        {groups.map((group) => (
          <div key={group.key} className="setting-group">
            <h3 className="setting-group-label">{group.label}</h3>
            <div className="setting-group-card">
              {group.items.map(({ key, title, description, icon: Icon, tone, path }) => (
                <button key={key} type="button" className="setting-row" onClick={() => navigate(path)}>
                  <span className={`setting-row-icon tone-${tone}`}>
                    <Icon size={20} />
                  </span>
                  <span className="setting-row-copy">
                    <strong>{title}</strong>
                    <span>{description}</span>
                  </span>
                  <ChevronRight size={18} className="setting-row-chevron" />
                </button>
              ))}
              {group.key === "look" ? (
              <div className="setting-row setting-privacy-row">
                <span className="setting-row-icon tone-slate">
                  <Lock size={20} />
                </span>
                <span className="setting-row-copy">
                  <strong>Private app</strong>
                  <span>{isPrivate ? "Your app discovery is set to private." : "Turn on to set your app discovery to private."}</span>
                  {privacyError ? <span className="setting-privacy-error">{privacyError}</span> : null}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isPrivate}
                  aria-label="Set app discovery to private"
                  className={`setting-switch${isPrivate ? " on" : ""}`}
                  style={themeColor ? { "--switch-on": themeColor } : undefined}
                  disabled={!privacyLoaded || privacySaving}
                  onClick={handleTogglePrivate}
                >
                  <span className="setting-switch-knob" />
                </button>
              </div>
              ) : null}
            </div>
          </div>
        ))}
      </section>
    </PageShell>
  );
}

export default SettingPage;
