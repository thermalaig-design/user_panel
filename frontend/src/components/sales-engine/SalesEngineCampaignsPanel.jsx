import SalesEngineCampaignFilters from "./SalesEngineCampaignFilters";
import SalesEngineCampaignsTable from "./SalesEngineCampaignsTable";
import SalesEnginePagination from "./SalesEnginePagination";

function SalesEngineCampaignsPanel({
  campaigns,
  categories,
  dateRange,
  endCount,
  hasFilters,
  memberRoleId,
  memberRoles,
  onCategoryChange,
  onClearFilters,
  onCreateCampaign,
  onDateRangeChange,
  onMemberRoleChange,
  onPageChange,
  onSearchChange,
  onStatusChange,
  page,
  pageSize,
  searchQuery,
  selectedCategoryId,
  startCount,
  status,
  statuses,
  totalCount,
  totalPages,
}) {
  return (
    <div className="sales-engine-panel">
      <div className="sales-engine-panel-head">
        <h2>Campaigns</h2>
        <p>View past campaigns, check status and run again if needed.</p>
      </div>

      <SalesEngineCampaignFilters
        categories={categories}
        dateRange={dateRange}
        hasFilters={hasFilters}
        memberRoleId={memberRoleId}
        memberRoles={memberRoles}
        onCategoryChange={onCategoryChange}
        onClearFilters={onClearFilters}
        onCreateCampaign={onCreateCampaign}
        onDateRangeChange={onDateRangeChange}
        onMemberRoleChange={onMemberRoleChange}
        onSearchChange={onSearchChange}
        onStatusChange={onStatusChange}
        searchQuery={searchQuery}
        selectedCategoryId={selectedCategoryId}
        status={status}
        statuses={statuses}
      />

      <SalesEngineCampaignsTable
        campaigns={campaigns}
        page={page}
        pageSize={pageSize}
        hasFilters={hasFilters}
        onClearFilters={onClearFilters}
      />

      <SalesEnginePagination
        endCount={endCount}
        onPageChange={onPageChange}
        page={page}
        startCount={startCount}
        totalCount={totalCount}
        totalPages={totalPages}
      />
    </div>
  );
}

export default SalesEngineCampaignsPanel;
