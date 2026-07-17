import {
  ArrowRight,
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
import { useNavigate } from "react-router-dom";
import "./QuickAccessModuleCards.css";

const quickActionCards = [
  {
    id: "noticeboard",
    title: "Noticeboard",
    description: "View notices and important updates",
    accentClass: "violet",
    icon: ClipboardList,
    path: "/quick-access/noticeboard"
  },
  {
    id: "events",
    title: "Events",
    description: "Manage event updates and details",
    accentClass: "blue",
    icon: CalendarDays,
    path: "/quick-access/events"
  },
  {
    id: "facilities",
    title: "Facilities",
    description: "Manage facilities updates and details",
    accentClass: "teal",
    icon: Hospital,
    path: "/facilities"
  },
  {
    id: "achievements",
    title: "Achievements",
    description: "Open achievements module",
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
    title: "Directory Display",
    description: "Manage directory display names",
    accentClass: "ocean",
    icon: ClipboardList,
    path: "/directory-display"
  }
];

function QuickAccessModuleCards() {
  const navigate = useNavigate();

  const getSelectedTrustState = () => {
    try {
      const raw = localStorage.getItem("selectedTrust");
      const trust = raw ? JSON.parse(raw) : null;
      return trust?.id ? { trustId: trust.id, trust } : {};
    } catch {
      return {};
    }
  };

  const prefetchModule = async (cardId) => {
    const trustState = getSelectedTrustState();
    const trustId = String(trustState.trustId || "").trim();
    const userId = String(localStorage.getItem("userId") || "").trim();
    if (!trustId) return;

    try {
      if (cardId === "noticeboard") {
        await Promise.all([
          import("../../pages/quick-access/NoticeboardPage"),
          fetchNoticeboard({ trustId, userId, search: "", sortBy: "name_asc" })
        ]);
        return;
      }
      if (cardId === "events") {
        await Promise.all([import("../../pages/quick-access/EventsPage"), fetchEventsByTrust(trustId, userId)]);
        return;
      }
      if (cardId === "facilities") {
        await Promise.all([
          import("../../pages/quick-access/FacilitiesPage"),
          fetchFacilitiesByTrust({ trustId, userId, search: "", sortBy: "newest", status: "all", type: "all" })
        ]);
        return;
      }
      if (cardId === "achievements") {
        await Promise.all([
          import("../../pages/quick-access/AchievementsPage"),
          fetchAchievementsByTrust({ trustId, userId, search: "", sortBy: "date_latest", status: "all", type: "all" })
        ]);
        return;
      }
      if (cardId === "donations") {
        await Promise.all([
          import("../../pages/quick-access/DonationsPage"),
          fetchDonationsByTrust({ trustId, userId, search: "", sortBy: "date_latest", status: "all" })
        ]);
        return;
      }
      if (cardId === "executive-bodies") {
        await Promise.all([import("../../pages/members/ExecutiveBodyPage"), fetchExecutiveBodyByTrust(trustId)]);
        return;
      }
      if (cardId === "directory-display") {
        await Promise.all([
          import("../../pages/quick-access/DirectoryDisplayPage"),
          fetchDirectoryDisplayRoles(trustId)
        ]);
      }
    } catch {
      return;
    }
  };

  return (
    <div className="quick-actions-grid">
      {quickActionCards.map((card) => {
        const Icon = card.icon;

        return (
          <button
            key={card.id}
            type="button"
            className={`quick-action-card ${card.accentClass}`}
            onClick={() => {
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
              <ArrowRight className="quick-action-arrow-icon" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default QuickAccessModuleCards;
