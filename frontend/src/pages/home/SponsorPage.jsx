import { ArrowLeft, Eye, House, Pencil, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchSponsors, removeSponsorFlash, updateSponsorFlash } from "../../services/sponsorService";
import { peekStaleModuleCache, readModuleCache, writeModuleCache } from "../../utils/moduleCache";
import "./SponsorPage.css";

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return { id: "", name: "" };
    const trust = JSON.parse(raw);
    return { id: trust?.id || "", name: trust?.name || "" };
  } catch {
    return { id: "", name: "" };
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function getCachedCreatedSponsor() {
  try {
    const raw = sessionStorage.getItem("lastCreatedSponsor");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function clearCachedCreatedSponsor() {
  try {
    sessionStorage.removeItem("lastCreatedSponsor");
  } catch {
    return;
  }
}

function normalizeSponsorForList(item, trustId) {
  if (!item) return null;
  const isMy = String(item.trust_id || "").trim() === String(trustId || "").trim();
  // --- Old logic: flash was only "active" if it also fell within a start_date/end_date
  // window. The getsponsors RPC no longer returns start_date/end_date, so this always
  // evaluated to inactive. Replaced below by using flash_status straight from the API.
  /*
  const startDate = item.start_date ? new Date(item.start_date) : null;
  const endDate = item.end_date ? new Date(item.end_date) : null;
  const isValidDateRange =
    Boolean(startDate && !Number.isNaN(startDate.getTime()) && endDate && !Number.isNaN(endDate.getTime())) &&
    startDate <= endDate;
  const now = new Date();
  const isLiveWindow = isValidDateRange && now >= startDate && now <= endDate;
  const effectiveFlashStatus = item.flash_status === "active" && isLiveWindow ? "active" : "inactive";
  */
  const effectiveFlashStatus = item.flash_status === "active" ? "active" : "inactive";
  return {
    ...item,
    co_partner: item.co_partner || item.copartner || "",
    contactnumber1: item.contactnumber1 || item.ContactNumber1 ? String(item.contactnumber1 || item.ContactNumber1) : "",
    contactnumber2: item.contactnumber2 || item.contactNumber2 ? String(item.contactnumber2 || item.contactNumber2) : "",
    contactnumber3: item.contactnumber3 || item.contactNumber3 ? String(item.contactnumber3 || item.contactNumber3) : "",
    email_id2: item.email_id2 || item.emailId2 || item.emailid2 || "",
    email_id3: item.email_id3 || item.emailId3 || item.emailid3 || "",
    address1: item.address1 || item.address || "",
    whatsapp_no: item.whatsapp_no || (item.whatsapp_number ? String(item.whatsapp_number) : ""),
    coPartner: item.coPartner || item.copartner || "",
    X: item.X || item.x || "",
    image_size_kb: item.image_size_kb ?? item.size ?? null,
    is_my: isMy,
    is_setu: Boolean(item.is_setu),
    flash_id: item.flash_id || null,
    flash_status: effectiveFlashStatus,
    flash_priority: item.flash_priority ?? null,
    duration_seconds: item.duration_seconds ?? 5,
    start_date: item.start_date || null,
    end_date: item.end_date || null
  };
}

function buildSummary(rows) {
  return {
    total: rows.length,
    my: rows.filter((r) => r.is_my).length,
    others: rows.filter((r) => r.is_setu).length,
    active: rows.filter((r) => r.flash_status === "active").length,
    inactive: rows.filter((r) => r.flash_status !== "active").length
  };
}

function createLaunchForm(sponsor) {
  return {
    start_date: sponsor?.start_date ? String(sponsor.start_date).slice(0, 10) : "",
    end_date: sponsor?.end_date ? String(sponsor.end_date).slice(0, 10) : "",
    duration_seconds: String(sponsor?.duration_seconds ?? 5),
    priority: sponsor?.flash_priority ?? ""
  };
}

function formatPreviewTag(label, value, fallback) {
  const normalized = String(value || "").trim();
  if (!normalized) return fallback;
  return `${label}-${normalized}`;
}

function isSponsorLaunched(sponsor) {
  return Boolean(sponsor?.flash_id && sponsor?.flash_status === "active");
}

const PAGE_SIZE = 10;
const SPONSOR_CACHE_AGE = 5 * 60 * 1000;

function SponsorPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trust = useMemo(() => getSelectedTrust(), []);
  const userId = useMemo(() => getUserId(), []);
  const sponsorCacheKey = useMemo(() => `sponsors:${trust.id}:${userId}`, [trust.id, userId]);
  const cachedPayload = useMemo(() => {
    return readModuleCache(sponsorCacheKey, SPONSOR_CACHE_AGE) || peekStaleModuleCache(sponsorCacheKey);
  }, [sponsorCacheKey]);
  const cachedRows = useMemo(
    () => (cachedPayload?.data || []).map((item) => normalizeSponsorForList(item, trust.id)).filter(Boolean),
    [cachedPayload, trust.id]
  );
  const [rows, setRows] = useState(() => cachedRows);
  const [summary, setSummary] = useState(() => buildSummary(cachedRows));
  const [isLoading, setIsLoading] = useState(() => !cachedPayload);
  const [search, setSearch] = useState("");
  const [typeTab, setTypeTab] = useState("my");
  const [statusTab, setStatusTab] = useState("all");
  const [sortBy, setSortBy] = useState("name-asc");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedId, setSelectedId] = useState("");
  const [permissions, setPermissions] = useState({
    can_view: false,
    can_add: false,
    can_edit: false,
    can_delete: false
  });
  const [actionBusy, setActionBusy] = useState("");
  const [pageError, setPageError] = useState("");
  const [launchError, setLaunchError] = useState("");
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isLaunchOpen, setIsLaunchOpen] = useState(false);
  const [isMobileView, setIsMobileView] = useState(false);
  const [isMobileDetailOpen, setIsMobileDetailOpen] = useState(false);
  const [launchForm, setLaunchForm] = useState(createLaunchForm(null));
  const startDateRef = useRef(null);
  const endDateRef = useRef(null);

  const syncSponsorCache = (nextRows, nextPermissions = permissions) => {
    writeModuleCache(sponsorCacheKey, {
      data: nextRows,
      permissions: nextPermissions
    });
  };

  useEffect(() => {
    const load = async () => {
      if (!trust.id) return;
      const createdSponsor =
        normalizeSponsorForList(location.state?.createdSponsor, trust.id) ||
        normalizeSponsorForList(getCachedCreatedSponsor(), trust.id);

      if (cachedPayload?.data) {
        let nextCachedRows = cachedPayload.data.map((item) => normalizeSponsorForList(item, trust.id)).filter(Boolean);
        if (createdSponsor?.id && !nextCachedRows.some((item) => item.id === createdSponsor.id)) {
          nextCachedRows = [createdSponsor, ...nextCachedRows];
        }
        setRows(nextCachedRows);
        setSummary(buildSummary(nextCachedRows));
        setPermissions(cachedPayload.permissions || {
          can_view: false,
          can_add: false,
          can_edit: false,
          can_delete: false
        });
        if (createdSponsor?.id) {
          setSelectedId(createdSponsor.id);
        } else if (nextCachedRows[0]?.id) {
          setSelectedId((prev) => prev || nextCachedRows[0].id);
        }
      }

      try {
        if (!cachedPayload?.data) {
          setIsLoading(true);
        }
        const payload = await fetchSponsors(trust.id, userId);
        let nextRows = payload.data.map((item) => normalizeSponsorForList(item, trust.id)).filter(Boolean);

        if (createdSponsor?.id && !nextRows.some((item) => item.id === createdSponsor.id)) {
          nextRows = [createdSponsor, ...nextRows];
        }

        setRows(nextRows);
        setSummary(buildSummary(nextRows));
        setPermissions(payload.permissions);
        syncSponsorCache(nextRows, payload.permissions);
        const createdSponsorId = location.state?.createdSponsorId || createdSponsor?.id || "";
        if (createdSponsorId && nextRows.some((item) => item.id === createdSponsorId)) {
          setSearch("");
          setTypeTab("my");
          setStatusTab("all");
          setSelectedId(createdSponsorId);
          setIsLoading(false);
          clearCachedCreatedSponsor();
          navigate(location.pathname, { replace: true, state: {} });
          return;
        }
        if (nextRows[0]?.id) setSelectedId(nextRows[0].id);
      } catch {
        if (!createdSponsor) return;
        const nextRows = [createdSponsor];
        setRows(nextRows);
        setSummary(buildSummary(nextRows));
        setPermissions((prev) => ({ ...prev, can_view: true }));
        syncSponsorCache(nextRows, { ...permissions, can_view: true });
        setSearch("");
        setTypeTab("my");
        setStatusTab("all");
        setSelectedId(createdSponsor.id);
        clearCachedCreatedSponsor();
        navigate(location.pathname, { replace: true, state: {} });
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [trust.id, userId, location.pathname, location.state, navigate, sponsorCacheKey]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 640px)");
    const syncMobileView = () => {
      setIsMobileView(mediaQuery.matches);
      if (!mediaQuery.matches) setIsMobileDetailOpen(false);
    };
    syncMobileView();
    mediaQuery.addEventListener("change", syncMobileView);
    return () => mediaQuery.removeEventListener("change", syncMobileView);
  }, []);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filteredRows = rows.filter((item) => {
      const typeOk = typeTab === "my" ? item.is_my : item.is_setu;
      const statusOk =
        statusTab === "all" ? true : statusTab === "active" ? item.flash_status === "active" : item.flash_status !== "active";
      const textOk =
        !term ||
        String(item.name || "").toLowerCase().includes(term) ||
        String(item.company_name || "").toLowerCase().includes(term);
      return typeOk && statusOk && textOk;
    });
    const getName = (item) => String(item.name || item.company_name || "").toLowerCase();
    const getDateValue = (item, key) => {
      const time = item[key] ? new Date(item[key]).getTime() : Number.POSITIVE_INFINITY;
      return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
    };

    return [...filteredRows].sort((first, second) => {
      if (sortBy === "name-desc") return getName(second).localeCompare(getName(first));
      if (sortBy === "start-date") return getDateValue(first, "start_date") - getDateValue(second, "start_date");
      if (sortBy === "end-date") return getDateValue(first, "end_date") - getDateValue(second, "end_date");
      return getName(first).localeCompare(getName(second));
    });
  }, [rows, search, typeTab, statusTab, sortBy]);

  const typeSummary = useMemo(() => {
    const typedRows = rows.filter((item) => (typeTab === "my" ? item.is_my : item.is_setu));
    return buildSummary(typedRows);
  }, [rows, typeTab]);

  const pageCache = useMemo(() => {
    const cache = new Map();
    for (let index = 0; index < filtered.length; index += PAGE_SIZE) {
      const page = Math.floor(index / PAGE_SIZE) + 1;
      cache.set(page, filtered.slice(index, index + PAGE_SIZE));
    }
    return cache;
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = pageCache.get(currentPage) || [];
  const selected = pageRows.find((r) => r.id === selectedId) || pageRows[0] || null;

  useEffect(() => {
    setCurrentPage(1);
    setIsMobileDetailOpen(false);
  }, [search, typeTab, statusTab, sortBy]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  useEffect(() => {
    setLaunchForm(createLaunchForm(selected));
  }, [selectedId, selected?.start_date, selected?.end_date, selected?.duration_seconds, selected?.flash_priority]);

  const applyRowUpdate = (sponsorId, updater) => {
    setRows((prev) => {
      const nextRows = prev.map((item) => (item.id === sponsorId ? updater(item) : item));
      setSummary(buildSummary(nextRows));
      syncSponsorCache(nextRows);
      return nextRows;
    });
  };

  const handleFlashStatusChange = async (sponsor, nextStatus) => {
    if (!sponsor?.id || !trust.id || actionBusy) return;
    try {
      setActionBusy(`status-${sponsor.id}`);
      setPageError("");
      if (nextStatus === "active") {
        const hasStart = Boolean(sponsor.start_date);
        const hasEnd = Boolean(sponsor.end_date);
        const startDate = hasStart ? new Date(sponsor.start_date) : null;
        const endDate = hasEnd ? new Date(sponsor.end_date) : null;
        const isValidRange =
          Boolean(startDate && !Number.isNaN(startDate.getTime()) && endDate && !Number.isNaN(endDate.getTime())) &&
          startDate <= endDate;
        const now = new Date();

        if (!isValidRange || now < startDate || now > endDate) {
          const message = "Please schedule valid start and end dates before activating sponsor.";
          setPageError(message);
          setIsLaunchOpen(false);
          setSelectedId(sponsor.id);
          setLaunchForm(createLaunchForm(sponsor));
          setIsDetailsOpen(false);
          setIsMobileDetailOpen(false);
          return;
        }
      }
      const flash = await updateSponsorFlash(sponsor.id, {
        trustId: trust.id,
        userId,
        status: nextStatus,
        duration_seconds: sponsor.duration_seconds,
        priority: sponsor.flash_priority,
        start_date: sponsor.start_date,
        end_date: sponsor.end_date
      });
      applyRowUpdate(sponsor.id, (item) => ({
        ...item,
        flash_id: flash?.id || item.flash_id || null,
        flash_status: flash?.status || nextStatus,
        flash_priority: flash?.priority ?? item.flash_priority,
        duration_seconds: flash?.duration_seconds ?? item.duration_seconds,
        start_date: flash?.start_date ?? item.start_date,
        end_date: flash?.end_date ?? item.end_date
      }));
    } catch (error) {
      setPageError(error.message || "Failed to update sponsor status");
    } finally {
      setActionBusy("");
    }
  };

  const handleFlashRemove = async (sponsor) => {
    if (!sponsor?.id || !trust.id || actionBusy) return;
    try {
      setActionBusy(`remove-${sponsor.id}`);
      setPageError("");
      const response = await removeSponsorFlash(sponsor.id, trust.id, userId);
      const updatedSponsor = response?.sponsor || null;
      setRows((prev) => {
        const nextRows = prev
          .map((item) =>
            item.id === sponsor.id
              ? {
                  ...item,
                  ...(updatedSponsor || {}),
                  is_my: false,
                  is_setu: false,
                  flash_id: null,
                  flash_status: "inactive",
                  flash_priority: null,
                  start_date: null,
                  end_date: null
                }
              : item
          )
          .filter((item) => String(item.trust_id || "").trim() === String(trust.id || "").trim() || item.id !== sponsor.id);

        setSummary(buildSummary(nextRows));
        syncSponsorCache(nextRows);
        return nextRows;
      });

      setSelectedId((prev) => (prev === sponsor.id ? "" : prev));
    } catch (error) {
      setPageError(error.message || "Failed to remove sponsor from flash");
    } finally {
      setActionBusy("");
    }
  };

  const handleLaunchSave = async () => {
    if (!selected?.id || !trust.id || actionBusy) return;
    const durationValue = Number(launchForm.duration_seconds);
    const priorityValue =
      launchForm.priority === "" || launchForm.priority === null ? null : Number(launchForm.priority);

    if (!Number.isFinite(durationValue) || durationValue <= 0) {
      setLaunchError("Duration must be greater than 0 seconds.");
      return;
    }
    if (priorityValue !== null && !Number.isFinite(priorityValue)) {
      setLaunchError("Priority must be a valid number.");
      return;
    }

    const hasSchedule = Boolean(launchForm.start_date && launchForm.end_date);
    try {
      setActionBusy(`launch-${selected.id}`);
      setLaunchError("");
      setPageError("");
      const flash = await updateSponsorFlash(selected.id, {
        trustId: trust.id,
        userId,
        status: hasSchedule ? "active" : "inactive",
        duration_seconds: durationValue,
        priority: priorityValue,
        start_date: launchForm.start_date || null,
        end_date: launchForm.end_date || null
      });
      applyRowUpdate(selected.id, (item) => ({
        ...item,
        flash_id: flash?.id || item.flash_id || null,
        flash_status: flash?.status || (hasSchedule ? "active" : "inactive"),
        flash_priority: flash?.priority ?? priorityValue,
        duration_seconds: flash?.duration_seconds ?? durationValue,
        start_date: flash?.start_date ?? (launchForm.start_date || null),
        end_date: flash?.end_date ?? (launchForm.end_date || null)
      }));
      setIsLaunchOpen(false);
      setIsDetailsOpen(false);
    } catch (error) {
      setIsLaunchOpen(false);
      setPageError(error.message || "Failed to save launch advertisement");
    } finally {
      setActionBusy("");
    }
  };

  const openDatePicker = (inputRef) => {
    const input = inputRef?.current;
    if (!input) return;
    input.focus();
    if (typeof input.showPicker === "function") {
      input.showPicker();
    }
  };

  const handleSponsorSelect = (sponsorId) => {
    setSelectedId(sponsorId);
    if (isMobileView) setIsMobileDetailOpen(true);
  };

  const handleHeaderBack = () => {
    if (isMobileView && isMobileDetailOpen) {
      setIsMobileDetailOpen(false);
      return;
    }
    navigate("/home");
  };

  return (
    <PageShell
      title="Sponsors"
      headerContent={({ openMobileSidebar }) => (
        <div className="sponsor-topbar module-page-header">
          <button type="button" className="sponsor-back-btn module-page-back" aria-label="Go back" onClick={handleHeaderBack}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Sponsors</h2>
            <p>Manage sponsor profiles and details</p>
          </div>
          <button type="button" className="sponsor-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <House size={18} />
          </button>
          <button
            type="button"
            className="mobile-header-create-btn"
            onClick={() => navigate("/home/sponsor/create_sponsor")}
            disabled={!permissions.can_add}
          >
            + Create
          </button>
        </div>
      )}
    >
      <section className="sponsor-page">
        <section className={isMobileDetailOpen ? "sponsor-left panel mobile-hidden" : "sponsor-left panel"}>
          <div className="title-row">
            <h3>All Sponsors</h3>
            <span className="badge">{isLoading ? "..." : summary.total}</span>
          </div>

          <div className="chip-row">
            <button className={typeTab === "my" ? "chip active" : "chip"} onClick={() => setTypeTab("my")} type="button">
              My <span>{isLoading ? "..." : summary.my}</span>
            </button>
            <button className={typeTab === "others" ? "chip active" : "chip"} onClick={() => setTypeTab("others")} type="button">
              Others <span>{isLoading ? "..." : summary.others}</span>
            </button>
          </div>

          <p className="label">Status</p>
          <div className="chip-row">
            <button className={statusTab === "all" ? "chip active" : "chip"} onClick={() => setStatusTab("all")} type="button">
              All <span>{isLoading ? "..." : typeSummary.total}</span>
            </button>
            <button className={statusTab === "active" ? "chip active" : "chip"} onClick={() => setStatusTab("active")} type="button">
              Active <span>{isLoading ? "..." : typeSummary.active}</span>
            </button>
            <button className={statusTab === "inactive" ? "chip active" : "chip"} onClick={() => setStatusTab("inactive")} type="button">
              Inactive <span>{isLoading ? "..." : typeSummary.inactive}</span>
            </button>
          </div>

          <input
            className="search-input"
            placeholder="Search sponsor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <button
            type="button"
            className="create-btn wide"
            onClick={() => navigate("/home/sponsor/create_sponsor")}
            disabled={!permissions.can_add}
          >
            + Create New Sponsor
          </button>

          <label className="label">Sort By</label>
          <select className="sort-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="name-asc">Name A-Z</option>
            <option value="name-desc">Name Z-A</option>
            <option value="start-date">Start Date</option>
            <option value="end-date">End Date</option>
          </select>

          <div className="sponsor-list">
            {isLoading && !rows.length ? (
              Array.from({ length: 3 }).map((_, index) => (
                <div key={index} className="sponsor-item sponsor-item-skeleton" aria-hidden="true">
                  <div className="sponsor-skeleton-thumb" />
                  <div className="sponsor-skeleton-copy">
                    <span />
                    <span />
                  </div>
                </div>
              ))
            ) : (
              pageRows.map((item) => (
              <button
                key={item.id}
                type="button"
                className={selected?.id === item.id ? "sponsor-item active" : "sponsor-item"}
                onClick={() => handleSponsorSelect(item.id)}
              >
                <span className={item.is_my ? "sponsor-item-tag my" : "sponsor-item-tag others"}>
                  {item.is_my ? "My" : "Setu"}
                </span>
                <img
                  src={item.photo_url || "https://placehold.co/56x56?text=S"}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                />
                <div>
                  <strong>{item.name || "Sponsor"}</strong>
                  <p>{item.company_name || "-"}</p>
                </div>
              </button>
              ))
            )}
          </div>
          <div className="pagination-row">
            <button
              type="button"
              className="pagination-btn"
              onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
            >
              Prev
            </button>
            <span className="pagination-text">
              Page {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              className="pagination-btn"
              onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
              disabled={currentPage === totalPages}
            >
              Next
            </button>
          </div>
        </section>

        <section className={isMobileDetailOpen ? "sponsor-right panel mobile-detail-open" : "sponsor-right panel"}>
          <div className="preview-head">
            <div>
              <h3>Public Facing Card Preview</h3>
            </div>
            {selected ? (
              <div className="flash-controls-inline">
                <span className="sponsor-owner-label">{selected.is_my ? "My Sponsor" : "Setu Sponsor"}</span>
                <label className="flash-control-group inline">
                  <select
                    className="flash-select"
                    value={selected.flash_status === "active" ? "active" : "inactive"}
                    onChange={(e) => handleFlashStatusChange(selected, e.target.value)}
                    disabled={Boolean(actionBusy) || !permissions.can_edit}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="flash-remove-btn"
                  onClick={() => handleFlashRemove(selected)}
                  disabled={Boolean(actionBusy) || !permissions.can_delete}
                >
                  {actionBusy === `remove-${selected.id}`
                    ? "Removing..."
                    : selected.is_my
                      ? "Remove"
                      : "Remove from my list"}
                </button>
              </div>
            ) : null}
          </div>
          {pageError && !isDetailsOpen && !isLaunchOpen ? (
            <p className="form-error sponsor-inline-error">{pageError}</p>
          ) : null}
          {selected ? (
            <>
              <article className="preview-card">
                <p className="preview-badge">{selected.badge_label || "OFFICIAL SPONSOR"}</p>
                <div className="preview-main">
                  <img
                    src={selected.photo_url || "https://placehold.co/96x96?text=S"}
                    alt={selected.name}
                    loading="lazy"
                    decoding="async"
                  />
                  <div>
                    <h4>{selected.company_name || selected.name || "Sponsor"}</h4>
                    <h5>{selected.name || "-"}</h5>
                    <p>{selected.position || "Project Manager"}</p>
                    <p>{selected.about || "Sponsor description will appear here."}</p>
                  </div>
                </div>
                <div className="preview-tags">
                  <span>{selected.contactnumber1 || "Number unavailable"}</span>
                  <span>{formatPreviewTag("WhatsApp", selected.whatsapp_no, "WhatsApp unavailable")}</span>
                </div>
              </article>
              <article className="sponsor-inline-details">
                <div className="sponsor-inline-details-head">
                  <h3>Sponsor Details</h3>
                  <div className="sponsor-inline-details-actions">
                    <button
                      type="button"
                      className="preview-secondary-btn"
                      onClick={() => {
                        setPageError("");
                        setIsDetailsOpen(true);
                      }}
                    >
                      <Eye size={16} />
                      View Details
                    </button>
                    {selected.is_my ? (
                      <button
                        type="button"
                        className="edit-btn"
                        onClick={() => navigate("/home/sponsor/create_sponsor", { state: { sponsor: selected } })}
                        disabled={!permissions.can_edit}
                      >
                        <Pencil size={16} />
                        Edit Details
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="sponsor-inline-details-grid">
                  <div className="sponsor-inline-detail-box">
                    <span>Company</span>
                    <strong>{selected.company_name || "-"}</strong>
                  </div>
                  <div className="sponsor-inline-detail-box">
                    <span>Role / Position</span>
                    <strong>{selected.position || "-"}</strong>
                  </div>
                  <div className="sponsor-inline-detail-box">
                    <span>Contact Number 1</span>
                    <strong>{selected.contactnumber1 || "-"}</strong>
                  </div>
                  <div className="sponsor-inline-detail-box">
                    <span>Email ID 1</span>
                    <strong>{selected.email_id1 || "-"}</strong>
                  </div>
                  <div className="sponsor-inline-detail-box">
                    <span>Start Date</span>
                    <strong>{selected.start_date || "-"}</strong>
                  </div>
                  <div className="sponsor-inline-detail-box">
                    <span>End Date</span>
                    <strong>{selected.end_date || "-"}</strong>
                  </div>
                </div>
              </article>
            </>
          ) : (
            <div className="empty-sponsor-state">
              <span aria-hidden="true">🗂️</span>
              <p>No sponsor found.</p>
            </div>
          )}
        </section>
      </section>
      {isDetailsOpen && selected ? (
        <div className="sponsor-modal-overlay" onClick={() => setIsDetailsOpen(false)}>
          <div className="sponsor-modal-card" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="sponsor-modal-close" onClick={() => setIsDetailsOpen(false)}>
              <X size={18} />
            </button>
            <div className="sponsor-modal-header">
              <h3>{selected.name || "Sponsor"}</h3>
              <p>{selected.company_name || "-"}</p>
            </div>
            <div className="sponsor-modal-body">
              <img
                className="sponsor-modal-photo"
                src={selected.photo_url || "https://placehold.co/96x96?text=S"}
                alt={selected.name}
              />
              <div className="sponsor-modal-info">
                <p><strong>Position:</strong> {selected.position || "-"}</p>
                <p><strong>Contact Number 1:</strong> {selected.contactnumber1 || "-"}</p>
                <p><strong>WhatsApp:</strong> {selected.whatsapp_no || "-"}</p>
                <p><strong>Email ID 1:</strong> {selected.email_id1 || "-"}</p>
                <p><strong>Badge:</strong> {selected.badge_label || "OFFICIAL SPONSOR"}</p>
                <p><strong>Status:</strong> {selected.flash_status || "inactive"}</p>
                <p><strong>Start Date:</strong> {selected.start_date || "-"}</p>
                <p><strong>End Date:</strong> {selected.end_date || "-"}</p>
                <p><strong>Duration:</strong> {selected.duration_seconds || 5} sec</p>
                <p><strong>Priority:</strong> {selected.flash_priority ?? "-"}</p>
              </div>
            </div>
            <div className="sponsor-modal-actions">
              <button
                type="button"
                className="preview-secondary-btn launch-btn"
                onClick={() => {
                  setLaunchError("");
                  setLaunchForm(createLaunchForm(selected));
                  setIsLaunchOpen(true);
                }}
              >
                {selected.is_my
                  ? isSponsorLaunched(selected)
                    ? "Edit Launching"
                    : "Add Launch"
                  : isSponsorLaunched(selected)
                    ? "Edit Launch"
                    : "Launch Advertisement"}
              </button>
              {selected.is_my ? (
                <button
                  type="button"
                  className="edit-btn"
                  onClick={() => navigate("/home/sponsor/create_sponsor", { state: { sponsor: selected } })}
                  disabled={!permissions.can_edit}
                >
                  Edit Details
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      {isLaunchOpen && selected ? (
        <div className="sponsor-modal-overlay" onClick={() => setIsLaunchOpen(false)}>
          <div className="sponsor-modal-card launch-modal-card" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="sponsor-modal-close" onClick={() => setIsLaunchOpen(false)}>
              <X size={18} />
            </button>
            <div className="sponsor-modal-header">
              <h3>Activate Sponsor</h3>
              <p>Set schedule, duration, and priority.</p>
            </div>
            {launchError ? <p className="form-error sponsor-inline-error">{launchError}</p> : null}
            <div className="launch-form-grid">
              <label>
                <span>Start Date</span>
                <div
                  className="date-input-wrap"
                  role="button"
                  tabIndex={0}
                  onClick={() => openDatePicker(startDateRef)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDatePicker(startDateRef);
                    }
                  }}
                >
                  <input
                    ref={startDateRef}
                    type="date"
                    value={launchForm.start_date}
                    onChange={(e) => setLaunchForm((prev) => ({ ...prev, start_date: e.target.value }))}
                    onFocus={() => openDatePicker(startDateRef)}
                  />
                </div>
              </label>
              <label>
                <span>End Date</span>
                <div
                  className="date-input-wrap"
                  role="button"
                  tabIndex={0}
                  onClick={() => openDatePicker(endDateRef)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDatePicker(endDateRef);
                    }
                  }}
                >
                  <input
                    ref={endDateRef}
                    type="date"
                    value={launchForm.end_date}
                    onChange={(e) => setLaunchForm((prev) => ({ ...prev, end_date: e.target.value }))}
                    onFocus={() => openDatePicker(endDateRef)}
                  />
                </div>
              </label>
              <label>
                <span>Duration (sec)</span>
                <input
                  type="number"
                  min="1"
                  value={launchForm.duration_seconds}
                  onChange={(e) => setLaunchForm((prev) => ({ ...prev, duration_seconds: e.target.value }))}
                />
              </label>
              <label>
                <span>Priority</span>
                <input
                  type="number"
                  min="0"
                  value={launchForm.priority}
                  onChange={(e) => setLaunchForm((prev) => ({ ...prev, priority: e.target.value }))}
                />
              </label>
            </div>
            <p className="launch-helper-text">
              Add both start and end dates to activate the sponsor. Leave dates blank to save it as inactive.
            </p>
            <div className="sponsor-modal-actions">
              <button type="button" className="soft-btn" onClick={() => setIsLaunchOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="edit-btn"
                onClick={handleLaunchSave}
                disabled={actionBusy === `launch-${selected.id}`}
              >
                {actionBusy === `launch-${selected.id}` ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </PageShell>
  );
}

export default SponsorPage;
