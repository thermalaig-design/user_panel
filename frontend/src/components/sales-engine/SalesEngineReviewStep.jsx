import { ArrowLeft } from "lucide-react";

function SalesEngineReviewStep({ onBack, selectedMemberCount, selectedProductCount }) {
  return (
    <section className="sales-engine-create-panel">
      <div className="sales-engine-create-panel-head">
        <h2>Step 3: Review & Finalize</h2>
        <p>Review the selected products and members before creating the campaign.</p>
      </div>

      <div className="sales-engine-review-grid">
        <div className="sales-engine-review-tile">
          <span>Selected Products</span>
          <strong>{selectedProductCount}</strong>
        </div>
        <div className="sales-engine-review-tile">
          <span>Selected Members</span>
          <strong>{selectedMemberCount}</strong>
        </div>
      </div>

      <div className="sales-engine-create-footer">
        <button type="button" className="sales-engine-back-btn" onClick={onBack}>
          <ArrowLeft size={18} />
          <span>Back: Select Members</span>
        </button>
      </div>
    </section>
  );
}

export default SalesEngineReviewStep;
