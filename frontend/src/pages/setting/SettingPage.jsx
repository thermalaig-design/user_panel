import PageShell from "../../components/layout/PageShell";
import { ArrowRight, Landmark, Settings2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import "./SettingPage.css";

function SettingPage() {
  const navigate = useNavigate();

  return (
    <PageShell title="Setting">
      <section className="setting-shell">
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

          <button type="button" className="setting-module-card trust" onClick={() => navigate("/setting/manage-trust")}>
            <span className="setting-module-icon-wrap">
              <Landmark className="setting-module-icon" />
            </span>
            <span className="setting-module-copy">
              <span className="setting-module-title">Manage trust</span>
              <span className="setting-module-desc">Change trust name and logo</span>
            </span>
            <span className="setting-module-arrow">
              <ArrowRight className="setting-module-arrow-icon" />
            </span>
          </button>
        </div>
      </section>
    </PageShell>
  );
}

export default SettingPage;
