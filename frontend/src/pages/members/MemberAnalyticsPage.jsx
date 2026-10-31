import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CalendarDays, ChevronRight, CirclePlus, LoaderCircle, Menu, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchMembersFullDetailsByTrustId } from "../../services/membersService";
import "./MemberDetailsPage.css";
import "./MemberAnalyticsPage.css";

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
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
const formatFullDate = (date) => date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const MOBILE_RANGE_LABELS = { today: "Today", "7d": "7D", "30d": "30D", "3m": "3M", custom: "Custom" };
const MOBILE_PAGE_STEP = 10;
const formatShortDay = (date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const formatTime = (date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
// "9315782150" -> "93157 82150" for easier reading on phones.
const formatPhone = (value) => {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : String(value || "-");
};
const formatDateTime = (date) =>
  `${date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}, ${date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;

function MemberAnalyticsPage() {
  const navigate = useNavigate();
  const trust = useMemo(() => getSelectedTrust(), []);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rangeId, setRangeId] = useState("7d");
  const [customFrom, setCustomFrom] = useState(() => toInputDate(new Date(Date.now() - 6 * DAY_MS)));
  const [customTo, setCustomTo] = useState(() => toInputDate(new Date()));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia("(max-width: 640px)").matches);
  const [mobileLimit, setMobileLimit] = useState(MOBILE_PAGE_STEP);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const onChange = (event) => setIsMobile(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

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

  const totalPages = Math.max(1, Math.ceil(periodMembers.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageMembers = periodMembers.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    setPage(1);
    setMobileLimit(MOBILE_PAGE_STEP);
  }, [rangeId, customFrom, customTo, pageSize]);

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
  const labelStep = Math.ceil(chartData.length / (isMobile ? 4 : 8));
  const chartMinWidth = isMobile && chartData.length > 14 ? chartData.length * 18 : undefined;
  const lastMember = members.find((item) => item.createdDate);
  const periodLabel = RANGES.find((range) => range.id === rangeId)?.label.toLowerCase();

  const periodHeading =
    rangeId === "today" ? "New today" : rangeId === "custom" ? "New in this period" : `New in the ${periodLabel}`;
  const periodShare = members.length ? Math.round((periodMembers.length / members.length) * 100) : 0;
  const rangeText = `${formatShortDay(from)}${from.getTime() === to.getTime() ? "" : ` – ${formatShortDay(to)}`} ${to.getFullYear()}`;

  const chart = (
    <div className="member-analytics-chart-scroll">
      <div className={`member-analytics-chart${chartData.length > 14 ? " dense" : ""}`} style={{ minWidth: chartMinWidth }}>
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
    </div>
  );

  const customInputs =
    rangeId === "custom" ? (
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
    ) : null;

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
      {isMobile ? (
        <section className="member-analytics ma2">
          <div className="ma2-ranges" role="tablist" aria-label="Period">
            {RANGES.map((range) => (
              <button
                key={range.id}
                type="button"
                role="tab"
                aria-selected={rangeId === range.id}
                className={rangeId === range.id ? "active" : ""}
                onClick={() => setRangeId(range.id)}
              >
                {MOBILE_RANGE_LABELS[range.id]}
              </button>
            ))}
          </div>
          <p className="ma2-range-text">
            <CalendarDays size={14} aria-hidden="true" />
            {rangeText}
          </p>
          {customInputs}

          {loading ? (
            <div className="member-analytics-state">
              <LoaderCircle size={26} className="member-analytics-spin" />
              <p>Loading member analytics...</p>
            </div>
          ) : error ? (
            <div className="member-analytics-state error">{error}</div>
          ) : (
            <>
              <article className="ma2-hero">
                <div className="ma2-hero-top">
                  <div>
                    <span>{periodHeading}</span>
                    <strong>{periodMembers.length}</strong>
                  </div>
                  <em>+{periodShare}% of all members</em>
                </div>
                <div className="ma2-hero-tiles">
                  <div>
                    <span>Total members</span>
                    <strong>{members.length}</strong>
                  </div>
                  <div>
                    <span>Joined today</span>
                    <strong>{todayCount}</strong>
                  </div>
                </div>
                <div className="ma2-last">
                  <span className="ma2-avatar tone-0">{(lastMember?.name || "?").charAt(0).toUpperCase()}</span>
                  <div>
                    <span>Last member added</span>
                    <strong>
                      {lastMember ? `${lastMember.name || "Member"} · ${formatShortDay(lastMember.createdDate)}, ${formatTime(lastMember.createdDate)}` : "No members yet"}
                    </strong>
                  </div>
                </div>
              </article>

              <article className="ma2-card">
                <h3>New members</h3>
                <p>Members added each day.</p>
                {chart}
              </article>

              <article className="ma2-card">
                <div className="ma2-list-head">
                  <h3>
                    Added in this period <span>{periodMembers.length}</span>
                  </h3>
                  <button type="button" onClick={() => navigate("/member-details")}>
                    All members <ChevronRight size={15} />
                  </button>
                </div>
                {periodMembers.length === 0 ? (
                  <div className="member-analytics-state">No members were added in this period.</div>
                ) : (
                  <ul className="ma2-list">
                    {periodMembers.slice(0, mobileLimit).map((item, index) => (
                      <li key={item.reg_id || item.member_id || item.mobile || index}>
                        <span className={`ma2-avatar tone-${index % 5}`}>{(item.name || "?").charAt(0).toUpperCase()}</span>
                        <div className="ma2-list-main">
                          <strong>{item.name || "-"}</strong>
                          <span>{formatPhone(item.mobile)}</span>
                        </div>
                        <div className="ma2-list-when">
                          <strong>{formatShortDay(item.createdDate)}</strong>
                          <span>{formatTime(item.createdDate)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {periodMembers.length > mobileLimit ? (
                  <button type="button" className="ma2-more" onClick={() => setMobileLimit((limit) => limit + MOBILE_PAGE_STEP)}>
                    Show more
                  </button>
                ) : null}
              </article>
            </>
          )}
        </section>
      ) : (
      <section className="member-analytics ma3">
        <div className="ma3-toolbar">
          <p className="ma3-range-text">
            <CalendarDays size={14} aria-hidden="true" />
            {rangeText}
          </p>
          <div className="ma3-ranges" role="tablist" aria-label="Period">
            {RANGES.map((range) => (
              <button
                key={range.id}
                type="button"
                role="tab"
                aria-selected={rangeId === range.id}
                className={rangeId === range.id ? "active" : ""}
                onClick={() => setRangeId(range.id)}
              >
                {range.label}
              </button>
            ))}
          </div>
        </div>

        {customInputs}

        {loading ? (
          <div className="member-analytics-state">
            <LoaderCircle size={26} className="member-analytics-spin" />
            <p>Loading member analytics...</p>
          </div>
        ) : error ? (
          <div className="member-analytics-state error">{error}</div>
        ) : (
          <>
            <div className="ma3-stats">
              <article className="ma3-stat ma3-hero">
                <span>{periodHeading}</span>
                <strong>{periodMembers.length}</strong>
                <em>{periodShare}% of all members</em>
              </article>
              <article className="ma3-stat">
                <div className="ma3-stat-label">
                  <i className="teal"><Users size={15} /></i>
                  <span>Total members</span>
                </div>
                <strong>{members.length}</strong>
                <p>In your trust</p>
              </article>
              <article className="ma3-stat">
                <div className="ma3-stat-label">
                  <i className="green"><CirclePlus size={15} /></i>
                  <span>Joined today</span>
                </div>
                <strong>{todayCount}</strong>
                <p>Since midnight</p>
              </article>
              <article className="ma3-stat">
                <div className="ma3-stat-label">
                  <span className="ma2-avatar tone-0">{(lastMember?.name || "?").charAt(0).toUpperCase()}</span>
                  <span>Last member added</span>
                </div>
                <strong>{lastMember?.name || "-"}</strong>
                <p>{lastMember ? formatDateTime(lastMember.createdDate) : "No members yet"}</p>
              </article>
            </div>

            <div className="ma3-main">
              <article className="ma3-card">
                <div className="ma3-card-head">
                  <div>
                    <h3>New members</h3>
                    <p>Members added each day.</p>
                  </div>
                  <span className="member-analytics-legend">
                    <i /> Members added
                  </span>
                </div>
                {chart}
              </article>

              <article className="ma3-card">
                <div className="ma2-list-head">
                  <h3>
                    Added in this period <span>{periodMembers.length}</span>
                  </h3>
                  <button type="button" onClick={() => navigate("/member-details")}>
                    All members <ChevronRight size={15} />
                  </button>
                </div>
                {periodMembers.length === 0 ? (
                  <div className="member-analytics-state">No members were added in this period.</div>
                ) : (
                  <ul className="ma2-list ma3-list">
                    {periodMembers.map((item, index) => (
                      <li key={item.reg_id || item.member_id || item.mobile || index}>
                        <span className={`ma2-avatar tone-${index % 5}`}>{(item.name || "?").charAt(0).toUpperCase()}</span>
                        <div className="ma2-list-main">
                          <strong>{item.name || "-"}</strong>
                          <span>{formatPhone(item.mobile)}</span>
                        </div>
                        <div className="ma2-list-when">
                          <strong>{formatShortDay(item.createdDate)}</strong>
                          <span>{formatTime(item.createdDate)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>
          </>
        )}
      </section>
      )}
    </PageShell>
  );
}

export default MemberAnalyticsPage;
