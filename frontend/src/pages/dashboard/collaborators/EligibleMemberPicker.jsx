import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import PageLoader from "../../../components/common/PageLoader";

function EligibleMemberPicker({ members, loading, error, onSelect, onClose }) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((member) =>
      [member.name, member.mobile, member.email].some((value) => String(value || "").toLowerCase().includes(q))
    );
  }, [members, query]);

  return (
    <div className="collab-modal-backdrop" role="dialog" aria-modal="true" aria-label="Select member" onClick={onClose}>
      <div className="collab-modal collab-picker" onClick={(event) => event.stopPropagation()}>
        <div className="collab-modal-head">
          <h3>Select a member</h3>
          <button type="button" className="collab-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <label className="collab-search">
          <Search size={16} />
          <input
            type="search"
            placeholder="Search by name, mobile or email"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoFocus
          />
        </label>
        <div className="collab-picker-list">
          {loading ? <PageLoader /> : null}
          {!loading && error ? <p className="collab-error">{error}</p> : null}
          {!loading && !error && members.length === 0 ? (
            <p className="collab-empty">No eligible members available for this app</p>
          ) : null}
          {!loading && !error && members.length > 0 && filtered.length === 0 ? (
            <p className="collab-empty">No matching members</p>
          ) : null}
          {!loading && !error
            ? filtered.map((member) => (
                <button key={member.memberId} type="button" className="collab-list-item" onClick={() => onSelect(member)}>
                  <span className="collab-list-copy">
                    <strong>{member.name || "Unnamed"}</strong>
                    <small>{[member.mobile, member.email].filter(Boolean).join(" · ")}</small>
                  </span>
                </button>
              ))
            : null}
        </div>
      </div>
    </div>
  );
}

export default EligibleMemberPicker;
