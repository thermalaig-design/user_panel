import { Plus } from "lucide-react";

function SalesEngineHeader({ onCreateCampaign }) {
  return (
    <div className="sales-engine-page-header">
      <div className="sales-engine-title">
        <h1>Sales Engine</h1>
        <p>Manage and track your sales campaigns</p>
      </div>
      <button type="button" className="sales-engine-create-btn" onClick={onCreateCampaign}>
        <Plus size={20} />
        <span>Create Campaign</span>
      </button>
    </div>
  );
}

export default SalesEngineHeader;
