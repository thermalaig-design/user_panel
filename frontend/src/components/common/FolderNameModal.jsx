import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import "./FolderNameModal.css";

function FolderNameModal({ open, title, label = "Folder name", initialValue = "", confirmLabel = "Save", busy = false, onCancel, onConfirm }) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setValue(initialValue);
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => clearTimeout(timer);
  }, [open, initialValue]);

  useEffect(() => {
    if (!open) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") onCancel?.();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--folder-theme": themeColor, "--folder-theme-text": readableTextOn(themeColor) } : undefined;

  const trimmed = value.trim();
  const canSubmit = Boolean(trimmed) && !busy;

  function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    onConfirm?.(trimmed);
  }

  return (
    <div className="folder-name-overlay" role="presentation" onClick={() => !busy && onCancel?.()}>
      <form
        className="folder-name-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-name-title"
        style={themeStyle}
        onClick={(event) => event.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <button type="button" className="folder-name-close" onClick={onCancel} aria-label="Close" disabled={busy}>
          <X size={18} />
        </button>
        <h3 id="folder-name-title">{title}</h3>
        <label className="folder-name-field">
          <span>{label}</span>
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Enter folder name"
            disabled={busy}
          />
        </label>
        <div className="folder-name-actions">
          <button type="button" className="folder-name-btn ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="folder-name-btn primary" disabled={!canSubmit}>
            {busy ? "Saving..." : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export default FolderNameModal;
