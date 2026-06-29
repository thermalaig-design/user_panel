import PageShell from "../../components/layout/PageShell";
import { ArrowRight, Settings2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import "./SettingPage.css";

function SettingPage() {
  const navigate = useNavigate();

  return (
    <PageShell
      title="Setting"
      headerContent={
        <div className="setting-page-header">
          <h1>Setting</h1>
        </div>
      }
    >
      <section className="setting-shell">
        <div className="setting-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>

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
      </section>
    </PageShell>
  );
}

export default SettingPage;
