import { CalendarDays, ChevronDown, RotateCcw, Search } from "lucide-react";

function SalesEngineCampaignFilters({
  categories,
  dateRange,
  hasFilters,
  memberRoleId,
  memberRoles,
  onCategoryChange,
  onClearFilters,
  onDateRangeChange,
  onMemberRoleChange,
  onSearchChange,
  onStatusChange,
  searchQuery,
  selectedCategoryId,
  status,
  statuses,
}) {
  return (
    <div className="sales-engine-filters">
      <label className="sales-engine-search-field">
        <Search size={18} />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search campaigns..."
        />
      </label>

      <label className="sales-engine-select-field">
        <CalendarDays size={17} />
        <select value={dateRange} onChange={(event) => onDateRangeChange(event.target.value)}>
          <option value="">Select date range</option>
        </select>
        <ChevronDown size={16} />
      </label>

      <label className="sales-engine-select-field">
        <select value={selectedCategoryId} onChange={(event) => onCategoryChange(event.target.value)}>
          <option value="">Category</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </label>

      <label className="sales-engine-select-field">
        <select value={memberRoleId} onChange={(event) => onMemberRoleChange(event.target.value)}>
          <option value="">Member Role</option>
          {memberRoles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </label>

      <label className="sales-engine-select-field">
        <select value={status} onChange={(event) => onStatusChange(event.target.value)}>
          <option value="">Status</option>
          {statuses.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </label>

      <button
        type="button"
        className="sales-engine-clear-btn"
        onClick={onClearFilters}
        disabled={!hasFilters}
      >
        <RotateCcw size={17} />
        <span>Clear Filters</span>
      </button>
    </div>
  );
}

export default SalesEngineCampaignFilters;
