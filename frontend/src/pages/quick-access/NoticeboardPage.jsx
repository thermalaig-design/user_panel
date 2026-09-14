import { ArrowLeft, House } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import NoticeboardWorkspace from "../../components/quick-access/NoticeboardWorkspace";
import "./QuickAccessPage.css";

function NoticeboardPage() {
  const navigate = useNavigate();

  return (
    <PageShell
      title="Noticeboard"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header">
          <button type="button" className="sponsor-back-btn module-page-back" aria-label="Go back" onClick={() => navigate("/quick-access")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Noticeboard</h2>
            <p>Manage noticeboard records from your trust database.</p>
          </div>
          <button type="button" className="quick-access-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <House size={18} />
          </button>
        </div>
      )}
    >
      <NoticeboardWorkspace />
    </PageShell>
  );
}

export default NoticeboardPage;
