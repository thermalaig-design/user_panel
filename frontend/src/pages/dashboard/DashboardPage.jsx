import { ArrowLeftRight, CalendarClock, ChevronRight, Download, FileText, FolderHeart, History, House, LayoutGrid, Lock, Megaphone, Package, Palette, Rocket, Share2, ShieldCheck, SquarePen, Users, UserSquare2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import PageLoader from "../../components/common/PageLoader";
import PremiumFeatureModal from "../../components/common/PremiumFeatureModal";
import PageShell from "../../components/layout/PageShell";
import { isModuleEnabled, useModuleFlags } from "../../context/ModuleFlagsContext";
import { canViewModule, usePermissions } from "../../context/PermissionsContext";
import {
  downloadAppDownloadsCsv,
  fetchAppDownloadsSummary,
  fetchDashboard,
  fetchProductsOverview,
  getAppDownloadsCacheKey
} from "../../services/dashboardService";
import { fetchTrustOptions } from "../../services/authService";
import { fetchTrustPanelDetails } from "../../services/trustService";
import { syncLoaderColor } from "../../utils/loaderTheme";
import { hasVisibleQuickActionsModules } from "../../services/quickActionsService";
import { peekCachedQuery, peekStaleCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import DownloadAabButton from "./DownloadAabButton";
import PlayStoreUpdateButton from "./PlayStoreUpdateButton";
import AppStoreUpdateButton from "./AppStoreUpdateButton";
import "./DashboardPage.css";

// Temporarily hides Products Overview, Recent Notices, Upcoming Events and Community Highlights.
const SHOW_DETAIL_SECTIONS = false;

// Same modules PageShell uses to decide whether the Home tab shows in the sidebar.
const HOME_MODULE_IDS = ["sponsor", "gallery", "notifications"];

const UPDATE_ACTIONS = [
  { key: "products", title: "Products", subtitle: "Add or manage products", icon: Package, tone: "teal", to: "/products/app-display", moduleId: "products" },
  { key: "look", title: "App Look", subtitle: "Logo, name, theme", icon: Palette, tone: "purple", to: "/setting" },
  { key: "home", title: "Home Screen", subtitle: "Notifications, gallery, sponsors", icon: House, tone: "red", to: "/home" },
  { key: "post", title: "Post Update", subtitle: "Notice, event, achievement", icon: SquarePen, tone: "green", to: "/quick-access" },
  { key: "features", title: "Features", subtitle: "Show or hide sections", icon: LayoutGrid, tone: "amber", to: "/setting/features-control" },
  { key: "sales", title: "Sales Engine", subtitle: "Campaigns and outreach", icon: Rocket, tone: "pink", to: "/sales-engine", moduleId: "sales-engine" },
  { key: "marketing", title: "Ad Accounts", subtitle: "Connect Meta and Google ads", icon: Megaphone, tone: "blue", to: "/marketing-accounts" }
];

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function formatDate(value) {
  if (!value) return "Date not set";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function formatCount(value) {
  return new Intl.NumberFormat("en-IN").format(Number(value || 0));
}

const COUNT_UP_STEPS = 200;
const COUNT_UP_STEP_DELAY_MS = 6;

function useCountUpValue(value, active) {
  const numericValue = Number(value);
  const isNumeric = Number.isFinite(numericValue);
  const [displayValue, setDisplayValue] = useState(() => (isNumeric && active ? 0 : value));

  useEffect(() => {
    if (!isNumeric) {
      setDisplayValue(value);
      return undefined;
    }

    if (numericValue <= 0) {
      setDisplayValue(0);
      return undefined;
    }

    if (!active) {
      setDisplayValue(numericValue);
      return undefined;
    }

    let timeoutId = 0;
    let currentCount = 0;
    const increment = numericValue / COUNT_UP_STEPS;

    const updateCounter = () => {
      currentCount += increment;

      if (currentCount < numericValue) {
        setDisplayValue(Math.ceil(currentCount));
        timeoutId = window.setTimeout(updateCounter, COUNT_UP_STEP_DELAY_MS);
      } else {
        setDisplayValue(numericValue);
      }
    };

    setDisplayValue(0);
    timeoutId = window.setTimeout(updateCounter, COUNT_UP_STEP_DELAY_MS);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [active, isNumeric, numericValue, value]);

  return displayValue;
}

function CountUpValue({ value, animate }) {
  const numericValue = Number(value);
  const isNumeric = Number.isFinite(numericValue);
  const displayValue = useCountUpValue(value, animate && isNumeric);

  if (!isNumeric) return value;
  return formatCount(displayValue);
}

function displayValue(value, loading) {
  return loading ? "—" : value;
}

function InsightCard({ icon: Icon, tone, label, value, helper, onClick }) {
  return (
    <article
      className={`dashboard-insight-card ${tone}${onClick ? " clickable" : ""}`}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onClick(event);
              }
            }
          : undefined
      }
    >
      <div className="dashboard-insight-head">
        <div>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
        <div className="dashboard-insight-icon">
          <Icon size={20} />
        </div>
      </div>
      <p>{helper}</p>
    </article>
  );
}

function KpiCard({ icon: Icon, tone, label, value, animate, pill, pillIcon: PillIcon, onClick, onPillClick, locked }) {
  const clickable = Boolean(onClick);
  return (
    <article
      className={`dashboard-kpi-card ${tone}${clickable ? " clickable" : ""}`}
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        clickable
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div className="dashboard-kpi-icon">
        <Icon size={22} />
      </div>
      <div className="dashboard-kpi-body">
        <p>{label}</p>
        <h3>
          <CountUpValue value={value} animate={animate} />
          {locked ? <Lock size={14} className="dashboard-kpi-lock" aria-label="Premium" /> : null}
        </h3>
        {pill ? (
          onPillClick ? (
            <button
              type="button"
              className="dashboard-kpi-pill"
              onClick={(event) => {
                event.stopPropagation();
                onPillClick();
              }}
            >
              {PillIcon ? <PillIcon size={12} /> : null}
              {pill}
            </button>
          ) : (
            <span className="dashboard-kpi-pill">
              {PillIcon ? <PillIcon size={12} /> : null}
              {pill}
            </span>
          )
        ) : null}
      </div>
    </article>
  );
}

function SectionHeading({ children, onClick }) {
  if (!onClick) return <h3>{children}</h3>;
  return (
    <h3
      className="dashboard-section-heading-link"
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onClick(event);
        }
      }}
    >
      {children}
    </h3>
  );
}

