import { CalendarClock, FolderHeart, Megaphone, Share2, ShieldCheck, Users, UserSquare2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import {
  downloadAppDownloadsCsv,
  fetchAppDownloadsSummary,
  fetchDashboard,
  getAppDownloadsCacheKey
} from "../../services/dashboardService";
import { fetchTrustPanelDetails } from "../../services/trustService";
import { peekCachedQuery, peekStaleCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./DashboardPage.css";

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

function getCountAnimationKey(trustId) {
  const cleanTrustId = String(trustId || "").trim();
  return cleanTrustId ? `dashboard:counts-animated:${cleanTrustId}` : "";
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

function StatCard({ icon: Icon, tone, label, value, helper, animate }) {
  return (
    <article className={`dashboard-stat-card ${tone}`}>
      <div className="dashboard-stat-icon">
        <Icon size={20} />
      </div>
      <p>{label}</p>
      <h3><CountUpValue value={value} animate={animate} /></h3>
      <span>{helper}</span>
    </article>
  );
}

function displayValue(value, loading) {
  return loading ? "—" : value;
}

function InsightCard({ icon: Icon, tone, label, value, helper }) {
  return (
    <article className={`dashboard-insight-card ${tone}`}>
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

function DownloadsCard({ stats, onDownload, loading, animate }) {
  return (
    <article className="dashboard-stat-card dashboard-downloads-card">
      <div className="dashboard-downloads-head">
        <div>
          <p className="dashboard-downloads-title">App downloads</p>
          <span className="dashboard-downloads-helper">Member app status</span>
        </div>
        <div className="dashboard-stat-icon dashboard-downloads-icon">
          <FolderHeart size={20} />
        </div>
      </div>

      <div className="dashboard-downloads-grid">
        <div className="dashboard-downloads-block downloaded">
          <span>Downloaded</span>
          <strong><CountUpValue value={stats.downloaded_count} animate={animate} /></strong>
          <button type="button" onClick={() => onDownload("downloaded")} disabled={loading}>
            Download
          </button>
        </div>

        <div className="dashboard-downloads-block not-downloaded">
          <span>Not downloaded</span>
          <strong><CountUpValue value={stats.not_downloaded_count} animate={animate} /></strong>
          <button type="button" onClick={() => onDownload("not_downloaded")} disabled={loading}>
            Download
          </button>
        </div>
      </div>
    </article>
  );
}

function DashboardPage() {
  const location = useLocation();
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
  const [shareUrl, setShareUrl] = useState(() => activeTrust?.web_app_url || activeTrust?.webAppUrl || "");
  const [shareLoading, setShareLoading] = useState(() => !shareUrl);
  const [animateCounts, setAnimateCounts] = useState(false);
  const [error, setError] = useState("");
  const animationStartedTrustRef = useRef("");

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
    async function loadShareUrl() {
      if (!activeTrustId) {
        if (active) setShareLoading(false);
        return;
      }

      setShareLoading(true);
      try {
        const trustDetails = await fetchTrustPanelDetails(activeTrustId);
        if (active) {
          setShareUrl(String(trustDetails?.web_app_url || "").trim());
        }
      } catch {
        if (active) {
          setShareUrl("");
        }
      } finally {
        if (active) setShareLoading(false);
      }
    }

    loadShareUrl();
    return () => {
      active = false;
    };
  }, [activeTrustId]);

  useEffect(() => {
    if (!activeTrustId || !dashboard || downloadsLoading) {
      setAnimateCounts(false);
      return undefined;
    }

    const animationKey = getCountAnimationKey(activeTrustId);
    if (animationStartedTrustRef.current === activeTrustId) {
      setAnimateCounts(true);
      const timeout = window.setTimeout(() => setAnimateCounts(false), 1400);
      return () => {
        window.clearTimeout(timeout);
      };
    }

    if (animationKey && sessionStorage.getItem(animationKey) === "true") {
      animationStartedTrustRef.current = activeTrustId;
      setAnimateCounts(false);
      return undefined;
    }

    animationStartedTrustRef.current = activeTrustId;
    if (animationKey) {
      sessionStorage.setItem(animationKey, "true");
    }
    setAnimateCounts(true);
    const timeout = window.setTimeout(() => setAnimateCounts(false), 1400);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [activeTrustId, dashboard, downloadsLoading, userId]);

  const handleDownload = async (group) => {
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
      setError(err.message || "Unable to download CSV.");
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
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        window.prompt("Copy app link", url);
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        setError(err.message || "Unable to share app link.");
      }
    }
  };

  const statCards = useMemo(() => {
    const data = dashboard || {};
    return [
      {
        icon: Users,
        tone: "gold",
        label: "Total Members",
        value: data.total_members || 0,
        helper: "Registered trust members"
      },
      {
        icon: UserSquare2,
        tone: "blue",
        label: "Panel Users",
        value: data.panel_users || 0,
        helper: "Users linked with this panel"
      },
      {
        icon: CalendarClock,
        tone: "green",
        label: "Live Events",
        value: data.live_events || 0,
        helper: "Currently active events"
      }
    ];
  }, [dashboard]);

  const governanceTotal = Number(dashboard?.elected_members || 0) + Number(dashboard?.committee_members || 0);
  const electedMembers = Number(dashboard?.elected_members || 0);
  const committeeMembers = Number(dashboard?.committee_members || 0);
  const totalGovernance = Math.max(governanceTotal, 1);
  const electedAngle = `${(electedMembers / totalGovernance) * 360}deg`;
  const showLoadingState = refreshing && !dashboard;

  return (
    <PageShell title="Dashboard">
      <section className="dashboard-page">
        <div className="dashboard-hero">
          <div>
            <h2>{activeTrust?.name || "Selected Trust"}</h2>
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

        {error ? <section className="dashboard-panel error">{error}</section> : null}

        {!error ? (
          <>
            {refreshing ? <div className="dashboard-refresh-note">Refreshing dashboard data...</div> : null}
            <section className="dashboard-stats-grid">
              {statCards.map((item) => (
                <StatCard key={item.label} {...item} value={displayValue(item.value, showLoadingState)} animate={animateCounts && !showLoadingState} />
              ))}
              <DownloadsCard
                stats={
                  showLoadingState
                    ? { downloaded_count: "—", not_downloaded_count: "—" }
                    : appDownloads
                }
                onDownload={handleDownload}
                loading={downloadsLoading || showLoadingState}
                animate={animateCounts && !showLoadingState}
              />
            </section>

            <section className="dashboard-main-grid">
              <article className="dashboard-panel dashboard-panel-highlight">
                <div className="dashboard-section-head">
                  <div>
                    <h3>Governance Overview</h3>
                  </div>
                  <div
                    className="dashboard-ring dashboard-ring-3d"
                    style={{
                      background: `conic-gradient(#2d7f71 0 ${electedAngle}, #c79247 ${electedAngle} 360deg)`
                    }}
                  >
                    <div className="dashboard-ring-core">
                      <strong>{displayValue(governanceTotal, showLoadingState)}</strong>
                      <span>Total Roles</span>
                    </div>
                  </div>
                </div>

                <div className="dashboard-breakdown">
                  <div>
                    <label>Elected Members</label>
                    <strong>{displayValue(electedMembers, showLoadingState)}</strong>
                    <small>Members assigned as elected in executive body</small>
                  </div>
                  <div>
                    <label>Committee Members</label>
                    <strong>{displayValue(committeeMembers, showLoadingState)}</strong>
                    <small>Members assigned as committee in executive body</small>
                  </div>
                  <div>
                    <label>Panel Members</label>
                    <strong>{displayValue(dashboard?.panel_users || 0, showLoadingState)}</strong>
                    <small>Users currently linked to this panel</small>
                  </div>
                </div>
              </article>

              <article className="dashboard-panel">
                <div className="dashboard-section-head">
                  <div>
                    <h3>Recent Notices</h3>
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
                    <h3>Upcoming Events</h3>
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
                  <h3>Community Highlights</h3>
                  <p>Live counts from gallery, noticeboard and executive members</p>
                </div>
                <div className="dashboard-insight-grid">
                  <InsightCard
                    icon={FolderHeart}
                    tone="teal"
                    label="Gallery Uploads"
                    value={displayValue(dashboard?.gallery_uploads || 0, showLoadingState)}
                    helper="Total gallery photos count."
                  />
                  <InsightCard
                    icon={Megaphone}
                    tone="amber"
                    label="Announcements"
                    value={displayValue(dashboard?.announcements_sent || 0, showLoadingState)}
                    helper="Total noticeboard count."
                  />
                  <InsightCard
                    icon={ShieldCheck}
                    tone="rose"
                    label="Elected Members"
                    value={displayValue(electedMembers, showLoadingState)}
                    helper="Executive body elected members count."
                  />
                  <InsightCard
                    icon={UserSquare2}
                    tone="blue"
                    label="Committee Members"
                    value={displayValue(committeeMembers, showLoadingState)}
                    helper="Executive body committee members count."
                  />
                </div>
              </article>
            </section>
          </>
        ) : null}
      </section>
    </PageShell>
  );
}

export default DashboardPage;
