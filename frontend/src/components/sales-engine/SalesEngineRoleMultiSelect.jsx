import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

function SalesEngineRoleMultiSelect({
  disabled,
  onChange,
  onClear,
  onSelectAll,
  roles,
  selectedRoleIds,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const fieldRef = useRef(null);
  const selectedIds = useMemo(() => new Set(selectedRoleIds.map(String)), [selectedRoleIds]);
  const selectedRoles = useMemo(
    () => roles.filter((role) => selectedIds.has(String(role.id))),
    [roles, selectedIds],
  );
  const filteredRoles = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return roles;
    return roles.filter((role) => String(role.name || "").toLowerCase().includes(needle));
  }, [query, roles]);

  useEffect(() => {
    function handlePointerDown(event) {
      if (!fieldRef.current?.contains(event.target)) setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, []);

  function handleToggle(roleId) {
    const id = String(roleId);
    const nextIds = selectedIds.has(id)
      ? selectedRoleIds.filter((item) => String(item) !== id)
      : [...selectedRoleIds, id];
    onChange(nextIds);
  }

  function handleFieldKeyDown(event) {
    if (disabled) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen((value) => !value);
    }
  }

  return (
    <div className="sales-engine-create-field sales-engine-role-field" ref={fieldRef}>
      <span>Member Roles <strong>*</strong></span>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        className="sales-engine-category-multiselect"
        onClick={() => !disabled && setOpen((value) => !value)}
        onKeyDown={handleFieldKeyDown}
        aria-disabled={disabled}
        aria-expanded={open}
      >
        <span className="sales-engine-category-chips">
          {disabled ? (
            <span className="sales-engine-category-placeholder">Loading member roles...</span>
          ) : selectedRoles.length === 0 ? (
            <span className="sales-engine-category-placeholder">All members</span>
          ) : (
            selectedRoles.slice(0, 3).map((role) => (
              <span className="sales-engine-category-chip" key={role.id}>
                <span className="sales-engine-category-chip-label">{role.name}</span>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`Remove ${role.name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleToggle(role.id);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      event.stopPropagation();
                      handleToggle(role.id);
                    }
                  }}
                >
                  <X size={13} />
                </span>
              </span>
            ))
          )}
          {selectedRoles.length > 3 ? (
            <span className="sales-engine-category-chip is-count">+{selectedRoles.length - 3}</span>
          ) : null}
        </span>
        <ChevronDown size={18} />
      </div>

      {open ? (
        <div className="sales-engine-category-menu">
          <label className="sales-engine-category-search">
            <Search size={16} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search roles..."
              autoFocus
            />
          </label>

          <div className="sales-engine-category-menu-actions">
            <button type="button" onClick={onSelectAll} disabled={roles.length === 0}>
              Select All
            </button>
            <button type="button" onClick={onClear} disabled={selectedRoleIds.length === 0}>
              Clear
            </button>
          </div>

          <div className="sales-engine-category-options">
            {filteredRoles.length > 0 ? (
              filteredRoles.map((role) => {
                const checked = selectedIds.has(String(role.id));
                return (
                  <label className="sales-engine-category-option" key={role.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggle(role.id)}
                    />
                    <span>
                      <strong>{role.name}</strong>
                      <small>{role.memberCount || 0} members</small>
                    </span>
                  </label>
                );
              })
            ) : (
              <div className="sales-engine-category-empty">No roles found.</div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default SalesEngineRoleMultiSelect;