function ProductsOverviewCard({ data, loading, onHeadingClick }) {
  const mostSold = data?.most_sold_product;

  return (
    <article className="dashboard-panel dashboard-products-overview">
      <div className="dashboard-section-head">
        <div>
          <SectionHeading onClick={onHeadingClick}>Products Overview</SectionHeading>
          <p>This month&apos;s product activity</p>
        </div>
      </div>
      <div className="dashboard-products-grid">
        <div className="dashboard-products-metric">
          <span>Total Products</span>
          <strong>{displayValue(data?.total_products || 0, loading)}</strong>
          <small>Products created for this trust</small>
        </div>
        <div className="dashboard-products-metric">
          <span>Orders This Month</span>
          <strong>{displayValue(data?.orders_this_month || 0, loading)}</strong>
          <small>Orders recorded in the current month</small>
        </div>
        <div className="dashboard-products-metric dashboard-products-top">
          <span>Most Sold Product</span>
          <strong>{loading ? displayValue("", true) : mostSold?.name || "No sales yet"}</strong>
          <small>
            {mostSold
              ? `${mostSold.quantity || 0} sold${mostSold.code ? ` • ${mostSold.code}` : ""}`
              : "No product sales found for this month"}
          </small>
        </div>
      </div>
    </article>
  );
}

function DashboardPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { flags, loading: moduleFlagsLoading } = useModuleFlags();
  const trust = useMemo(() => getSelectedTrust(), []);
  const userId = useMemo(() => getUserId(), []);
  const routeTrust = location.state?.trust || null;
  const routeDashboard = location.state?.dashboard || null;
  const routeAppDownloads = location.state?.appDownloads || null;
  const activeTrust = routeTrust || trust;
  const trustId = trust?.id || "";
  const activeTrustId = activeTrust?.id || trustId || "";
  const cacheKey = useMemo(() => (activeTrustId ? `dashboard:${activeTrustId}:${userId}` : ""), [activeTrustId, userId]);
  const appDownloadsCacheKey = useMemo(() => getAppDownloadsCacheKey(activeTrustId), [activeTrustId]);
  const cachedDashboard = useMemo(() => (cacheKey ? peekCachedQuery(cacheKey) : null), [cacheKey]);
  const staleDashboard = useMemo(() => (cacheKey ? peekStaleCachedQuery(cacheKey) : null), [cacheKey]);
  const cachedAppDownloads = useMemo(
    () => (appDownloadsCacheKey ? peekCachedQuery(appDownloadsCacheKey) : null),
    [appDownloadsCacheKey]
  );
  const staleAppDownloads = useMemo(
    () => (appDownloadsCacheKey ? peekStaleCachedQuery(appDownloadsCacheKey) : null),
    [appDownloadsCacheKey]
  );

  const [dashboard, setDashboard] = useState(() => (routeDashboard || cachedDashboard?.data || staleDashboard?.data || null));
  const [appDownloads, setAppDownloads] = useState(() => ({
    downloaded_count: Number(
      routeAppDownloads?.downloaded_count ||
      cachedAppDownloads?.data?.downloaded_count ||
      staleAppDownloads?.data?.downloaded_count ||
      0
    ),
    not_downloaded_count: Number(
      routeAppDownloads?.not_downloaded_count ||
      cachedAppDownloads?.data?.not_downloaded_count ||
      staleAppDownloads?.data?.not_downloaded_count ||
      0
    )
  }));
  const [loading, setLoading] = useState(false);
  const hasInitialDashboard = Boolean(routeDashboard || cachedDashboard || staleDashboard);
  const hasInitialDownloads = Boolean(routeAppDownloads || cachedAppDownloads || staleAppDownloads);
  const [refreshing, setRefreshing] = useState(() => !hasInitialDashboard);
  const [downloadsLoading, setDownloadsLoading] = useState(() => !hasInitialDownloads);
  const [productsOverview, setProductsOverview] = useState(null);
  const [productsOverviewLoading, setProductsOverviewLoading] = useState(false);
  const [shareUrl, setShareUrl] = useState(() => activeTrust?.web_app_url || activeTrust?.webAppUrl || "");
  const [shareLoading, setShareLoading] = useState(() => !shareUrl);
  const [subscriptionType, setSubscriptionType] = useState(() => activeTrust?.subscription_type || activeTrust?.subscriptionType || null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(() => !subscriptionType);
  const [animateCounts, setAnimateCounts] = useState(false);
  const [cardsAnimateIn, setCardsAnimateIn] = useState(false);
  const [switchingTrust, setSwitchingTrust] = useState(false);
  const [error, setError] = useState("");
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const countAnimationPlayedRef = useRef(false);
  const productsOverviewEnabled = isModuleEnabled(flags, "products");
  const showProductsOverview = !moduleFlagsLoading && productsOverviewEnabled;
  const { permissions, loading: permissionsLoading } = usePermissions();
  const homeVisible = HOME_MODULE_IDS.some((moduleId) => (
    (moduleFlagsLoading || isModuleEnabled(flags, moduleId)) &&
    (permissionsLoading || canViewModule(permissions, moduleId))
  ));
  const showOrderHistory =!moduleFlagsLoading && isModuleEnabled(flags, "order-history");
  const executiveBodyEnabled = isModuleEnabled(flags, "executive-bodies");
  const showExecutiveBodyInsights = !moduleFlagsLoading && executiveBodyEnabled;
  const isPremiumSubscription = String(subscriptionType || "").trim().toLowerCase() === "premium";

  useEffect(() => {
    if (activeTrustId) syncLoaderColor(activeTrustId);
  }, [activeTrustId]);

  // "Post Update" only makes sense when at least one of its modules is enabled for the trust.
  const [postUpdateVisible, setPostUpdateVisible] = useState(true);
  useEffect(() => {
    let cancelled = false;
    if (!activeTrustId) return undefined;
    hasVisibleQuickActionsModules(activeTrustId).then((visible) => {
      if (!cancelled) setPostUpdateVisible(visible);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTrustId]);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!activeTrustId) {
        if (active) {
          setError("No trust selected.");
          setLoading(false);
        }
        return;
      }

      if (!hasInitialDashboard) {
        setRefreshing(true);
      }
      setError("");

      try {
        const payload = await fetchDashboard(activeTrustId, userId);
        if (active) {
          setDashboard(payload.data);
          primeCachedQuery(cacheKey, payload, 15000);
        }
      } catch (err) {
        if (active) {
          if (!(cachedDashboard || staleDashboard)) {
            setError(err.message || "Unable to load dashboard.");
          }
        }
      } finally {
        if (active) setRefreshing(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [activeTrustId, cacheKey, cachedDashboard, hasInitialDashboard, staleDashboard, userId]);

  useEffect(() => {
    let active = true;
    async function loadDownloads() {
      if (!activeTrustId) return;
      if (!hasInitialDownloads) {
        setDownloadsLoading(true);
      }
      try {
        const payload = await fetchAppDownloadsSummary(activeTrustId);
        if (active) {
          setAppDownloads({
            downloaded_count: Number(payload.data?.downloaded_count || 0),
            not_downloaded_count: Number(payload.data?.not_downloaded_count || 0)
          });
        }
      } catch {
        if (active) {
          if (!(cachedAppDownloads || staleAppDownloads)) {
            setAppDownloads({ downloaded_count: 0, not_downloaded_count: 0 });
          }
        }
      } finally {
        if (active) setDownloadsLoading(false);
      }
    }

    loadDownloads();
    return () => {
      active = false;
    };
  }, [activeTrustId, cachedAppDownloads, hasInitialDownloads, staleAppDownloads]);

  useEffect(() => {
    let active = true;

    async function loadProductsOverview() {
      if (!activeTrustId || !(showProductsOverview || showOrderHistory)) {
        if (active) {
          setProductsOverview(null);
          setProductsOverviewLoading(false);
        }
        return;
      }

      setProductsOverviewLoading(true);
      try {
        const data = await fetchProductsOverview(activeTrustId);
        if (active) setProductsOverview(data);
      } catch {
        if (active) {
          setProductsOverview({
            total_products: 0,
            orders_this_month: 0,
            most_sold_product: null
          });
        }
      } finally {
        if (active) setProductsOverviewLoading(false);
      }
    }

    loadProductsOverview();
    return () => {
      active = false;
    };
  }, [activeTrustId, showProductsOverview, showOrderHistory]);

  useEffect(() => {
    let active = true;
    async function loadShareUrl() {
      if (!activeTrustId) {
        if (active) {
          setShareLoading(false);
          setSubscriptionType(null);
          setSubscriptionLoading(false);
        }
        return;
      }

      setShareUrl(String(activeTrust?.web_app_url || activeTrust?.webAppUrl || "").trim());
      setShareLoading(true);
      setSubscriptionLoading(true);
      try {
        const trustDetails = await fetchTrustPanelDetails(activeTrustId);
        if (active) {
          setShareUrl(String(trustDetails?.web_app_url || "").trim());
          setSubscriptionType(trustDetails?.subscription_type ?? null);
        }
      } catch {
        if (active) {
          setShareUrl("");
          setSubscriptionType(null);
        }
      } finally {
        if (active) {
          setShareLoading(false);
          setSubscriptionLoading(false);
        }
      }
    }

    loadShareUrl();
    return () => {
      active = false;
    };
  }, [activeTrustId]);

  useEffect(() => {
    if (countAnimationPlayedRef.current || !activeTrustId || !dashboard || downloadsLoading) {
      setAnimateCounts(false);
      return undefined;
    }

    countAnimationPlayedRef.current = true;
    setAnimateCounts(true);
    setCardsAnimateIn(true);
    const timeout = window.setTimeout(() => setAnimateCounts(false), 1400);
    const cardsTimeout = window.setTimeout(() => setCardsAnimateIn(false), 1200);

    return () => {
      window.clearTimeout(timeout);
      window.clearTimeout(cardsTimeout);
    };
  }, [activeTrustId, dashboard, downloadsLoading, userId]);

  const handleDownload = async (group) => {
    if (!isPremiumSubscription) {
      setPremiumModalOpen(true);
      return;
    }

    try {
      const blob = await downloadAppDownloadsCsv(group);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = group === "downloaded" ? "downloaded_members.csv" : "not_downloaded_members.csv";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (err?.message === "This is a premium feature") {
        setPremiumModalOpen(true);
        return;
      }
      setError(err.message || "Unable to download CSV.");
    }
  };

  const handleSwitchTrust = async () => {
    if (switchingTrust) return;
    setSwitchingTrust(true);
    try {
      // Fetched on click so the 5-minute selection challenge is fresh.
      const options = await fetchTrustOptions({ fresh: true });
      if (!Array.isArray(options.trusts) || options.trusts.length < 2) return;
      navigate("/auth/select-trust", {
        state: { mode: "switch", trusts: options.trusts, currentTrustId: options.currentTrustId }
      });
    } catch (err) {
      console.error("[trust] failed to load trusts for switching:", err?.message || err);
    } finally {
      setSwitchingTrust(false);
    }
  };

  const handleShareApp = async () => {
    const url = String(shareUrl || "").trim();
    if (!url) return;

    try {
      if (navigator.share) {
        await navigator.share({
          title: `${activeTrust?.name || "Trust"} app`,
          url
        });
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        return;
      }
    } catch {
      // Clipboard API unavailable or blocked (e.g. iframe permissions policy) — fall through to prompt.
    }

    window.prompt("Copy app link", url);
  };

  const electedMembers = Number(dashboard?.elected_members || 0);
  const committeeMembers = Number(dashboard?.committee_members || 0);
  const showLoadingState = refreshing && !dashboard;

  return (
    <PageShell title="Dashboard" hideMobileMenu>
      <section className={`dashboard-page${cardsAnimateIn ? " dashboard-cards-animate-in" : ""}`}>
        {switchingTrust ? <PageLoader overlay /> : null}
        <PremiumFeatureModal open={premiumModalOpen} onClose={() => setPremiumModalOpen(false)} />

        {showLoadingState ? (
          <PageLoader />
        ) : (
          <>
        <div className="dashboard-hero">
          <div
            className="dashboard-hero-switch"
            role="button"
            tabIndex={0}
            aria-label="Switch app"
            onClick={handleSwitchTrust}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handleSwitchTrust();
              }
            }}
          >
            <h2>{activeTrust?.name || "Selected Trust"}</h2>
            <ArrowLeftRight size={14} className="dashboard-hero-switch-icon" aria-hidden="true" />
          </div>
          <div className="dashboard-hero-actions">
            <button
              type="button"
              className="dashboard-share-app-btn"
              onClick={handleShareApp}
              disabled={!shareUrl}
              title={!shareLoading && !shareUrl ? "App URL not available" : ""}
            >
              <span className="dashboard-share-app-glow" aria-hidden="true" />
              <Share2 size={18} />
              <span>Share your app</span>
            </button>
            <div className="dashboard-hero-meta">
              <strong>{formatDate(dashboard?.updated_at)}</strong>
            </div>
          </div>
        </div>

        <section className="dashboard-edit-banner">
          <div className="dashboard-edit-banner-text">
            <h3>You’re editing your app</h3>
            <p>Changes made here will appear in your member app.</p>
          </div>
          <img className="dashboard-edit-banner-art" src="/app-edit-icon.gif" alt="" aria-hidden="true" />
          <div className="dashboard-edit-banner-mobile">
            <img className="dashboard-edit-banner-art-mobile" src="/app-edit-icon.gif" alt="" aria-hidden="true" />
            <button
              type="button"
              className="dashboard-share-app-btn"
              onClick={handleShareApp}
              disabled={!shareUrl}
              title={!shareLoading && !shareUrl ? "App URL not available" : ""}
            >
              <span className="dashboard-share-app-glow" aria-hidden="true" />
              <Share2 size={16} />
              <span>Share your app</span>
            </button>
          </div>
        </section>

        <section className="dashboard-update-section">
          <h3 className="dashboard-update-title">What would you like to update?</h3>
          <div className="dashboard-update-grid">
            {UPDATE_ACTIONS.filter((item) => (item.key !== "post" || postUpdateVisible) && (item.key !== "home" || homeVisible) &&(!item.moduleId || moduleFlagsLoading || isModuleEnabled(flags, item.moduleId))).map(({ key, title, subtitle, icon: Icon, tone, to }) => (
              <button
                key={key}
                type="button"
                className="dashboard-update-card"
                onClick={() => navigate(to)}
              >
                <span className={`dashboard-update-icon tone-${tone}`}>
                  <Icon size={22} />
                </span>
                <span className="dashboard-update-text">
                  <strong>{title}</strong>
                  <span>{subtitle}</span>
                </span>
                <ChevronRight size={18} className="dashboard-update-chevron" />
              </button>
            ))}
            {/* App release actions sit with the other update cards. */}
            <DownloadAabButton
              trustId={activeTrustId}
              webAppUrl={shareUrl}
              loading={shareLoading}
              variant="card"
              className="dashboard-release-card"
            />
            <PlayStoreUpdateButton />
            <AppStoreUpdateButton />
          </div>
        </section>

        {error ? <section className="dashboard-panel error">{error}</section> : null}

        {!error ? (
          <>
            {refreshing ? <div className="dashboard-refresh-note">Refreshing dashboard data...</div> : null}
            <h3 className="dashboard-update-title">Your app at a glance</h3>
            <section className="dashboard-kpi-grid">
              <KpiCard
                icon={Users}
                tone="blue"
                label="Members"
                value={displayValue(dashboard?.total_members || 0, showLoadingState)}
                animate={animateCounts && !showLoadingState}
                pill="Registered"
                onClick={() => navigate("/member-details")}
              />
              <KpiCard
                icon={UserSquare2}
                tone="teal"
                label="Collaborators"
                value={displayValue(dashboard?.panel_users || 0, showLoadingState)}
                animate={animateCounts && !showLoadingState}
                pill="App Manager Users"
                onClick={() => navigate("/collaborators")}
              />
              <KpiCard
                icon={Download}
                tone="green"
                label="Downloaded"
                value={displayValue(appDownloads?.downloaded_count ?? 0, showLoadingState || downloadsLoading)}
                animate={animateCounts && !showLoadingState}
                pill={
                  Number(dashboard?.total_members) > 0
                    ? `${Math.round((Number(appDownloads?.downloaded_count || 0) / Number(dashboard.total_members)) * 100)}% of members`
                    : "Report"
                }
                onClick={() => navigate("/member-analytics")}
              />
              {showOrderHistory ? (
                <KpiCard
                  icon={History}
                  tone="rose"
                  label="Order History"
                  value={displayValue(productsOverview?.orders_this_month || 0, showLoadingState || productsOverviewLoading)}
                  animate={animateCounts && !showLoadingState}
                  pill="Orders this month"
                  onClick={() => navigate("/products/purchase-details")}
                />
              ) : null}
            </section>

            {SHOW_DETAIL_SECTIONS ? (
              <>
            <section className={`dashboard-main-grid${showProductsOverview ? " with-products" : ""}`}>
              {showProductsOverview ? (
                <ProductsOverviewCard
                  data={productsOverview}
                  loading={productsOverviewLoading || moduleFlagsLoading}
                  onHeadingClick={() => navigate("/products")}
                />
              ) : null}

              <article className="dashboard-panel">
                <div className="dashboard-section-head">
                  <div>
                    <SectionHeading onClick={() => navigate("/quick-access/noticeboard")}>Recent Notices</SectionHeading>
                  </div>
                </div>
                <div className="dashboard-list">
                  {(dashboard?.recent_notices || []).length ? (
                    dashboard.recent_notices.map((item) => (
                      <div key={item.id || item.title} className="dashboard-list-item">
                        <div>
                          <strong>{item.title}</strong>
                          <p>{item.description || "Noticeboard update"}</p>
                        </div>
                        <div className="dashboard-list-meta">
                          <span>{formatDate(item.start_date)}</span>
                          <small>{item.status || "active"}</small>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="dashboard-empty">No notices found for this trust.</p>
                  )}
                </div>
              </article>
            </section>

            <section className="dashboard-main-grid secondary">
              <article className="dashboard-panel">
                <div className="dashboard-section-head">
                  <div>
                    <SectionHeading onClick={() => navigate("/quick-access/events")}>Upcoming Events</SectionHeading>
                  </div>
                </div>
                <div className="dashboard-list">
                  {(dashboard?.upcoming_events || []).length ? (
                    dashboard.upcoming_events.map((item) => (
                      <div key={item.id || item.title} className="dashboard-list-item">
                        <div>
                          <strong>{item.title}</strong>
                          <p>{item.location || item.description || "Location not added"}</p>
                        </div>
                        <div className="dashboard-list-meta">
                          <span>{formatDate(item.start_date)}</span>
                          <small>{item.start_time || item.status || "Scheduled"}</small>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="dashboard-empty">No upcoming events found.</p>
                  )}
                </div>
              </article>

              <article className="dashboard-panel dashboard-mini-grid">
                <div className="dashboard-mini-title">
                  <SectionHeading onClick={() => navigate("/quick-access")}>Community Highlights</SectionHeading>
                  <p>Live counts from gallery, noticeboard and executive members</p>
                </div>
                <div className="dashboard-insight-grid">
                  <InsightCard
                    icon={FolderHeart}
                    tone="teal"
                    label="Gallery Uploads"
                    value={displayValue(dashboard?.gallery_uploads || 0, showLoadingState)}
                    helper="Total gallery photos count."
                    onClick={() => navigate("/home/gallery")}
                  />
                  <InsightCard
                    icon={Megaphone}
                    tone="amber"
                    label="Announcements"
                    value={displayValue(dashboard?.announcements_sent || 0, showLoadingState)}
                    helper="Total noticeboard count."
                    onClick={() => navigate("/quick-access/noticeboard")}
                  />
                  {showExecutiveBodyInsights && (
                    <InsightCard
                      icon={ShieldCheck}
                      tone="rose"
                      label="Elected Members"
                      value={displayValue(electedMembers, showLoadingState)}
                      helper="Executive body elected members count."
                    />
                  )}
                  {showExecutiveBodyInsights && (
                    <InsightCard
                      icon={UserSquare2}
                      tone="blue"
                      label="Committee Members"
                      value={displayValue(committeeMembers, showLoadingState)}
                      helper="Executive body committee members count."
                    />
                  )}
                </div>
              </article>
            </section>
            </>
          ) : null}
          </>
        ) : null}
          </>
        )}
      </section>
    </PageShell>
  );
}

export default DashboardPage;
