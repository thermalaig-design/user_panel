import { ChevronLeft, Menu, Plus } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import EventsWorkspace from "../../components/quick-access/EventsWorkspace";
import "./QuickAccessPage.css";
import { goBack } from "../../utils/navigation";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

function EventsPage() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const themeColor = useLoaderColor();
  const addBtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const isFormPage = pathname.endsWith("/create_event") || pathname.endsWith("/edit_details");
  const headingText = pathname.endsWith("/create_event") ? "New event" : pathname.endsWith("/edit_details") ? "Edit event" : "Events";

  return (
    <PageShell showAppSwitcher
      title="Events"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header nb-header">
          <button type="button" className="sponsor-back-btn module-page-back nb-back" aria-label="Go back" onClick={() => goBack(navigate, "/quick-access")}>
            <ChevronLeft size={18} />
          </button>
          <div className="module-page-copy nb-title">
            <h2>{headingText}</h2>
          </div>
          {isFormPage ? null : (
            <button type="button" className="nb-add" style={addBtnStyle} onClick={() => navigate("/quick-access/events/create_event")}>
              <Plus size={14} />
              <span>Add event</span>
            </button>
          )}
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
