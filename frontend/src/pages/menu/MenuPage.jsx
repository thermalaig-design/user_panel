import PageShell from "../../components/layout/PageShell";
import { ArrowRight, Bell, PhoneCall } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchMenuActionsByTrust } from "../../services/menuActionsService";
import PermissionDeniedModal from "../../components/common/PermissionDeniedModal";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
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

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    const trust = raw ? JSON.parse(raw) : null;
    return String(trust?.id || "").trim();
  } catch {
    return "";
  }
}

function MenuPage() {
  const navigate = useNavigate();
  const [cardStates, setCardStates] = useState(null);
  const { permissions, loading: permissionsLoading } = usePermissions();
  const [deniedCard, setDeniedCard] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const trustId = getSelectedTrustId();

    if (!trustId) {
      setCardStates({});
      return undefined;
    }

    fetchMenuActionsByTrust(trustId)
      .then((data) => {
        if (!cancelled) setCardStates(data && typeof data === "object" ? data : {});
      })
      .catch(() => {
        if (!cancelled) setCardStates({});
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const visibleCards = cardStates
    ? menuCards
        .filter((card) => cardStates[card.id]?.enabled !== false)
        .map((card) => ({
          ...card,
          title: cardStates[card.id]?.display_name || card.title,
          description: cardStates[card.id]?.tagline || card.description
        }))
    : [];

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

        {cardStates === null ? (
          <p className="menu-module-status">Loading modules...</p>
        ) : (
          <div className="menu-module-grid">
            {visibleCards.map((card) => {
              const Icon = card.icon;

              return (
                <button
                  key={card.id}
                  type="button"
                  className={`menu-module-card ${card.accentClass}`}
                  onClick={() => {
                    if (permissionsLoading) return;
                    if (!canViewModule(permissions, card.id)) {
                      setDeniedCard(card);
                      return;
                    }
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
        )}
      </section>
      <PermissionDeniedModal
        open={Boolean(deniedCard)}
        featureLabel={deniedCard?.title}
        onClose={() => setDeniedCard(null)}
      />
    </PageShell>
  );
}

export default MenuPage;
