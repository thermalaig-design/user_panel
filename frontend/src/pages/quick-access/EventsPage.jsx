import { ArrowLeft, Menu } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import EventsWorkspace from "../../components/quick-access/EventsWorkspace";
import "./QuickAccessPage.css";
import { goBack } from "../../utils/navigation";

function EventsPage() {
  const navigate = useNavigate();

  return (
    <PageShell
      title="Events"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header">
          <button type="button" className="sponsor-back-btn module-page-back" aria-label="Go back" onClick={() => goBack(navigate, "/quick-access")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Events</h2>
            <p>Manage event updates and details.</p>
          </div>
          <button type="button" className="quick-access-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <EventsWorkspace />
    </PageShell>
  );
}

export default EventsPage;
