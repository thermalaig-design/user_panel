import { useCallback, useState } from "react";
import { ChevronLeft, Menu, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import NoticeboardWorkspace from "../../components/quick-access/NoticeboardWorkspace";
import "./QuickAccessPage.css";
import { goBack } from "../../utils/navigation";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

function NoticeboardPage() {
  const navigate = useNavigate();
  const [createMode, setCreateMode] = useState({ open: false, editing: false });
  const [closeSignal, setCloseSignal] = useState(0);
  const [openSignal, setOpenSignal] = useState(0);
  const themeColor = useLoaderColor();
  const addBtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const handleCreateModeChange = useCallback(
    (open, editing) => setCreateMode((prev) => (prev.open === open && prev.editing === editing ? prev : { open, editing })),
    []
  );

  return (
    <PageShell showAppSwitcher
      title="Noticeboard"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header nb-header">
          <button type="button" className="sponsor-back-btn module-page-back nb-back" aria-label="Go back" onClick={() => (createMode.open ? setCloseSignal((value) => value + 1) : goBack(navigate, "/quick-access"))}>
            <ChevronLeft size={18} />
          </button>
          <div className="module-page-copy nb-title">
            <h2>{createMode.open ? (createMode.editing ? "Edit notice" : "New notice") : "Noticeboard"}</h2>
          </div>
          {createMode.open ? null : (
            <button type="button" className="nb-add" style={addBtnStyle} onClick={() => setOpenSignal((value) => value + 1)}>
              <Plus size={14} />
              <span>Add notice</span>
            </button>
          )}
          <button type="button" className="quick-access-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <NoticeboardWorkspace onCreateModeChange={handleCreateModeChange} closeSignal={closeSignal} openSignal={openSignal} />
    </PageShell>
  );
}

export default NoticeboardPage;
