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

function SalesEngineCampaignsTable({ campaigns, page, pageSize }) {
  return (
    <div className="sales-engine-table-wrap">
      <table className="sales-engine-table">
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
                <td>{(page - 1) * pageSize + index + 1}</td>
                <td>{campaign.name || "-"}</td>
                <td>{campaign.categoryName || "-"}</td>
                <td>{formatProductsCount(campaign.productsCount)}</td>
                <td>{campaign.memberRoleName || "-"}</td>
                <td>{campaign.membersCount ?? "-"}</td>
                <td>{campaign.totalRuns ?? "-"}</td>
                <td>{formatCampaignDate(campaign.createdAt)}</td>
                <td>
                  <SalesEngineStatusBadge status={campaign.status} />
                </td>
                <td>
                  <button type="button" className="sales-engine-details-btn">
                    View Details
                  </button>
                </td>
                <td>
                  <button type="button" className="sales-engine-more-btn" aria-label="More campaign actions">
                    <MoreVertical size={18} />
                  </button>
                </td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan="11" className="sales-engine-empty-cell">
                No campaigns found.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export default SalesEngineCampaignsTable;
