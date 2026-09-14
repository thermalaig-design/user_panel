import { ArrowRight, Bell, Image, Megaphone, PhoneCall, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchFolders } from "../../services/galleryService";
import { fetchHomeActionsByTrust } from "../../services/homeActionsService";
import { fetchMenuActionsByTrust } from "../../services/menuActionsService";
import { fetchMarqueeUpdates } from "../../services/marqueeService";
import { fetchSponsors } from "../../services/sponsorService";
import { readModuleCache, writeModuleCache } from "../../utils/moduleCache";
import PermissionDeniedModal from "../common/PermissionDeniedModal";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";

const preloadSponsorPage = () => import("../../pages/home/SponsorPage");
const preloadSponsorCreatePage = () => import("../../pages/home/SponsorCreatePage");

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    return JSON.parse(raw)?.id || "";
  } catch {
    return "";
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function HomeModuleCards() {
  const navigate = useNavigate();
  const trustId = getSelectedTrustId();
  const userId = getUserId();
  const [cardStates, setCardStates] = useState(null);
  const { permissions, loading: permissionsLoading } = usePermissions();
  const [deniedCard, setDeniedCard] = useState(null);

  const prefetchModule = async (moduleId) => {
    if (!trustId || permissionsLoading || !canViewModule(permissions, moduleId)) return;
    try {
      if (moduleId === "sponsor") {
        const key = `sponsors:${trustId}:${userId}`;
        preloadSponsorPage();
        preloadSponsorCreatePage();
        if (!readModuleCache(key)) {
          const payload = await fetchSponsors(trustId, userId);
          writeModuleCache(key, payload);
        }
        return;
      }
      if (moduleId === "gallery") {
        const key = `gallery:folders:${trustId}:${userId}`;
        if (!readModuleCache(key)) {
          const payload = await fetchFolders(trustId, userId);
          writeModuleCache(key, payload);
        }
        return;
      }
      if (moduleId === "marquee") {
        const key = `marquee:${trustId}:${userId}`;
        if (!readModuleCache(key)) {
          const payload = await fetchMarqueeUpdates(trustId, userId);
          writeModuleCache(key, payload);
        }
      }
    } catch {
      return;
    }
  };

  const cards = [
    {
      id: "sponsor",
      title: "Sponsor",
      description: "Manage sponsors & partnerships",
      accentClass: "orange",
      onClick: () => navigate("/home/sponsor")
    },
    {
      id: "gallery",
      title: "Gallery",
      description: "Upload & manage photo albums",
      accentClass: "green",
      onClick: () => navigate("/home/gallery")
    },
    {
      id: "marquee",
      title: "Marquee",
      description: "Manage scrolling announcements",
      accentClass: "blue",
      onClick: () => navigate("/home/marquee")
    },
    {
      id: "notifications",
      actionGroup: "menu",
      title: "Notifications",
      description: "Manage alerts and notifications",
      accentClass: "orange",
      onClick: () => navigate("/notification")
    },
    {
      id: "contact-us",
      actionGroup: "menu",
      title: "Contact Us",
      description: "Manage contact details",
      accentClass: "blue",
      onClick: () => navigate("/contact-us")
    }
  ];

  const getIcon = (id) => {
    if (id === "sponsor") return <Star className="module-icon-svg" />;
    if (id === "gallery") return <Image className="module-icon-svg" />;
    if (id === "notifications") return <Bell className="module-icon-svg" />;
    if (id === "contact-us") return <PhoneCall className="module-icon-svg" />;
    return <Megaphone className="module-icon-svg" />;
  };

  useEffect(() => {
    let cancelled = false;

    if (!trustId) {
      setCardStates({});
      return undefined;
    }

    Promise.all([
      fetchHomeActionsByTrust(trustId).catch(() => ({})),
      fetchMenuActionsByTrust(trustId).catch(() => ({}))
    ])
      .then(([homeActions, menuActions]) => {
        if (!cancelled) {
          setCardStates({
            home: homeActions && typeof homeActions === "object" ? homeActions : {},
            menu: menuActions && typeof menuActions === "object" ? menuActions : {}
          });
        }
      })
      .catch(() => {
        if (!cancelled) setCardStates({ home: {}, menu: {} });
      });

    return () => {
      cancelled = true;
    };
  }, [trustId]);

  const visibleCards = cardStates
    ? cards
        .filter((card) => {
          const actions = card.actionGroup === "menu" ? cardStates.menu : cardStates.home;
          return actions?.[card.id]?.enabled !== false;
        })
        .map((card) => ({
          ...card,
          title: (card.actionGroup === "menu" ? cardStates.menu : cardStates.home)?.[card.id]?.display_name || card.title,
          description: (card.actionGroup === "menu" ? cardStates.menu : cardStates.home)?.[card.id]?.tagline || card.description
        }))
    : [];

  useEffect(() => {
    if (!trustId || !userId || permissionsLoading || !canViewModule(permissions, "sponsor")) return;

    const key = `sponsors:${trustId}:${userId}`;
    if (readModuleCache(key)) {
      preloadSponsorPage();
      preloadSponsorCreatePage();
      return;
    }

    let ignore = false;

    const warmSponsorModule = async () => {
      try {
        preloadSponsorPage();
        preloadSponsorCreatePage();
        const payload = await fetchSponsors(trustId, userId);
        if (!ignore) {
          writeModuleCache(key, payload);
        }
      } catch {
        return;
      }
    };

    warmSponsorModule();

    return () => {
      ignore = true;
    };
  }, [trustId, userId, permissionsLoading, permissions]);

  if (cardStates === null) {
    return <p className="module-status">Loading modules...</p>;
  }

  return (
    <div className="module-grid">
      {visibleCards.map((card) => (
        <button
          key={card.id}
          type="button"
          className={`module-card ${card.accentClass}`}
          onClick={() => {
            if (permissionsLoading) return;
            if (!canViewModule(permissions, card.id)) {
              setDeniedCard(card);
              return;
            }
            (card.onClick || (() => {}))();
          }}
          onMouseEnter={() => prefetchModule(card.id)}
          onFocus={() => prefetchModule(card.id)}
        >
          <span className="module-icon-wrap">{getIcon(card.id)}</span>
          <span className="module-copy">
            <span className="module-title">{card.title}</span>
            <span className="module-desc">{card.description}</span>
          </span>
          <span className="module-arrow">
            <ArrowRight className="module-arrow-svg" />
          </span>
        </button>
      ))}
      <PermissionDeniedModal
        open={Boolean(deniedCard)}
        featureLabel={deniedCard?.title}
        onClose={() => setDeniedCard(null)}
      />
    </div>
  );
}

export default HomeModuleCards;
