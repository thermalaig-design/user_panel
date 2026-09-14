import { memo, useEffect, useMemo, useRef, useState } from "react";
import SalesEngineStatusBadge from "./SalesEngineStatusBadge";

const MEMBER_ROW_HEIGHT = 56;
const MEMBER_ROW_OVERSCAN = 8;

const SalesEngineMemberRow = memo(function SalesEngineMemberRow({
  member,
  onMemberPreview,
  onToggleMember,
  rowNumber,
  selected,
}) {
  return (
    <tr
      className="sales-engine-clickable-row sales-engine-virtual-row"
      tabIndex={0}
      onClick={() => onMemberPreview?.(member)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onMemberPreview?.(member);
        }
      }}
    >
      <td
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleMember(member.id)}
          onClick={(event) => event.stopPropagation()}
          aria-label={`Select ${member.name || "member"}`}
        />
      </td>
      <td>{rowNumber}</td>
      <td>{member.name || "-"}</td>
      <td>{member.role || "-"}</td>
      <td>{member.mobile || "-"}</td>
      <td>{member.membershipNo || "-"}</td>
      <td>{member.company || "-"}</td>
      <td>
        <SalesEngineStatusBadge status={member.isActive ? "Active" : "Inactive"} />
      </td>
    </tr>
  );
});

function SalesEngineMemberTable({
  error,
  loading,
  members,
  onMemberPreview,
  onSelectAllMembers,
  onToggleMember,
  selectedMemberIds,
}) {
  const scrollRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);
  const selectedMemberIdSet = useMemo(
    () => new Set(selectedMemberIds.map(String)),
    [selectedMemberIds]
  );
  const selectedCount = members.reduce(
    (count, member) => count + (selectedMemberIdSet.has(String(member.id)) ? 1 : 0),
    0
  );
  const allVisibleSelected = members.length > 0 && selectedCount === members.length;
  const hasVirtualRows = !loading && !error && members.length > 0;
  const startIndex = hasVirtualRows
    ? Math.max(0, Math.floor(scrollTop / MEMBER_ROW_HEIGHT) - MEMBER_ROW_OVERSCAN)
    : 0;
  const visibleRowCount = hasVirtualRows
    ? Math.ceil(viewportHeight / MEMBER_ROW_HEIGHT) + MEMBER_ROW_OVERSCAN * 2
    : 0;
  const endIndex = hasVirtualRows ? Math.min(members.length, startIndex + visibleRowCount) : 0;
  const virtualMembers = hasVirtualRows ? members.slice(startIndex, endIndex) : [];
  const topSpacerHeight = startIndex * MEMBER_ROW_HEIGHT;
  const bottomSpacerHeight = Math.max(0, (members.length - endIndex) * MEMBER_ROW_HEIGHT);

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return undefined;

    const updateViewportHeight = () => setViewportHeight(element.clientHeight || 520);
    updateViewportHeight();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateViewportHeight);
      return () => window.removeEventListener("resize", updateViewportHeight);
    }

    const observer = new ResizeObserver(updateViewportHeight);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = 0;
    setScrollTop(0);
  }, [members]);

  return (
    <div
      className="sales-engine-create-table-wrap sales-engine-virtual-member-wrap"
      ref={scrollRef}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <table className="sales-engine-table sales-engine-member-table">
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={onSelectAllMembers}
                disabled={loading || members.length === 0}
                aria-label="Select all visible members"
              />
            </th>
            <th>#</th>
            <th>Member Name</th>
            <th>Role</th>
            <th>Mobile</th>
            <th>Membership No.</th>
            <th>Company</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan="8" className="sales-engine-empty-cell">
                Loading members...
              </td>
            </tr>
          ) : error ? (
            <tr>
              <td colSpan="8" className="sales-engine-empty-cell sales-engine-error-cell">
                {error}
              </td>
            </tr>
          ) : members.length > 0 ? (
            <>
              {topSpacerHeight > 0 ? (
                <tr className="sales-engine-virtual-spacer" aria-hidden="true">
                  <td colSpan="8" style={{ height: topSpacerHeight }} />
                </tr>
              ) : null}
              {virtualMembers.map((member, index) => (
                <SalesEngineMemberRow
                  key={member.id}
                  member={member}
                  onMemberPreview={onMemberPreview}
                  onToggleMember={onToggleMember}
                  rowNumber={startIndex + index + 1}
                  selected={selectedMemberIdSet.has(String(member.id))}
                />
              ))}
              {bottomSpacerHeight > 0 ? (
                <tr className="sales-engine-virtual-spacer" aria-hidden="true">
                  <td colSpan="8" style={{ height: bottomSpacerHeight }} />
                </tr>
              ) : null}
            </>
          ) : (
            <tr>
              <td colSpan="8" className="sales-engine-empty-cell">
                No members found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default SalesEngineMemberTable;
