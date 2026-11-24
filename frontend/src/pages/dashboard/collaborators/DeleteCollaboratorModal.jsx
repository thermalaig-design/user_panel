function DeleteCollaboratorModal({ name, deleting, error, onConfirm, onCancel }) {
  return (
    <div className="collab-modal-backdrop" role="dialog" aria-modal="true" aria-label="Delete collaborator">
      <div className="collab-modal">
        <div className="collab-modal-head">
          <h3>Delete collaborator?</h3>
        </div>
        <p>{name ? `${name} will` : "This collaborator will"} lose all panel access. This cannot be undone.</p>
        {error ? <p className="collab-error">{error}</p> : null}
        <div className="collab-modal-actions">
          <button type="button" className="collab-btn" onClick={onCancel} disabled={deleting}>
            Cancel
          </button>
          <button type="button" className="collab-btn danger" onClick={onConfirm} disabled={deleting}>
            {deleting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default DeleteCollaboratorModal;
