import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import "./MemberDetailsPage.css";

function MemberDetailsPage() {
  const navigate = useNavigate();

  return (
    <PageShell title="Membership">
      <section className="member-details-page">
        <div className="member-details-top">
          <button type="button" className="member-details-back" onClick={() => navigate("/members")}>
            <ArrowLeft size={18} />
            <span>Back</span>
          </button>
          <div>
            <h2>Member Details</h2>
            <p>Module is ready. Data will be added later.</p>
          </div>
        </div>

        <div className="member-details-empty">
          <div className="member-details-empty-card">
            <h3>No data found</h3>
            <p>No member details are available right now.</p>
          </div>
        </div>
      </section>
    </PageShell>
  );
}

export default MemberDetailsPage;
