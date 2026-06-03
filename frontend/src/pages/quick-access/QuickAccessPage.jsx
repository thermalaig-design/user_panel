import {
  ArrowRight,
  Award,
  CalendarDays,
  ClipboardList,
  HandCoins,
  Hospital,
  UsersRound
} from "lucide-react";
import PageShell from "../../components/layout/PageShell";
import "./QuickAccessPage.css";

const quickActionCards = [
  {
    id: "noticeboard",
    title: "Noticeboard",
    description: "View notices and important updates",
    accentClass: "violet",
    icon: ClipboardList
  },
  {
    id: "events",
    title: "Events",
    description: "Manage event updates and details",
    accentClass: "blue",
    icon: CalendarDays
  },
  {
    id: "facilities",
    title: "Facilities",
    description: "Manage facilities updates and details",
    accentClass: "teal",
    icon: Hospital
  },
  {
    id: "achievements",
    title: "Achievements",
    description: "Open achievements module",
    accentClass: "indigo",
    icon: Award
  },
  {
    id: "donations",
    title: "Donations",
    description: "Manage donation forms and entries",
    accentClass: "green",
    icon: HandCoins
  },
  {
    id: "executive-bodies",
    title: "Executive Bodies",
    description: "View trust executive members by role",
    accentClass: "ocean",
    icon: UsersRound
  }
];

function QuickAccessPage() {
  return (
    <PageShell
      title="Quick Actions"
      headerContent={
        <div className="quick-actions-page-header">
          <h1>Quick Actions</h1>
        </div>
      }
    >
      <section className="quick-actions-shell">
        <div className="quick-actions-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>

        <div className="quick-actions-grid">
          {quickActionCards.map((card) => {
            const Icon = card.icon;

            return (
              <button
                key={card.id}
                type="button"
                className={`quick-action-card ${card.accentClass}`}
              >
                <span className="quick-action-icon-wrap">
                  <Icon className="quick-action-icon" />
                </span>
                <span className="quick-action-copy">
                  <span className="quick-action-title">{card.title}</span>
                  <span className="quick-action-desc">{card.description}</span>
                </span>
                <span className="quick-action-arrow">
                  <ArrowRight className="quick-action-arrow-icon" />
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </PageShell>
  );
}

export default QuickAccessPage;
