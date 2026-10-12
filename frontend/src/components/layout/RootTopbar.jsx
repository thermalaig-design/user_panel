import { ArrowLeft, Menu } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { goBack } from "../../utils/navigation";

// Phone topbar for the main sections (Home, Quick Actions, Setting):
// back arrow | centered title | sidebar button. Desktop shows just the title.
function RootTopbar({ title, openMobileSidebar }) {
  const navigate = useNavigate();
  return (
    <div className="root-topbar module-page-header">
      <button type="button" className="module-page-back" aria-label="Go back" onClick={() => goBack(navigate, "/dashboard")}>
        <ArrowLeft size={18} />
      </button>
      <div className="module-page-copy">
        <h2>{title}</h2>
      </div>
      <button type="button" className="module-page-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
        <Menu size={18} />
      </button>
    </div>
  );
}

export default RootTopbar;
