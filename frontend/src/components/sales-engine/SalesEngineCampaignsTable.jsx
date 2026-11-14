import { MoreVertical } from "lucide-react";
import SalesEngineStatusBadge from "./SalesEngineStatusBadge";

function formatCampaignDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString([], {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatProductsCount(count) {
  if (!count) return "-";
  return `${count} ${Number(count) === 1 ? "product" : "products"}`;
}

function SalesEngineCampaignsTable({ campaigns, page, pageSize, hasFilters, onClearFilters }) {
  return (
    <div className="sales-engine-table-wrap">
      <table className="sales-engine-table sales-engine-campaign-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Campaign Name</th>
            <th>Category</th>
            <th>Products</th>
            <th>Member Role</th>
            <th>Members</th>
            <th>Total Runs</th>
            <th>Created On</th>
            <th>Status</th>
            <th>Actions</th>
            <th aria-label="More actions" />
          </tr>
        </thead>
        <tbody>
          {campaigns.length > 0 ? (
            campaigns.map((campaign, index) => (
              <tr key={campaign.id}>
                <td data-label="#">{(page - 1) * pageSize + index + 1}</td>
                <td data-label="Campaign Name">{campaign.name || "-"}</td>
                <td data-label="Category">{campaign.categoryName || "-"}</td>
                <td data-label="Products">{formatProductsCount(campaign.productsCount)}</td>
                <td data-label="Member Role">{campaign.memberRoleName || "-"}</td>
                <td data-label="Members">{campaign.membersCount ?? "-"}</td>
                <td data-label="Total Runs">{campaign.totalRuns ?? "-"}</td>
                <td data-label="Created On">{formatCampaignDate(campaign.createdAt)}</td>
                <td data-label="Status">
                  <SalesEngineStatusBadge status={campaign.status} />
                </td>
                <td data-label="Actions">
                  <button type="button" className="sales-engine-details-btn">
                    View Details
                  </button>
                </td>
                <td data-label="More">
                  <button type="button" className="sales-engine-more-btn" aria-label="More campaign actions">
                    <MoreVertical size={18} />
                  </button>
                </td>
              </tr>
            ))
          ) : (
            <tr className="sales-engine-empty-row">
              <td colSpan="11" className="sales-engine-empty-cell">
                <div className="sales-engine-empty-state">
                  <p>{hasFilters ? "No campaigns match your filters." : "No campaigns found."}</p>
                  {hasFilters ? (
                    <span>Try adjusting or clearing your filters.</span>
                  ) : (
                    <span>Create your first campaign to see it here.</span>
                  )}
                  {hasFilters ? (
                    <button type="button" className="sales-engine-empty-clear-btn" onClick={onClearFilters}>
                      Clear Filters
                    </button>
                  ) : null}
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default SalesEngineCampaignsTable;
