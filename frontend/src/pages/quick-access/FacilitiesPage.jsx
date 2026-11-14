import { ArrowLeft, Menu } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import FacilitiesWorkspace from "../../components/quick-access/FacilitiesWorkspace";
import "./QuickAccessPage.css";
import { goBack } from "../../utils/navigation";

function FacilitiesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trustId = String(location.state?.trustId || location.state?.trust?.id || "").trim();

  return (
    <PageShell
      title="Facilities"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header">
          <button type="button" className="sponsor-back-btn module-page-back" aria-label="Go back" onClick={() => goBack(navigate, "/quick-access")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Facilities</h2>
            <p>Manage facility records from your trust database.</p>
          </div>
          <button type="button" className="quick-access-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <FacilitiesWorkspace trustId={trustId} />
    </PageShell>
  );
}

export default FacilitiesPage;
