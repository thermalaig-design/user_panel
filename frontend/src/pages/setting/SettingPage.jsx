import PageShell from "../../components/layout/PageShell";
import { ArrowRight, FileText, Landmark, Megaphone, PhoneCall, Settings2, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchHomeActionsByTrust } from "../../services/homeActionsService";
import { fetchMenuActionsByTrust } from "../../services/menuActionsService";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
import { isModuleEnabled, useModuleFlags } from "../../context/ModuleFlagsContext";
import "./SettingPage.css";

function SettingPage() {
  const navigate = useNavigate();
  const [moduleStates, setModuleStates] = useState({ home: {}, menu: {} });
  const { permissions, loading: permissionsLoading } = usePermissions();
  const { flags, loading: flagsLoading } = useModuleFlags();
  const [cardsAnimateIn, setCardsAnimateIn] = useState(false);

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

  const movedModules = [
    {
      id: "marquee",
      title: "Marquee",
      description: "Manage scrolling announcements",
      accentClass: "marquee",
      icon: Megaphone,
      path: "/home/marquee",
      actions: moduleStates.home
    },
    {
      id: "contact-us",
      title: "Contact Us",
      description: "Manage contact details",
      accentClass: "contact",
      icon: PhoneCall,
      path: "/contact-us",
      actions: moduleStates.menu
    }
  ].filter((module) => (
    (flagsLoading || isModuleEnabled(flags, module.id)) &&
    (permissionsLoading || canViewModule(permissions, module.id))
  ));

  return (
    <PageShell title="Setting">
      <section className={`setting-shell${cardsAnimateIn ? " modules-animate-in" : ""}`}>
        <div className="setting-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>

        <div className="setting-module-grid">
          <button type="button" className="setting-module-card theme" onClick={() => navigate("/setting/theme")}>
            <span className="setting-module-icon-wrap">
              <Settings2 className="setting-module-icon" />
            </span>
            <span className="setting-module-copy">
              <span className="setting-module-title">Theme</span>
              <span className="setting-module-desc">Preview and manage visual themes</span>
            </span>
            <span className="setting-module-arrow">
              <ArrowRight className="setting-module-arrow-icon" />
            </span>
          </button>

          <button type="button" className="setting-module-card features" onClick={() => navigate("/setting/features-control")}>
            <span className="setting-module-icon-wrap">
              <SlidersHorizontal className="setting-module-icon" />
            </span>
            <span className="setting-module-copy">
              <span className="setting-module-title">Features control</span>
              <span className="setting-module-desc">Turn app modules on or off</span>
            </span>
            <span className="setting-module-arrow">
              <ArrowRight className="setting-module-arrow-icon" />
            </span>
          </button>

          <button type="button" className="setting-module-card trust" onClick={() => navigate("/setting/manage-trust")}>
            <span className="setting-module-icon-wrap">
              <Landmark className="setting-module-icon" />
            </span>
            <span className="setting-module-copy">
              <span className="setting-module-title">Manage App</span>
              <span className="setting-module-desc">Change app name and logo</span>
            </span>
            <span className="setting-module-arrow">
              <ArrowRight className="setting-module-arrow-icon" />
            </span>
          </button>

          <button type="button" className="setting-module-card terms" onClick={() => navigate("/setting/terms-and-policies")}>
            <span className="setting-module-icon-wrap">
              <FileText className="setting-module-icon" />
            </span>
            <span className="setting-module-copy">
              <span className="setting-module-title">Terms and Policies</span>
              <span className="setting-module-desc">Review terms and privacy policy</span>
            </span>
            <span className="setting-module-arrow">
              <ArrowRight className="setting-module-arrow-icon" />
            </span>
          </button>

          {movedModules.map((module) => {
            const Icon = module.icon;
            const action = module.actions?.[module.id];
            return (
              <button
                key={module.id}
                type="button"
                className={`setting-module-card ${module.accentClass}`}
                onClick={() => navigate(module.path)}
              >
                <span className="setting-module-icon-wrap">
                  <Icon className="setting-module-icon" />
                </span>
                <span className="setting-module-copy">
                  <span className="setting-module-title">{action?.display_name || module.title}</span>
                  <span className="setting-module-desc">{action?.tagline || module.description}</span>
                </span>
                <span className="setting-module-arrow">
                  <ArrowRight className="setting-module-arrow-icon" />
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </PageShell>
  );
}

export default SettingPage;
