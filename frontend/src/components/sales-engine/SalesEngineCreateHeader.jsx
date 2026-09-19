import { X } from "lucide-react";

function SalesEngineCreateHeader({ onCancel }) {
  return (
    <div className="sales-engine-page-header sales-engine-create-header">
      <div className="sales-engine-title">
        <h1>Create Campaign</h1>
        <p>Set up a new sales campaign in a few simple steps</p>
      </div>
      <button type="button" className="sales-engine-cancel-btn" onClick={onCancel}>
        <X size={18} />
        <span>Cancel</span>
      </button>
    </div>
  );
}

export default SalesEngineCreateHeader;
