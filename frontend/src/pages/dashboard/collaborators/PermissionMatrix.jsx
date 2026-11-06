import { Check } from "lucide-react";
import PageLoader from "../../../components/common/PageLoader";

export const PERMISSION_ACTIONS = [
  { key: "view", label: "View" },
  { key: "add", label: "Add" },
  { key: "edit", label: "Edit" },
  { key: "delete", label: "Delete" }
];

// `modules` is [{ id, label }] — already filtered to Feature Control-enabled modules.
function PermissionMatrix({ modules, loading, permissions, disabled, hideSelectAll = false, onToggle, onToggleColumn }) {
  if (loading) {
    return (
      <div className="collab-matrix-loading">
        <PageLoader />
      </div>
    );
  }
  if (modules.length === 0) {
    return <p className="collab-empty">No enabled features available</p>;
  }

  return (
    <>
    {/* Phone layout (shown via CSS only on small screens): one row per feature with toggle chips */}
    <div className="collab-mlist">
      {modules.map((module) => (
        <div key={module.id} className="collab-mrow">
          <strong>{module.label}</strong>
          <div className="collab-mchips">
            {PERMISSION_ACTIONS.map(({ key, label }) => {
              const on = Boolean(permissions[module.id]?.[key]);
              return (
                <button
                  key={key}
                  type="button"
                  className={`collab-mchip${on ? " on" : ""}`}
                  aria-pressed={on}
                  disabled={disabled}
                  onClick={() => onToggle(module.id, key, !on)}
                >
                  {on ? <Check size={11} /> : null} {label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
    <div className="collab-matrix-wrap">
      <table className="collab-matrix">
        <thead>
          <tr>
            <th>FEATURE</th>
            {PERMISSION_ACTIONS.map(({ key, label }) => {
              const allChecked = modules.every((m) => permissions[m.id]?.[key]);
              const someChecked = modules.some((m) => permissions[m.id]?.[key]);
              return (
                <th key={key}>
                  <label className="collab-check">
                    {hideSelectAll ? null : (
                      <input
                        type="checkbox"
                        aria-label={`Select all ${label}`}
                        checked={allChecked}
                        ref={(node) => {
                          if (node) node.indeterminate = someChecked && !allChecked;
                        }}
                        disabled={disabled}
                        onChange={(event) => onToggleColumn(key, event.target.checked)}
                      />
                    )}
                    <span>{label.toUpperCase()}</span>
                  </label>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {modules.map((module) => (
            <tr key={module.id}>
              <td>{module.label}</td>
              {PERMISSION_ACTIONS.map(({ key, label }) => (
                <td key={key}>
                  <input
                    type="checkbox"
                    aria-label={`${module.label} ${label}`}
                    checked={Boolean(permissions[module.id]?.[key])}
                    disabled={disabled}
                    onChange={(event) => onToggle(module.id, key, event.target.checked)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

export default PermissionMatrix;
