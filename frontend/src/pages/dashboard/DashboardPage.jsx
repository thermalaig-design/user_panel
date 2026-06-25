import { CalendarClock, FolderHeart, Megaphone, ShieldCheck, Users, UserSquare2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import PageShell from "../../components/layout/PageShell";
import { downloadAppDownloadsCsv, fetchAppDownloadsSummary, fetchDashboard } from "../../services/dashboardService";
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

function formatDate(value) {
  if (!value) return "Date not set";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function StatCard({ icon: Icon, tone, label, value, helper }) {
  return (
    <article className={`dashboard-stat-card ${tone}`}>
      <div className="dashboard-stat-icon">
        <Icon size={20} />
      </div>
      <p>{label}</p>
      <h3>{value}</h3>
      <span>{helper}</span>
    </article>
  );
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

function DownloadsCard({ stats, onDownload, loading }) {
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
          <strong>{stats.downloaded_count}</strong>
          <button type="button" onClick={() => onDownload("downloaded")} disabled={loading}>
            Download
          </button>
        </div>

        <div className="dashboard-downloads-block not-downloaded">
          <span>Not downloaded</span>
          <strong>{stats.not_downloaded_count}</strong>
          <button type="button" onClick={() => onDownload("not_downloaded")} disabled={loading}>
            Download
          </button>
        </div>
      </div>
    </article>
  );
}

function DashboardPage() {
  const trust = useMemo(() => getSelectedTrust(), []);
  const userId = useMemo(() => getUserId(), []);
  const trustId = trust?.id || "";
  const cacheKey = useMemo(() => (trustId ? `dashboard:${trustId}:${userId}` : ""), [trustId, userId]);
  const cachedDashboard = useMemo(() => (cacheKey ? peekCachedQuery(cacheKey) : null), [cacheKey]);
  const staleDashboard = useMemo(() => (cacheKey ? peekStaleCachedQuery(cacheKey) : null), [cacheKey]);

  const [dashboard, setDashboard] = useState(() => (cachedDashboard?.data || staleDashboard?.data || null));
  const [appDownloads, setAppDownloads] = useState({ downloaded_count: 0, not_downloaded_count: 0 });
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(() => !(cachedDashboard || staleDashboard));
  const [downloadsLoading, setDownloadsLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      if (!trustId) {
        if (active) {
          setError("No trust selected.");
          setLoading(false);
        }
        return;
      }

      setRefreshing(true);
      setError("");

      try {
        const payload = await fetchDashboard(trustId, userId);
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
        if (active) {
          setRefreshing(false);
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [cacheKey, cachedDashboard, staleDashboard, trustId, userId]);

  useEffect(() => {
    let active = true;
    async function loadDownloads() {
      if (!trustId) return;
      setDownloadsLoading(true);
      try {
        const payload = await fetchAppDownloadsSummary();
        if (active) {
          setAppDownloads({
            downloaded_count: Number(payload.data?.downloaded_count || 0),
            not_downloaded_count: Number(payload.data?.not_downloaded_count || 0)
          });
        }
      } catch {
        if (active) {
          setAppDownloads({ downloaded_count: 0, not_downloaded_count: 0 });
        }
      } finally {
        if (active) setDownloadsLoading(false);
      }
    }

    loadDownloads();
    return () => {
      active = false;
    };
  }, [trustId]);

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

  return (
    <PageShell title="Dashboard">
      <section className="dashboard-page">
        <div className="dashboard-hero">
          <div>
            <span className="dashboard-chip">Trust Overview</span>
            <h2>{trust?.name || "Selected Trust"} dashboard</h2>
            <p>All dashboard values are coming live from database queries for this trust.</p>
          </div>
          <div className="dashboard-hero-meta">
            <strong>{formatDate(dashboard?.updated_at)}</strong>
            <span>Last synced snapshot</span>
          </div>
        </div>

        {error ? <section className="dashboard-panel error">{error}</section> : null}

        {!error ? (
          <>
            {refreshing ? <div className="dashboard-refresh-note">Refreshing dashboard data...</div> : null}
            <section className="dashboard-stats-grid">
              {statCards.map((item) => (
                <StatCard key={item.label} {...item} />
              ))}
              <DownloadsCard stats={appDownloads} onDownload={handleDownload} loading={downloadsLoading} />
            </section>

            <section className="dashboard-main-grid">
              <article className="dashboard-panel dashboard-panel-highlight">
                <div className="dashboard-section-head">
                  <div>
                    <h3>Governance Overview</h3>
                    <p>Executive member details fetched from membership records</p>
                  </div>
                  <div
                    className="dashboard-ring dashboard-ring-3d"
                    style={{
                      background: `conic-gradient(#2d7f71 0 ${electedAngle}, #c79247 ${electedAngle} 360deg)`
                    }}
                  >
                    <div className="dashboard-ring-core">
                      <strong>{governanceTotal}</strong>
                      <span>Total Roles</span>
                    </div>
                  </div>
                </div>

                <div className="dashboard-breakdown">
                  <div>
                    <label>Elected Members</label>
                    <strong>{electedMembers}</strong>
                    <small>Members assigned as elected in executive body</small>
                  </div>
                  <div>
                    <label>Committee Members</label>
                    <strong>{committeeMembers}</strong>
                    <small>Members assigned as committee in executive body</small>
                  </div>
                  <div>
                    <label>Panel Members</label>
                    <strong>{dashboard?.panel_users || 0}</strong>
                    <small>Users currently linked to this panel</small>
                  </div>
                </div>
              </article>

              <article className="dashboard-panel">
                <div className="dashboard-section-head">
                  <div>
                    <h3>Recent Notices</h3>
                    <p>Latest trust notices from noticeboard</p>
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
                    <p>Fetched from events table for this trust</p>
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
                    value={dashboard?.gallery_uploads || 0}
                    helper="Count fetched from gallery photos table."
                  />
                  <InsightCard
                    icon={Megaphone}
                    tone="amber"
                    label="Announcements"
                    value={dashboard?.announcements_sent || 0}
                    helper="Count fetched from noticeboard table."
                  />
                  <InsightCard
                    icon={ShieldCheck}
                    tone="rose"
                    label="Elected Members"
                    value={electedMembers}
                    helper="Executive body elected members count."
                  />
                  <InsightCard
                    icon={UserSquare2}
                    tone="blue"
                    label="Committee Members"
                    value={committeeMembers}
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
