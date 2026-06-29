import PageShell from "../../components/layout/PageShell";
import { useNavigate } from "react-router-dom";
import { ArrowRight, UserRound } from "lucide-react";
import "./MembersPage.css";

function MembersPage() {
  const navigate = useNavigate();

  return (
    <PageShell title="Membership">
      <section className="members-page">
        <div className="members-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>

        <section className="members-module-grid">
          <article
            className="members-module-card violet"
            onClick={() => navigate("/member-profile")}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                navigate("/member-profile");
              }
            }}
          >
            <div className="members-module-icon">
              <UserRound size={34} />
            </div>

            <div className="members-module-copy">
              <h3>Profile</h3>
              <p>Open profile module</p>
            </div>

            <div className="members-module-arrow">
              <ArrowRight size={30} />
            </div>
          </article>
        </section>
      </section>
    </PageShell>
  );
}

export default MembersPage;
