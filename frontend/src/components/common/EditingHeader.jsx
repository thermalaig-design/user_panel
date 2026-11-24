import { ArrowLeftRight, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchTrustOptions } from "../../services/authService";
import { fetchTrustPanelDetails } from "../../services/trustService";
import PageLoader from "./PageLoader";
// The editing bar/banner styles live with the dashboard, which this mirrors.
import "../../pages/dashboard/DashboardPage.css";

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// "Editing: <app>" bar (opens Switch App) + "You're editing your app" banner
// (with Share), as shown at the top of the dashboard.
function EditingHeader({ showBanner = true, actions = null }) {
  const navigate = useNavigate();
  const [trust] = useState(getSelectedTrust);
  const trustId = String(trust?.id || "").trim();
  const [shareUrl, setShareUrl] = useState(() => String(trust?.web_app_url || trust?.webAppUrl || "").trim());
  const [shareLoading, setShareLoading] = useState(() => !shareUrl);
  const [switchingTrust, setSwitchingTrust] = useState(false);

  useEffect(() => {
    let active = true;
    if (!trustId) {
      setShareLoading(false);
      return undefined;
    }
    setShareLoading(true);
    fetchTrustPanelDetails(trustId)
      .then((details) => {
        if (active) setShareUrl(String(details?.web_app_url || "").trim());
      })
      .catch(() => {
        if (active) setShareUrl("");
      })
      .finally(() => {
        if (active) setShareLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trustId]);

  const handleShareApp = async () => {
    const url = shareUrl;
    if (!url) return;

    try {
      if (navigator.share) {
        await navigator.share({ title: `${trust?.name || "Trust"} app`, url });
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        return;
      }
    } catch {
      // Clipboard blocked (e.g. iframe permissions policy) — fall through to prompt.
    }

    window.prompt("Copy app link", url);
  };

  const handleSwitchTrust = async () => {
    if (switchingTrust) return;
    setSwitchingTrust(true);
    try {
      // Fetched on click so the 5-minute selection challenge is fresh.
      const options = await fetchTrustOptions({ fresh: true });
      if (!Array.isArray(options.trusts) || options.trusts.length < 2) return;
      navigate("/auth/select-trust", {
        state: { mode: "switch", trusts: options.trusts, currentTrustId: options.currentTrustId }
      });
    } catch (err) {
      console.error("[trust] failed to load trusts for switching:", err?.message || err);
    } finally {
      setSwitchingTrust(false);
    }
  };

  const shareTitle = !shareLoading && !shareUrl ? "App URL not available" : "";

  return (
    <>
      {switchingTrust ? <PageLoader overlay /> : null}

      <div className="dashboard-hero">
        <div
          className="dashboard-hero-switch"
          role="button"
          tabIndex={0}
          aria-label="Switch app"
          onClick={handleSwitchTrust}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              handleSwitchTrust();
            }
          }}
        >
          <h2>{trust?.name || "Selected Trust"}</h2>
          <ArrowLeftRight size={14} className="dashboard-hero-switch-icon" aria-hidden="true" />
        </div>
        <div className="dashboard-hero-actions">
          {actions}
          <button type="button" className="dashboard-share-app-btn" onClick={handleShareApp} disabled={!shareUrl} title={shareTitle}>
            <span className="dashboard-share-app-glow" aria-hidden="true" />
            <Share2 size={18} />
            <span>Share your app</span>
          </button>
        </div>
      </div>

      {showBanner ? (
      <section className="dashboard-edit-banner">
        <div className="dashboard-edit-banner-text">
          <h3>You’re editing your app</h3>
          <p>Changes made here will appear in your member app.</p>
        </div>
        <img className="dashboard-edit-banner-art" src="/app-edit-icon.gif" alt="" aria-hidden="true" />
        <div className="dashboard-edit-banner-mobile">
          <img className="dashboard-edit-banner-art-mobile" src="/app-edit-icon.gif" alt="" aria-hidden="true" />
          <button type="button" className="dashboard-share-app-btn" onClick={handleShareApp} disabled={!shareUrl} title={shareTitle}>
            <span className="dashboard-share-app-glow" aria-hidden="true" />
            <Share2 size={16} />
            <span>Share your app</span>
          </button>
        </div>
      </section>
      ) : null}
    </>
  );
}

export default EditingHeader;
