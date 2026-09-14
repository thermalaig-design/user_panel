import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import SalesEngineMemberTable from "./SalesEngineMemberTable";
import SalesEngineRoleMultiSelect from "./SalesEngineRoleMultiSelect";

function SalesEngineMemberStep({
  error,
  loading,
  members,
  memberSearch,
  onBack,
  onMemberSearchChange,
  onMemberPreview,
  onNext,
  onRoleClear,
  onRoleSelectAll,
  onRoleSelectionChange,
  onSelectAllMembers,
  onToggleMember,
  roles,
  selectedMemberIds,
  selectedRoleIds,
  selectedRoles,
}) {
  const selectedRoleCount = selectedRoleIds.length;
  const roleName =
    selectedRoleCount === 1
      ? selectedRoles[0]?.name || "Members"
      : selectedRoleCount > 1
        ? `Members in ${selectedRoleCount} roles`
        : "All Members";

  return (
    <section className="sales-engine-create-panel">
      <div className="sales-engine-create-panel-head">
        <h2>Step 2: Select Members</h2>
        <p>Choose member roles and select the members you want to include in this campaign.</p>
      </div>

      <SalesEngineRoleMultiSelect
        disabled={loading}
        onChange={onRoleSelectionChange}
        onClear={onRoleClear}
        onSelectAll={onRoleSelectAll}
        roles={roles}
        selectedRoleIds={selectedRoleIds}
      />

      <div className="sales-engine-products-head">
        <div>
          <h3>{roleName} ({members.length})</h3>
          <p>Select one or more members to include in your campaign.</p>
        </div>
        <div className="sales-engine-products-actions">
          <label className="sales-engine-product-search">
            <Search size={18} />
            <input
              type="search"
              value={memberSearch}
              onChange={(event) => onMemberSearchChange(event.target.value)}
              placeholder="Search members..."
              disabled={loading}
            />
          </label>
        </div>
      </div>

      <SalesEngineMemberTable
        error={error}
        loading={loading}
        members={members}
        onMemberPreview={onMemberPreview}
        onSelectAllMembers={onSelectAllMembers}
        onToggleMember={onToggleMember}
        selectedMemberIds={selectedMemberIds}
      />

      <div className="sales-engine-create-footer">
        <button type="button" className="sales-engine-back-btn" onClick={onBack}>
          <ArrowLeft size={18} />
          <span>Back: Select Products</span>
        </button>
        <strong>{selectedMemberIds.length} members selected</strong>
        <button
          type="button"
          className="sales-engine-next-btn"
          onClick={onNext}
          disabled={selectedMemberIds.length === 0}
        >
          <span>Next: Review</span>
          <ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}

export default SalesEngineMemberStep;
