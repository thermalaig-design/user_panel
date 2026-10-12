import { Lock, X } from "lucide-react";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
// Modal styles live with the dashboard.
import "../../pages/dashboard/DashboardPage.css";

function PremiumFeatureModal({ open, onClose }) {
  if (!open) return null;

  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--pm-accent": themeColor, "--pm-accent-text": readableTextOn(themeColor) } : undefined;

  return (
    <div className="dashboard-premium-overlay" role="presentation" onClick={onClose}>
      <div
        className="dashboard-premium-modal"
        style={themeStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dashboard-premium-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="dashboard-premium-close" onClick={onClose} aria-label="Close premium feature modal">
          <X size={18} />
        </button>
        <div className="dashboard-premium-icon">
          <Lock size={24} />
        </div>
        <h3 id="dashboard-premium-title">This is a premium feature</h3>
        <p>Download reports are available with a premium subscription.</p>
        <button type="button" className="dashboard-premium-buy-btn">
          Buy Subscription
        </button>
      </div>
    </div>
  );
}

export default PremiumFeatureModal;
