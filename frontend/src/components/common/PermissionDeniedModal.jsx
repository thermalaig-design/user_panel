import "./PermissionDeniedModal.css";

function PermissionDeniedModal({ open, featureLabel, onClose, reason = "permission" }) {
  if (!open) return null;

  return (
    <div className="permission-denied-overlay" onClick={onClose}>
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
