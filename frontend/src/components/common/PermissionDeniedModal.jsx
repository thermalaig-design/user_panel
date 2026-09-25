import { useEffect, useState } from "react";
import "./PermissionDeniedModal.css";

function PermissionDeniedModal({ open, featureLabel, onClose, reason = "permission" }) {
  const [dismissArmed, setDismissArmed] = useState(false);

  useEffect(() => {
    if (!open) {
      setDismissArmed(false);
      return undefined;
    }
    // Guard against mobile "ghost clicks": navigating here from a sidebar
    // link fires a delayed synthetic click after touchend, which lands on
    // whatever is now under that same spot once the old link is gone. Without
    // this delay, that stray click hits this overlay the instant it mounts
    // and closes it before it's ever seen, making the tap look like it just
    // redirected straight to the dashboard.
    const timer = setTimeout(() => setDismissArmed(true), 350);
    return () => clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  return (
    <div className="permission-denied-overlay" onClick={() => dismissArmed && onClose()}>
      <div className="permission-denied-card" onClick={(e) => e.stopPropagation()}>
        <h3>{reason === "disabled" ? "Feature unavailable" : "Access restricted"}</h3>
        <p>
          {reason === "disabled" ? (
            <>
              {featureLabel ? <strong>{featureLabel}</strong> : "This module"} is not currently enabled for your
              trust. Please contact your admin if you believe this is a mistake.
            </>
          ) : (
            <>
              You do not have permission to view {featureLabel ? <strong>{featureLabel}</strong> : "this module"}.
              Please contact your admin if you require access.
            </>
          )}
        </p>
        <div className="permission-denied-actions">
          <button type="button" className="permission-denied-ok-btn" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}

export default PermissionDeniedModal;
