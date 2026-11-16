import { ArrowLeftRight } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchTrustOptions } from "../../services/authService";
import PageLoader from "./PageLoader";
import "./MobileAppSwitcher.css";

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Phone-only "Editing: <app>" pill at the top of module pages; tapping it opens Switch App.
function MobileAppSwitcher() {
  const navigate = useNavigate();
  const [trust] = useState(getSelectedTrust);
  const [switching, setSwitching] = useState(false);

  const handleSwitch = async () => {
    if (switching) return;
    setSwitching(true);
    try {
      // Fetched on click so the selection challenge is fresh.
      const options = await fetchTrustOptions({ fresh: true });
      if (!Array.isArray(options.trusts) || options.trusts.length < 2) return;
      navigate("/auth/select-trust", {
        state: { mode: "switch", trusts: options.trusts, currentTrustId: options.currentTrustId }
      });
    } catch (err) {
      console.error("[trust] failed to load trusts for switching:", err?.message || err);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <>
      {switching ? <PageLoader overlay /> : null}
      <button type="button" className="mas-pill" onClick={handleSwitch} aria-label="Switch app">
        <span>
          Editing: <strong>{trust?.name || "Selected Trust"}</strong>
        </span>
        <ArrowLeftRight size={14} aria-hidden="true" />
      </button>
    </>
  );
}

export default MobileAppSwitcher;
