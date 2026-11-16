import { ChevronLeft, Menu } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import DonationsWorkspace from "../../components/quick-access/DonationsWorkspace";
import "./QuickAccessPage.css";
import { goBack } from "../../utils/navigation";

function DonationsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trustId = String(location.state?.trustId || location.state?.trust?.id || "").trim();

  return (
    <PageShell
      title="Donations"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header nb-header">
          <button type="button" className="sponsor-back-btn module-page-back nb-back" aria-label="Go back" onClick={() => goBack(navigate, "/quick-access")}>
            <ChevronLeft size={18} />
          </button>
          <div className="module-page-copy nb-title">
            <h2>Donations</h2>
          </div>
          <button type="button" className="quick-access-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <DonationsWorkspace trustId={trustId} />
    </PageShell>
  );
}

export default DonationsPage;
