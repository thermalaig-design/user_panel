import { ArrowLeft, House } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import AchievementsWorkspace from "../../components/quick-access/AchievementsWorkspace";
import "./QuickAccessPage.css";

function AchievementsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trustId = String(location.state?.trustId || location.state?.trust?.id || "").trim();

  return (
    <PageShell
      title="Achievements"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header">
          <button type="button" className="sponsor-back-btn module-page-back" aria-label="Go back" onClick={() => navigate("/quick-access")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Achievements</h2>
            <p>Manage achievement records from your trust database.</p>
          </div>
          <button type="button" className="quick-access-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <House size={18} />
          </button>
        </div>
      )}
    >
      <AchievementsWorkspace trustId={trustId} />
    </PageShell>
  );
}

export default AchievementsPage;
