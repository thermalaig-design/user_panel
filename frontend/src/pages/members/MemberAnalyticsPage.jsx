import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, CirclePlus, LoaderCircle, Menu, UserRound, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchMembersFullDetailsByTrustId } from "../../services/membersService";
import "./MemberDetailsPage.css";
import "./MemberAnalyticsPage.css";

const DAY_MS = 24 * 60 * 60 * 1000;
const RANGES = [
  { id: "today", label: "Today", days: 1 },
  { id: "7d", label: "Last 7 Days", days: 7 },
  { id: "30d", label: "Last 30 Days", days: 30 },
  { id: "3m", label: "Last 3 Months", days: 90 },
  { id: "custom", label: "Custom Range" }
];

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    const fallback = String(localStorage.getItem("trustId") || "").trim();
    if (!raw) return { id: fallback, name: "" };
    const trust = JSON.parse(raw);
    return { id: trust?.id || fallback || "", name: trust?.name || "" };
  } catch {
    return { id: String(localStorage.getItem("trustId") || "").trim(), name: "" };
  }
}

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const dayKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const toInputDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const getCreatedDate = (item) => {
  const value = item.created_at || item.joined_date;
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};
const formatDay = (date) => date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
const formatDateTime = (date) =>
  `${date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}, ${date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
const getInitials = (name) =>
  String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("") || "?";

function MemberAnalyticsPage() {
  const navigate = useNavigate();
  const trust = useMemo(() => getSelectedTrust(), []);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rangeId, setRangeId] = useState("7d");
  const [customFrom, setCustomFrom] = useState(() => toInputDate(new Date(Date.now() - 6 * DAY_MS)));
  const [customTo, setCustomTo] = useState(() => toInputDate(new Date()));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const payload = await fetchMembersFullDetailsByTrustId(trust.id);
        if (!cancelled) setItems(payload.items || []);
      } catch (err) {
        if (!cancelled) setError(err?.message || "Failed to load member analytics");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [trust.id]);

  const members = useMemo(() => {
    const mine = items.filter((item) => item.is_my);
    return (mine.length ? mine : items)
      .map((item) => ({ ...item, createdDate: getCreatedDate(item) }))
      .sort((a, b) => (b.createdDate?.getTime() || 0) - (a.createdDate?.getTime() || 0));
  }, [items]);

  const { from, to } = useMemo(() => {
    const today = startOfDay(new Date());
    if (rangeId === "custom") {
      const f = startOfDay(new Date(customFrom || today));
      const t = startOfDay(new Date(customTo || today));
      return f <= t ? { from: f, to: t } : { from: t, to: f };
    }
    const days = RANGES.find((range) => range.id === rangeId)?.days || 7;
    return { from: new Date(today.getTime() - (days - 1) * DAY_MS), to: today };
  }, [rangeId, customFrom, customTo]);

  const periodMembers = useMemo(
    () => members.filter((item) => item.createdDate && startOfDay(item.createdDate) >= from && startOfDay(item.createdDate) <= to),
    [members, from, to]
  );

  const todayCount = useMemo(() => {
    const key = dayKey(new Date());
    return members.filter((item) => item.createdDate && dayKey(item.createdDate) === key).length;
  }, [members]);

  const chartData = useMemo(() => {
    const counts = new Map();
    periodMembers.forEach((item) => {
      const key = dayKey(item.createdDate);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const days = Math.round((to - from) / DAY_MS) + 1;
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + index);
      return { date, count: counts.get(dayKey(date)) || 0 };
    });
  }, [periodMembers, from, to]);

  const maxCount = Math.max(4, ...chartData.map((point) => point.count));
  const yTicks = Array.from({ length: 5 }, (_, index) => Math.round((maxCount / 4) * (4 - index)));
  const labelStep = Math.ceil(chartData.length / 8);
  const lastMember = members.find((item) => item.createdDate);
  const periodLabel = RANGES.find((range) => range.id === rangeId)?.label.toLowerCase();

  const stats = [
    { tone: "teal", icon: Users, label: "Total Members", value: members.length, note: "Members in your trust" },
    { tone: "green", icon: CirclePlus, label: "Created Today", value: todayCount, note: "New members since midnight" },
    { tone: "amber", icon: CalendarDays, label: "Selected Period", value: periodMembers.length, note: `Members added in ${periodLabel}` },
    {
      tone: "violet",
      icon: UserRound,
      label: "Last Member Created",
      value: lastMember ? formatDateTime(lastMember.createdDate) : "-",
      note: lastMember?.name || "No members yet",
      small: true
    }
  ];

  return (
    <PageShell
      title="Membership"
      headerContent={({ openMobileSidebar }) => (
        <div className="member-details-shell-head module-page-header">
          <button type="button" className="member-details-back member-details-shell-back-icon module-page-back" onClick={() => navigate(-1)} aria-label="Go back">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Member Analytics</h2>
            <p>Track new members added to {trust.name || "your trust"} over time.</p>
          </div>
          <button type="button" className="member-details-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="member-analytics">
        <div className="member-analytics-filters">
          {RANGES.map((range) => (
            <button key={range.id} type="button" className={rangeId === range.id ? "active" : ""} onClick={() => setRangeId(range.id)}>
              {range.id === "custom" ? <CalendarDays size={15} /> : null}
              {range.label}
            </button>
          ))}
        </div>

        {rangeId === "custom" ? (
          <div className="member-analytics-custom">
            <label>
              From
              <input type="date" value={customFrom} max={customTo} onChange={(event) => setCustomFrom(event.target.value)} />
            </label>
            <label>
              To
              <input type="date" value={customTo} min={customFrom} onChange={(event) => setCustomTo(event.target.value)} />
            </label>
          </div>
        ) : null}

        {loading ? (
          <div className="member-analytics-state">
            <LoaderCircle size={26} className="member-analytics-spin" />
            <p>Loading member analytics...</p>
          </div>
        ) : error ? (
          <div className="member-analytics-state error">{error}</div>
        ) : (
          <>
            <div className="member-analytics-stats">
              {stats.map(({ tone, icon: Icon, label, value, note, small }) => (
                <article key={label} className={`member-analytics-stat ${tone}`}>
                  <div className="member-analytics-stat-icon">
                    <Icon size={22} />
                  </div>
                  <div>
                    <span>{label}</span>
                    <strong className={small ? "small" : ""}>{value}</strong>
                    <p>{note}</p>
                  </div>
                </article>
              ))}
            </div>

            <article className="member-analytics-panel">
              <div className="member-analytics-panel-head">
                <div>
                  <h3>Member Creation Trend</h3>
                  <p>Number of new members added each day in the selected period.</p>
                </div>
                <span className="member-analytics-legend">
                  <i /> Members Created
                </span>
              </div>
              <div className="member-analytics-chart">
                <div className="member-analytics-yaxis">
                  {yTicks.map((tick) => (
                    <span key={tick}>{tick}</span>
                  ))}
                </div>
                <div className="member-analytics-plot">
                  <div className="member-analytics-grid">
                    {yTicks.map((tick) => (
                      <div key={tick} />
                    ))}
                  </div>
                  <div className="member-analytics-bars">
                    {chartData.map((point, index) => (
                      <div key={point.date.getTime()} className="member-analytics-bar-col" title={`${formatDay(point.date)}: ${point.count}`}>
                        <div className="member-analytics-bar-slot">
                          {point.count > 0 ? (
                            <div className="member-analytics-bar" style={{ height: `${(point.count / maxCount) * 100}%` }}>
                              <em>{point.count}</em>
                            </div>
                          ) : null}
                        </div>
                        <span>{index % labelStep === 0 ? formatDay(point.date) : ""}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </article>

            <article className="member-analytics-panel">
              <div className="member-analytics-panel-head">
                <div>
                  <h3>Recent Members</h3>
                  <p>Latest members added to your trust in the selected period.</p>
                </div>
                <button type="button" className="member-analytics-viewall" onClick={() => navigate("/member-details")}>
                  View All Members <ArrowRight size={15} />
                </button>
              </div>
              {periodMembers.length === 0 ? (
                <div className="member-analytics-state">No members were added in this period.</div>
              ) : (
                <div className="member-analytics-table-wrap">
                  <table className="member-analytics-table">
                    <thead>
                      <tr>
                        <th>Member Name</th>
                        <th>Membership Number</th>
                        <th>Phone</th>
                        <th>Created At</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {periodMembers.slice(0, 5).map((item) => (
                        <tr key={item.reg_id || item.member_id || item.mobile}>
                          <td>
                            <span className="member-analytics-avatar">{getInitials(item.name)}</span>
                            {item.name || "-"}
                          </td>
                          <td>{item.membership_no || "-"}</td>
                          <td>{item.mobile || "-"}</td>
                          <td>{formatDateTime(item.createdDate)}</td>
                          <td>
                            <span className={item.is_active ? "member-analytics-badge" : "member-analytics-badge inactive"}>{item.is_active ? "Active" : "Inactive"}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          </>
        )}
      </section>
    </PageShell>
  );
}

export default MemberAnalyticsPage;
