import PageShell from "../../components/layout/PageShell";
import { useNavigate } from "react-router-dom";
import "./MembersPage.css";

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function MembersPage() {
  const navigate = useNavigate();
  const selectedTrust = getSelectedTrust();

  return (
    <PageShell title="Membership">
      <section className="page-card members-card">
        <div>
          <h2>Membership Modules</h2>
          <p>Open executive body records built from registered members and assigned roles.</p>
        </div>
        <button
          type="button"
          className="members-open-btn"
          onClick={() => navigate("/executive-body", { state: { trust: selectedTrust, trustId: selectedTrust?.id || "" } })}
        >
          Open Executive Body
        </button>
      </section>
    </PageShell>
  );
}

export default MembersPage;
