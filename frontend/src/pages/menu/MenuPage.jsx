import PageShell from "../../components/layout/PageShell";
import { ArrowRight, Bell, PhoneCall } from "lucide-react";
import { useNavigate } from "react-router-dom";
import "./MenuPage.css";

const menuCards = [
  {
    id: "notifications",
    title: "Notifications",
    description: "Manage alerts and notifications",
    accentClass: "orange",
    icon: Bell,
    path: "/notification"
  },
  {
    id: "contact-us",
    title: "Contact Us",
    description: "Manage contact details",
    accentClass: "blue",
    icon: PhoneCall,
    path: "/contact-us"
  }
];

function MenuPage() {
  const navigate = useNavigate();

  return (
    <PageShell
      title="Menu"
      headerContent={
        <div className="menu-page-header">
          <h1>Menu</h1>
        </div>
      }
    >
      <section className="menu-shell">
        <div className="menu-head">
          <h2>Modules</h2>
          <p>Select a module to manage</p>
        </div>

        <div className="menu-module-grid">
          {menuCards.map((card) => {
            const Icon = card.icon;

            return (
              <button
                key={card.id}
                type="button"
                className={`menu-module-card ${card.accentClass}`}
                onClick={() => {
                  if (card.path) navigate(card.path);
                }}
              >
                <span className="menu-module-icon-wrap">
                  <Icon className="menu-module-icon" />
                </span>
                <span className="menu-module-copy">
                  <span className="menu-module-title">{card.title}</span>
                  <span className="menu-module-desc">{card.description}</span>
                </span>
                <span className="menu-module-arrow">
                  <ArrowRight className="menu-module-arrow-icon" />
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </PageShell>
  );
}

export default MenuPage;
