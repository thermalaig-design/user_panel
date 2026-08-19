import "./PermissionDeniedModal.css";

function PermissionDeniedModal({ open, featureLabel, onClose }) {
  if (!open) return null;

  return (
    <div className="permission-denied-overlay" onClick={onClose}>
      <div className="permission-denied-card" onClick={(e) => e.stopPropagation()}>
        <h3>Access restricted</h3>
        <p>
          You do not have permission to view {featureLabel ? <strong>{featureLabel}</strong> : "this module"}.
          Please contact your admin if you require access.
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
