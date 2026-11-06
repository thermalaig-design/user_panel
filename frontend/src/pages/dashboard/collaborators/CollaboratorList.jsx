import { Plus, Search } from "lucide-react";
import PageLoader from "../../../components/common/PageLoader";

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "C";
  return parts.slice(0, 2).map((part) => part[0].toUpperCase()).join("");
}

function CollaboratorList({ collaborators, loading, search, onSearchChange, selectedId, onSelect, onNewUser, newUserDisabled, themeStyle }) {
  return (
    <aside className="collab-list-panel">
      <label className="collab-search">
        <Search size={16} />
        <input
          type="search"
          placeholder="Search by name or number"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </label>

      <div className="collab-list-label">
        <span>ALL USERS</span>
        <span>{collaborators.length}</span>
      </div>

      <div className="collab-list">
        {onNewUser ? (
          <button type="button" className="collab-new-chip" onClick={onNewUser} disabled={newUserDisabled} style={themeStyle}>
            <Plus size={14} /> New user
          </button>
        ) : null}
        {loading ? <PageLoader /> : null}
        {!loading && collaborators.length === 0 ? (
          <p className="collab-empty">{search.trim() ? "No matching collaborators" : "No collaborators yet"}</p>
        ) : null}
        {!loading
          ? collaborators.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`collab-list-item${String(item.id) === String(selectedId) ? " active" : ""}`}
                onClick={() => onSelect(item)}
              >
                <span className="collab-avatar">{getInitials(item.name)}</span>
                <span className="collab-list-copy">
                  <strong>{item.name || "Unnamed"}</strong>
                  <small>{item.mobile || item.email || ""}</small>
                </span>
                {item.isSuperuser ? <span className="collab-badge">Superuser</span> : null}
              </button>
            ))
          : null}
      </div>
    </aside>
  );
}

export default CollaboratorList;
