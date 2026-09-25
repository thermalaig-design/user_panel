import { useState } from "react";
import { CalendarDays, ChevronDown, Plus, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";

const DATE_RANGE_OPTIONS = [
  { value: "", label: "Select date range" },
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
];

function SalesEngineCampaignFilters({
  categories,
  dateRange,
  hasFilters,
  memberRoleId,
  memberRoles,
  onCategoryChange,
  onClearFilters,
  onCreateCampaign,
  onDateRangeChange,
  onMemberRoleChange,
  onSearchChange,
  onStatusChange,
  searchQuery,
  selectedCategoryId,
  status,
  statuses,
}) {
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const activeFilterCount = [dateRange, selectedCategoryId, memberRoleId, status].filter(Boolean).length;

  const filterFields = (
    <>
      <label className="sales-engine-select-field">
        <CalendarDays size={17} />
        <select value={dateRange} onChange={(event) => onDateRangeChange(event.target.value)}>
          {DATE_RANGE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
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
    </>
  );

  return (
    <div className="sales-engine-filters-wrap">
      <div className="sales-engine-filters-bar">
        <label className="sales-engine-search-field">
          <Search size={18} />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search campaigns..."
          />
        </label>

        <button
          type="button"
          className={mobileFiltersOpen ? "sales-engine-filter-toggle active" : "sales-engine-filter-toggle"}
          onClick={() => setMobileFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal size={16} />
          Filters
          {activeFilterCount > 0 ? <span className="sales-engine-filter-count">{activeFilterCount}</span> : null}
        </button>

        {onCreateCampaign ? (
          <button type="button" className="sales-engine-filters-create-btn" onClick={onCreateCampaign}>
            <Plus size={18} />
            <span>Create Campaign</span>
          </button>
        ) : null}

        <div className="sales-engine-filters-inline">
          {filterFields}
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
      </div>

      {mobileFiltersOpen ? (
        <div className="sales-engine-mobile-filter-sheet" role="presentation">
          <button
            type="button"
            className="sales-engine-mobile-filter-backdrop"
            aria-label="Close filters"
            onClick={() => setMobileFiltersOpen(false)}
          />
          <div className="sales-engine-mobile-filter-panel" role="dialog" aria-modal="true" aria-labelledby="sales-engine-mobile-filter-title">
            <div className="sales-engine-mobile-filter-head">
              <h3 id="sales-engine-mobile-filter-title">Filters</h3>
              <button type="button" className="sales-engine-mobile-filter-close" onClick={() => setMobileFiltersOpen(false)} aria-label="Close filters">
                <X size={18} />
              </button>
            </div>

            <div className="sales-engine-mobile-filter-body">{filterFields}</div>

            <div className="sales-engine-mobile-filter-footer">
              <button
                type="button"
                className="sales-engine-clear-btn"
                onClick={onClearFilters}
                disabled={!hasFilters}
              >
                <RotateCcw size={17} />
                <span>Clear Filters</span>
              </button>
              <button type="button" className="sales-engine-apply-btn" onClick={() => setMobileFiltersOpen(false)}>
                Show Results
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default SalesEngineCampaignFilters;
