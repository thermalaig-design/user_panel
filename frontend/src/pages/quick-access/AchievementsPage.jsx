import { ChevronLeft, Menu, Plus } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import AchievementsWorkspace from "../../components/quick-access/AchievementsWorkspace";
import "./QuickAccessPage.css";
import { goBack } from "../../utils/navigation";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

function AchievementsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const themeColor = useLoaderColor();
  const addBtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const isFormPage = location.pathname.endsWith("/create_achievement") || location.pathname.endsWith("/edit_details");
  const headingText = location.pathname.endsWith("/create_achievement") ? "New achievement" : location.pathname.endsWith("/edit_details") ? "Edit achievement" : "Achievements";
  const trustId = String(location.state?.trustId || location.state?.trust?.id || "").trim();

  return (
    <PageShell showAppSwitcher
      title="Achievements"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header nb-header">
          <button type="button" className="sponsor-back-btn module-page-back nb-back" aria-label="Go back" onClick={() => goBack(navigate, "/quick-access")}>
            <ChevronLeft size={18} />
          </button>
          <div className="module-page-copy nb-title">
            <h2>{headingText}</h2>
          </div>
          {isFormPage ? null : (
            <button type="button" className="nb-add" style={addBtnStyle} onClick={() => navigate("/achievements/create_achievement", { state: { trustId } })}>
              <Plus size={14} />
              <span>Add achievement</span>
            </button>
          )}
          <button type="button" className="quick-access-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <AchievementsWorkspace trustId={trustId} />
    </PageShell>
  );
}

export default AchievementsPage;
