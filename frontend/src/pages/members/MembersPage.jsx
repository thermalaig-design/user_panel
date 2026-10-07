import PageShell from "../../components/layout/PageShell";
import { useNavigate } from "react-router-dom";
import { ArrowRight, BadgeInfo, BarChart3, UserRound } from "lucide-react";
import { MODULE_FLAGS } from "../../config/moduleFlags";
import "./MembersPage.css";

function MembersPage() {
  const navigate = useNavigate();
  const isProfileEnabled = MODULE_FLAGS.memberProfile;

  return (
    <PageShell title="Membership">
      <section className="members-page">
        <div className="members-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>

        <section className="members-module-grid">
          {isProfileEnabled ? (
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
          ) : null}

          <article
            className="members-module-card teal"
            onClick={() => navigate("/member-details")}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                navigate("/member-details");
              }
            }}
          >
            <div className="members-module-icon">
              <BadgeInfo size={34} />
            </div>

            <div className="members-module-copy">
              <h3>Member Details</h3>
              <p>Open detailed member records</p>
            </div>

            <div className="members-module-arrow">
              <ArrowRight size={30} />
            </div>
          </article>

          <article
            className="members-module-card violet"
            onClick={() => navigate("/member-analytics")}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                navigate("/member-analytics");
              }
            }}
          >
            <div className="members-module-icon">
              <BarChart3 size={34} />
            </div>

            <div className="members-module-copy">
              <h3>Member Analytics</h3>
              <p>View member insights and trends</p>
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
