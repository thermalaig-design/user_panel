import { useEffect, useState } from "react";
import {
  ChevronRight,
  Award,
  CalendarDays,
  ClipboardList,
  HandCoins,
  Hospital,
  UsersRound
} from "lucide-react";
import { fetchAchievementsByTrust } from "../../services/achievementsService";
import { fetchDirectoryDisplayRoles } from "../../services/directoryDisplayService";
import { fetchDonationsByTrust } from "../../services/donationsService";
import { fetchEventsByTrust } from "../../services/eventsService";
import { fetchExecutiveBodyByTrust } from "../../services/executiveBodyService";
import { fetchFacilitiesByTrust } from "../../services/facilitiesService";
import { fetchNoticeboard } from "../../services/noticeboardService";
import { fetchQuickActionsByTrust, getCachedQuickActions } from "../../services/quickActionsService";
import { useNavigate } from "react-router-dom";
import PermissionDeniedModal from "../common/PermissionDeniedModal";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
import "./QuickAccessModuleCards.css";

const quickActionCards = [
  {
    id: "noticeboard",
    title: "Noticeboard",
    description: "Post notices and important updates",
    accentClass: "violet",
    icon: ClipboardList,
    path: "/quick-access/noticeboard"
  },
  {
    id: "events",
    title: "Events",
    description: "Add events, dates and details",
    accentClass: "blue",
    icon: CalendarDays,
    path: "/quick-access/events"
  },
  {
    id: "facilities",
    title: "Facilities",
    description: "Update facilities and their details",
    accentClass: "teal",
    icon: Hospital,
    path: "/facilities"
  },
  {
    id: "achievements",
    title: "Achievements",
    description: "Celebrate member and club wins",
    accentClass: "indigo",
    icon: Award,
    path: "/achievements"
  },
  {
    id: "donations",
    title: "Donations",
    description: "Manage donation forms and entries",
    accentClass: "green",
    icon: HandCoins,
    path: "/donations"
  },
  {
    id: "executive-bodies",
    title: "Executive Bodies",
    description: "View trust executive members by role",
    accentClass: "ocean",
    icon: UsersRound,
    path: "/executive-body"
  },
  {
    id: "directory-display",
    title: "Directory",
    description: "Manage directory display names",
    accentClass: "blue",
    icon: ClipboardList,
    path: "/directory-display"
  }
];

const PREFETCH_BY_ID = {
  noticeboard: ({ trustId, userId }) =>
    Promise.all([
      import("../../pages/quick-access/NoticeboardPage"),
      fetchNoticeboard({ trustId, userId, search: "", sortBy: "name_asc" })
    ]),
  events: ({ trustId, userId }) =>
    Promise.all([import("../../pages/quick-access/EventsPage"), fetchEventsByTrust(trustId, userId)]),
  facilities: ({ trustId, userId }) =>
    Promise.all([
      import("../../pages/quick-access/FacilitiesPage"),
      fetchFacilitiesByTrust({ trustId, userId, search: "", sortBy: "newest", status: "all", type: "all" })
    ]),
  achievements: ({ trustId, userId }) =>
    Promise.all([
      import("../../pages/quick-access/AchievementsPage"),
      fetchAchievementsByTrust({ trustId, userId, search: "", sortBy: "date_latest", status: "all", type: "all" })
    ]),
  donations: ({ trustId, userId }) =>
    Promise.all([
      import("../../pages/quick-access/DonationsPage"),
      fetchDonationsByTrust({ trustId, userId, search: "", sortBy: "date_latest", status: "all" })
    ]),
  "executive-bodies": ({ trustId }) =>
    Promise.all([import("../../pages/quick-access/ExecutiveBodyPage"), fetchExecutiveBodyByTrust(trustId)]),
  "directory-display": ({ trustId }) =>
    Promise.all([import("../../pages/quick-access/DirectoryDisplayPage"), fetchDirectoryDisplayRoles(trustId)])
};

function getSelectedTrustState() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    const trust = raw ? JSON.parse(raw) : null;
    return trust?.id ? { trustId: trust.id, trust } : {};
  } catch {
    return {};
  }
}

function QuickAccessModuleCards() {
  const navigate = useNavigate();
  const [cardStates, setCardStates] = useState(() => getCachedQuickActions(getSelectedTrustState().trustId));
  const { permissions, loading: permissionsLoading } = usePermissions();
  const [deniedCard, setDeniedCard] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const trustState = getSelectedTrustState();
    const trustId = String(trustState.trustId || "").trim();

    if (!trustId) {
      setCardStates({});
      return undefined;
    }

    fetchQuickActionsByTrust(trustId)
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

  const prefetchModule = async (cardId) => {
    if (permissionsLoading || !canViewModule(permissions, cardId)) return;

    const trustState = getSelectedTrustState();
    const trustId = String(trustState.trustId || "").trim();
    const userId = String(localStorage.getItem("userId") || "").trim();
    if (!trustId) return;

    const prefetchFn = PREFETCH_BY_ID[cardId];
    if (!prefetchFn) return;

    try {
      await prefetchFn({ trustId, userId });
    } catch {
      return;
    }
  };

  if (cardStates === null) {
    return <p className="quick-actions-status">Loading modules...</p>;
  }

  const visibleCards = quickActionCards
    .filter((card) => cardStates[card.id]?.enabled !== false)
    .map((card) => ({
      ...card,
      title: cardStates[card.id]?.display_name || card.title,
      description: cardStates[card.id]?.tagline || card.description
    }));

  return (
    <div className="quick-actions-grid">
      {visibleCards.map((card) => {
        const Icon = card.icon;

        return (
          <button
            key={card.id}
            type="button"
            className={`quick-action-card ${card.accentClass}`}
            onClick={() => {
              if (permissionsLoading) return;
              if (!canViewModule(permissions, card.id)) {
                setDeniedCard(card);
                return;
              }
              if (card.path) {
                navigate(card.path, { state: getSelectedTrustState() });
              }
            }}
            onMouseEnter={() => prefetchModule(card.id)}
            onFocus={() => prefetchModule(card.id)}
          >
            <span className="quick-action-icon-wrap">
              <Icon className="quick-action-icon" />
            </span>
            <span className="quick-action-copy">
              <span className="quick-action-title">{card.title}</span>
              <span className="quick-action-desc">{card.description}</span>
            </span>
            <span className="quick-action-arrow">
              <ChevronRight className="quick-action-arrow-icon" />
            </span>
          </button>
        );
      })}
      <PermissionDeniedModal
        open={Boolean(deniedCard)}
        featureLabel={deniedCard?.title}
        onClose={() => setDeniedCard(null)}
      />
    </div>
  );
}

export default QuickAccessModuleCards;
