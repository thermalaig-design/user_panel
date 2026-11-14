import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, FileText, Download, Mail, Calendar, Check, ChevronDown, Menu, LoaderCircle, Lock, Pencil, Phone, Plus, Search, SlidersHorizontal, Trash2, User, MapPin, ShieldCheck, Users, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import PageLoader from "../../components/common/PageLoader";
import { createMemberFull, deleteRegisteredMember, fetchMemberDetail, fetchMembersPage, fetchMembersPageFacets, registerExistingMember, searchMembersByMobile, updateMemberProfile, updateRegisteredMember } from "../../services/membersService";
import { fetchTrustPanelDetails } from "../../services/trustService";
import { downloadAppDownloadsCsv, fetchAppDownloadsSummary } from "../../services/dashboardService";
import "./MemberDetailsPage.css";

const GENDER_OPTIONS = ["Male", "Female", "Other"];
const BLOOD_GROUP_OPTIONS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const MARITAL_STATUS_OPTIONS = ["Single", "Married", "Divorced", "Widowed"];
const CHILD_COUNT_OPTIONS = Array.from({ length: 10 }, (_, index) => String(index + 1));
const COUNTRY_OPTIONS = [
  "India", "Afghanistan", "Albania", "Algeria", "Argentina", "Armenia", "Australia", "Austria",
  "Bangladesh", "Belgium", "Bhutan", "Bolivia", "Brazil", "Bulgaria", "Cambodia", "Canada",
  "Chile", "China", "Colombia", "Croatia", "Cuba", "Czech Republic", "Denmark", "Ecuador",
  "Egypt", "Ethiopia", "Finland", "France", "Germany", "Ghana", "Greece", "Hungary",
  "Iceland", "Indonesia", "Iran", "Iraq", "Ireland", "Israel", "Italy", "Japan",
  "Jordan", "Kenya", "Kuwait", "Laos", "Lebanon", "Malaysia", "Mexico", "Morocco",
  "Nepal", "Netherlands", "New Zealand", "Nigeria", "Norway", "Oman", "Pakistan", "Peru",
  "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia", "Saudi Arabia", "Singapore",
  "South Africa", "South Korea", "Spain", "Sri Lanka", "Sweden", "Switzerland", "Thailand", "Turkey",
  "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom", "United States", "Vietnam", "Yemen", "Zimbabwe"
];

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    const trustIdFallback = String(localStorage.getItem("trustId") || "").trim();
    if (!raw) return { id: trustIdFallback, name: "" };
    const trust = JSON.parse(raw);
    return {
      id: trust?.id || trustIdFallback || "",
      name: trust?.name || "",
      subscription_type: trust?.subscription_type || trust?.subscriptionType || null
    };
  } catch {
    return { id: String(localStorage.getItem("trustId") || "").trim(), name: "", subscription_type: null };
  }
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function getInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "M";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

function FilterSelect({ label, value, onChange, options }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("touchstart", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("touchstart", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const selected = options.find((o) => o.value === value) || options[0];
  return (
    <div className="md2-fs" ref={rootRef}>
      <span>{label}</span>
      <button type="button" className={open ? "md2-fs-btn open" : "md2-fs-btn"} onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}>
        <em>{selected?.label}</em>
        <ChevronDown size={14} />
      </button>
      {open ? (
        <ul className="md2-fs-panel" role="listbox">
          {options.map((o) => (
            <li key={o.value}>
              <button type="button" role="option" aria-selected={o.value === value} className={o.value === value ? "active" : ""} onClick={() => { onChange(o.value); setOpen(false); }}>
                {o.label}
                {o.value === value ? <Check size={13} /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function MemberCard({ item, active, pressed, onClick }) {
  const inactive = item.is_active === false;
  const sub = [item.member_role || "Member", item.mobile ? `+91 ${item.mobile}` : item.membership_no].filter(Boolean).join(" · ");
  return (
    <button type="button" className={`member-details-card${active ? " active" : ""}${pressed ? " pressed" : ""}`} onClick={onClick}>
      <div className="member-details-avatar">{getInitials(item.name)}</div>
      <div className="member-details-card-copy">
        <strong>{item.name || "Unnamed Member"}</strong>
        <span>{sub}</span>
      </div>
      <em className={inactive ? "md2-pill warn" : "md2-pill ok"}>{inactive ? "Inactive" : "Active"}</em>
      <ChevronRight size={16} className="md2-chev" />
    </button>
  );
}

function PremiumFeatureModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div className="member-details-premium-overlay" role="presentation" onClick={onClose}>
      <div
        className="member-details-premium-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="member-details-premium-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="member-details-premium-close" onClick={onClose} aria-label="Close premium feature modal">
          <X size={18} />
        </button>
        <div className="member-details-premium-icon">
          <Lock size={24} />
        </div>
        <h3 id="member-details-premium-title">This is a premium feature</h3>
        <p>More member details are available with a premium subscription.</p>
        <button type="button" className="member-details-premium-buy-btn">Buy Subscription</button>
      </div>
    </div>
  );
}

function DetailBox({ label, value, icon: Icon }) {
  return (
    <div className="member-details-box">
      <span>{label}</span>
      <strong>
        {Icon ? <Icon size={14} /> : null}
        {value || "-"}
      </strong>
    </div>
  );
}

function DetailInputBox({ label, value, onChange, type = "text", disabled = false, required = false, prefix = "" }) {
  const inputRef = useRef(null);
  const openDatePicker = (input) => {
    if (!input) return;
    if (typeof input.showPicker === "function") {
      input.showPicker();
      return;
    }
    input.focus?.();
  };
  return (
    <label
      className="member-details-box member-details-input-box"
      onMouseDown={(event) => {
        if (type !== "date") return;
        event.preventDefault();
        openDatePicker(inputRef.current);
      }}
    >
      <span>{label}</span>
      {prefix ? <span className="md2-prefix">{prefix}</span> : null}
      <input
        ref={inputRef}
        type={type}
        value={value || ""}
        disabled={disabled}
        required={required}
        aria-required={required ? "true" : undefined}
        onClick={(event) => {
          if (type !== "date") return;
          openDatePicker(event.currentTarget);
        }}
        onFocus={(event) => {
          if (type !== "date") return;
          openDatePicker(event.currentTarget);
        }}
        onChange={(event) => onChange?.(event.target.value)}
      />
    </label>
  );
}

function GenderRadioGroup({ value, onChange, disabled = false }) {
  return (
    <div className="member-details-box member-details-input-box member-details-radio-box">
      <span>Gender</span>
      <div className="member-details-radio-group" role="radiogroup" aria-label="Gender">
        {GENDER_OPTIONS.map((option) => (
          <label
            key={option}
            className={value === option ? "member-details-radio-option active" : "member-details-radio-option"}
          >
            <input
              type="radio"
              name="gender"
              value={option}
              checked={value === option}
              disabled={disabled}
              onChange={() => onChange?.(option)}
            />
            <span>{option}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function CustomSelectBox({ label, value, onChange, options = [], placeholder = "Select", disabled = false, extraOption = null }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    function handleOutside(event) {
      if (rootRef.current && !rootRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const normalizedOptions = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option
  );
  const selectedOption = normalizedOptions.find((option) => option.value === value);

  return (
    <div
      ref={rootRef}
      className={
        disabled
          ? "member-details-box member-details-input-box member-details-custom-select disabled"
          : "member-details-box member-details-input-box member-details-custom-select"
      }
    >
      <span>{label}</span>
      <button
        type="button"
        className={open ? "member-details-custom-select-trigger open" : "member-details-custom-select-trigger"}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className={selectedOption ? "" : "member-details-custom-select-placeholder"}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown size={16} className="member-details-custom-select-chevron" />
      </button>

      {open ? (
        <ul className="member-details-custom-select-panel" role="listbox">
          {normalizedOptions.map((option) => (
            <li key={option.value}>
              <button
                type="button"
                role="option"
                aria-selected={option.value === value}
                className={option.value === value ? "active" : ""}
                onClick={() => {
                  onChange?.(option.value);
                  setOpen(false);
                }}
              >
                {option.label}
              </button>
            </li>
          ))}
          {extraOption ? (
            <li>
              <button
                type="button"
                className="member-details-custom-select-extra"
                onClick={() => {
                  extraOption.onClick?.();
                  setOpen(false);
                }}
              >
                {extraOption.label}
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function SelectInputBox({ label, value, onChange, options = [], disabled = false }) {
  return (
    <CustomSelectBox
      label={label}
      value={value}
      onChange={onChange}
      options={options}
      disabled={disabled}
    />
  );
}

function sanitizePhoneValue(value) {
  return String(value || "").replace(/\D+/g, "").slice(0, 10);
}

function PhoneInputBox({ label, value, onChange, disabled = false }) {
  return (
    <DetailInputBox
      label={label}
      value={value}
      disabled={disabled}
      prefix="+91"
      onChange={(nextValue) => onChange?.(sanitizePhoneValue(nextValue))}
    />
  );
}

function PhotoUploadBox({ value, onChange, disabled = false }) {
  return (
    <label className="member-details-photo-upload">
      <input
        type="file"
        accept="image/*"
        disabled={disabled}
        onChange={(event) => onChange?.(event.target.files?.[0] || null)}
      />
      <div className="member-details-photo-upload-copy">
        <strong>Upload Photo</strong>
        <span>{value ? "Replace existing photo" : "Choose a profile photo for this member"}</span>
      </div>
    </label>
  );
}

function isStrictTenDigitNumber(value) {
  return /^\d{10}$/.test(String(value || "").trim());
}

function RoleSelectBox({ value, onChange, onCreateNewRole, roleOptions = [] }) {
  return (
    <CustomSelectBox
      label="Role"
      value={value}
      onChange={onChange}
      options={roleOptions}
      placeholder="Select role"
      extraOption={{ label: "+ Create New Role", onClick: onCreateNewRole }}
    />
  );
}

function DetailSection({ title, subtitle, children, className = "" }) {
  return (
    <section className={className ? `member-details-section ${className}` : "member-details-section"}>
      <div className="member-details-section-head">
        <div>
          <h4>{title}</h4>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
      </div>
      <div className="member-details-grid">{children}</div>
    </section>
  );
}

const MEMBERS_PAGE_SIZE = 50;
const MEMBERS_SEARCH_DEBOUNCE_MS = 400;
const EMPTY_FACETS = { counts: { all: 0, my: 0, others: 0, active: 0, inactive: 0 }, roles: [] };

function isAbortError(error) {
  return error?.name === "AbortError";
}

function buildEditState(item = {}) {
  return {
    membership_no: item.membership_no || "",
    member_role: item.member_role || "",
    joined_date: item.joined_date || "",
    is_active: item.is_active !== false,
    name: item.name || "",
    mobile: item.mobile || "",
    email: item.email || "",
    home_address: item.home_address || "",
    office_address: item.office_address || "",
    company_name: item.company_name || "",
    resident_landline: item.resident_landline || "",
    office_landline: item.office_landline || "",
    gender: item.gender || "",
    marital_status: item.marital_status || "",
    dob: item.dob || "",
    blood_group: item.blood_group || "",
    nationality: item.nationality || "",
    aadhaar_id: item.aadhaar_id || "",
    whatsapp: item.whatsapp || "",
    instagram: item.instagram || "",
    linkedin: item.linkedin || "",
    facebook: item.facebook || "",
    twitter: item.twitter || "",
    emergency_name: item.emergency_name || "",
    emergency_number: item.emergency_number || "",
    spouse_name: item.spouse_name || "",
    spouse_contact: item.spouse_contact || "",
    no_of_children: item.no_of_children ?? "",
    profile_photo_url: item.profile_photo_url || ""
  };
}

function MemberDetailsPage() {
  const navigate = useNavigate();
  const trust = useMemo(() => getSelectedTrust(), []);
  const [downloadCounts, setDownloadCounts] = useState({ downloaded: null, notDownloaded: null });

  useEffect(() => {
    if (!trust.id) return undefined;
    let active = true;
    fetchAppDownloadsSummary(trust.id)
      .then((payload) => {
        if (!active) return;
        setDownloadCounts({
          downloaded: Number(payload?.data?.downloaded_count || 0),
          notDownloaded: Number(payload?.data?.not_downloaded_count || 0)
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [trust.id]);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [facets, setFacets] = useState(EMPTY_FACETS);
  const [listReloadToken, setListReloadToken] = useState(0);
  const [memberScope, setMemberScope] = useState("all");
  const [sortBy, setSortBy] = useState("name_asc");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState({ key: "", data: null, error: "" });
  const [detailReloadToken, setDetailReloadToken] = useState(0);
  const focusMemberIdRef = useRef("");
  const [editMode, setEditMode] = useState(false);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [subscriptionType, setSubscriptionType] = useState(() => trust.subscription_type || null);
  const [premiumModalOpen, setPremiumModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [photoPreview, setPhotoPreview] = useState("");
  const [roleInputMode, setRoleInputMode] = useState("existing");
  const [customRole, setCustomRole] = useState("");
  const [addMode, setAddMode] = useState(false);
  const [addStage, setAddStage] = useState("mobile-search");
  const [addSaving, setAddSaving] = useState(false);
  const [addForm, setAddForm] = useState(() => buildEditState({}));
  const [addPhotoPreview, setAddPhotoPreview] = useState("");
  const [addRoleInputMode, setAddRoleInputMode] = useState("existing");
  const [addCustomRole, setAddCustomRole] = useState("");
  const [addMobileSearch, setAddMobileSearch] = useState("");
  const [addMobileSearchLoading, setAddMobileSearchLoading] = useState(false);
  const [addMobileSearchRequested, setAddMobileSearchRequested] = useState(false);
  const [addMobileSearchResults, setAddMobileSearchResults] = useState([]);
  const [addSelectedCandidate, setAddSelectedCandidate] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isMobileView, setIsMobileView] = useState(false);
  const [isMobileDetailOpen, setIsMobileDetailOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [pressedKey, setPressedKey] = useState("");
  const detailScrollTimerRef = useRef(null);
  const resolveMemberTrustId = (item = {}) => String(item.member_trust_id || "").trim();
  const isPremiumSubscription = String(subscriptionType || "").trim().toLowerCase() === "premium";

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
  const showSelectedFullDetails = isPremiumSubscription && (showMoreDetails || editMode);

  useEffect(() => {
    let active = true;
    if (!trust.id) return undefined;

    fetchTrustPanelDetails(trust.id)
      .then((trustDetails) => {
        if (active) setSubscriptionType(trustDetails?.subscription_type ?? null);
      })
      .catch(() => {
        if (active) setSubscriptionType(null);
      });

    return () => {
      active = false;
    };
  }, [trust.id]);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 640px)");
    const syncMobileView = () => {
      setIsMobileView(mediaQuery.matches);
      if (!mediaQuery.matches) {
        setIsMobileDetailOpen(false);
      }
    };

    syncMobileView();
    mediaQuery.addEventListener("change", syncMobileView);
    return () => mediaQuery.removeEventListener("change", syncMobileView);
  }, []);

  useEffect(() => {
    return () => {
      if (detailScrollTimerRef.current) {
        window.clearTimeout(detailScrollTimerRef.current);
      }
    };
  }, []);

  const memberKeyOf = (item = {}) => String(item.member_id || item.reg_id || "");

  // Search is debounced and always runs across the whole trust (all scopes), as before.
  useEffect(() => {
    if (searchInput === search) return undefined;
    const timer = window.setTimeout(() => {
      setSearch(searchInput);
      setCurrentPage(1);
    }, MEMBERS_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, search]);
  const effectiveScope = search.trim() ? "all" : memberScope;

  // One page of lightweight rows from the backend; every filter/sort/search is applied server-side.
  useEffect(() => {
    if (!trust.id) {
      setLoading(false);
      setError("No trust selected.");
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchMembersPage({
      trustId: trust.id,
      limit: MEMBERS_PAGE_SIZE,
      offset: (currentPage - 1) * MEMBERS_PAGE_SIZE,
      search,
      role: roleFilter,
      status: statusFilter,
      scope: effectiveScope,
      sortBy,
      signal: controller.signal
    })
      .then(({ items: nextItems, meta }) => {
        if (controller.signal.aborted) return;
        const pages = Math.max(1, Number(meta.totalPages) || 1);
        if (currentPage > pages) {
          // Page no longer exists (e.g. last row deleted): step back, which refetches.
          setCurrentPage(pages);
          return;
        }
        const focusId = focusMemberIdRef.current;
        focusMemberIdRef.current = "";
        setItems(nextItems);
        setTotalPages(pages);
        setSelectedId((prev) => {
          if (focusId && nextItems.some((item) => memberKeyOf(item) === focusId)) return focusId;
          if (prev && nextItems.some((item) => memberKeyOf(item) === String(prev))) return prev;
          return nextItems[0] ? memberKeyOf(nextItems[0]) : "";
        });
        setLoading(false);
      })
      .catch((fetchError) => {
        if (isAbortError(fetchError) || controller.signal.aborted) return;
        const rawMessage = String(fetchError?.message || "Unable to load member details.");
        const safeMessage = /<[^>]+>/.test(rawMessage) || rawMessage.includes("Request-URI Too Large")
          ? "Member details could not be loaded right now."
          : rawMessage;
        setItems([]);
        setSelectedId("");
        setTotalPages(1);
        setError(safeMessage);
        setLoading(false);
      });
    return () => controller.abort();
  }, [trust.id, currentPage, search, roleFilter, statusFilter, effectiveScope, sortBy, listReloadToken]);

  // Trust-wide counts and role options (independent of the current filters).
  useEffect(() => {
    if (!trust.id) return undefined;
    const controller = new AbortController();
    fetchMembersPageFacets(trust.id, { signal: controller.signal })
      .then((nextFacets) => {
        if (!controller.signal.aborted) setFacets(nextFacets);
      })
      .catch((facetsError) => {
        if (isAbortError(facetsError)) return;
        if (import.meta.env?.MODE !== "production") console.warn("[MemberDetailsPage] facets failed", facetsError);
      });
    return () => controller.abort();
  }, [trust.id, listReloadToken]);

  const selectedBase = useMemo(
    () => items.find((item) => memberKeyOf(item) === String(selectedId || "")) || items[0] || null,
    [items, selectedId]
  );
  const selectedKey = selectedBase ? memberKeyOf(selectedBase) : "";
  const selectedRegId = selectedBase?.reg_id || "";
  const selectedMemberId = selectedBase?.member_id || "";

  // Full details are fetched only for the member that is currently selected.
  useEffect(() => {
    if (!selectedKey) return undefined;
    const controller = new AbortController();
    fetchMemberDetail({ regId: selectedRegId, memberId: selectedMemberId, trustId: trust.id, signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setDetail({ key: selectedKey, data, error: "" });
      })
      .catch((detailFetchError) => {
        if (isAbortError(detailFetchError) || controller.signal.aborted) return;
        setDetail({ key: selectedKey, data: null, error: detailFetchError?.message || "Unable to load member details." });
      });
    return () => controller.abort();
  }, [selectedKey, selectedRegId, selectedMemberId, trust.id, detailReloadToken]);

  const detailMatches = detail.key === selectedKey;
  const detailLoading = Boolean(selectedBase) && (!detailMatches || (!detail.data && !detail.error));
  const detailError = detailMatches ? detail.error : "";
  const selected = useMemo(
    () => (selectedBase ? { ...selectedBase, ...(detailMatches && detail.data ? detail.data : {}) } : null),
    [selectedBase, detail, detailMatches]
  );
  const refreshMembers = () => setListReloadToken((token) => token + 1);
  const showMobileListView = !isMobileView || (!addMode && !isMobileDetailOpen);
  const showMobileDetailView = !isMobileView || addMode || isMobileDetailOpen;
  const isMyMember = selected
    ? selected.is_my === true ||
      String(selected.member_type || "").trim().toLowerCase() === "my" ||
      resolveMemberTrustId(selected) === String(trust.id || "")
    : false;
  const roleOptions = facets.roles;
  const roleKey = roleOptions.map((item) => item.role).join("\u0001");
  const roleSelectOptions = useMemo(() => (roleKey ? roleKey.split("\u0001") : []), [roleKey]);
  const statusCounts = facets.counts;
  const scrollToTop = () => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const openMobileDetail = (memberId) => {
    setAddMode(false);
    setSelectedId(memberId);
    if (!isMobileView) return;
    setIsMobileDetailOpen(true);
    if (detailScrollTimerRef.current) {
      window.clearTimeout(detailScrollTimerRef.current);
    }
    detailScrollTimerRef.current = window.setTimeout(scrollToTop, 0);
  };
  const closeMobileDetail = () => {
    setIsMobileDetailOpen(false);
    if (detailScrollTimerRef.current) {
      window.clearTimeout(detailScrollTimerRef.current);
    }
    detailScrollTimerRef.current = window.setTimeout(scrollToTop, 0);
  };

  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setShowMoreDetails(false);
  }, [selectedId]);

  useEffect(() => {
    setShowDeleteConfirm(false);
    if (!selected) {
      setEditMode(false);
      setEditForm({});
      setPhotoPreview("");
      setRoleInputMode("existing");
      setCustomRole("");
      return;
    }
    // The edit form is seeded from the full details, so wait until they have loaded.
    if (detailLoading) {
      setEditMode(false);
      return;
    }
    setEditForm(buildEditState(selected));
    setPhotoPreview(selected.profile_photo_url || "");
    const currentRole = String(selected.member_role || "").trim();
    setRoleInputMode(currentRole && !roleSelectOptions.includes(currentRole) ? "custom" : "existing");
    setCustomRole(currentRole && !roleSelectOptions.includes(currentRole) ? currentRole : "");
    setEditMode(false);
  }, [selected?.member_id, selected?.reg_id, roleSelectOptions, detailLoading]);

  const editDirty = Boolean(selected) && editMode && (
    JSON.stringify(editForm) !== JSON.stringify(buildEditState(selected)) ||
    (roleInputMode === "custom" && customRole.trim() !== String(selected.member_role || "").trim())
  );

  function handleMoreDetailsClick() {
    if (!isPremiumSubscription) {
      setPremiumModalOpen(true);
      return;
    }
    setShowMoreDetails((value) => !value);
  }

  function renderMoreDetailsButton() {
    const canHideDetails = isPremiumSubscription && showMoreDetails;
    return (
      <button type="button" className="member-details-edit-btn secondary" onClick={handleMoreDetailsClick}>
        {!canHideDetails && !isPremiumSubscription ? <Lock size={15} /> : null}
        {canHideDetails ? "Hide Details" : "More Details"}
      </button>
    );
  }

  function renderAddRoleField() {
    return addRoleInputMode === "custom" ? (
      <DetailInputBox label="Role" value={addCustomRole} onChange={(value) => setAddCustomRole(value)} />
    ) : (
      <RoleSelectBox
        value={addForm.member_role}
        onChange={(value) => setAddForm((current) => ({ ...current, member_role: value }))}
        onCreateNewRole={() => {
          setAddRoleInputMode("custom");
          setAddCustomRole("");
          setAddForm((current) => ({ ...current, member_role: "" }));
        }}
        roleOptions={roleSelectOptions}
      />
    );
  }

  function renderEditRoleField() {
    return roleInputMode === "custom" ? (
      <DetailInputBox
        label="Role"
        value={customRole}
        onChange={(value) => setCustomRole(value)}
      />
    ) : (
      <RoleSelectBox
        value={editForm.member_role}
        onChange={(value) => setEditForm((current) => ({ ...current, member_role: value }))}
        onCreateNewRole={() => {
          setRoleInputMode("custom");
          setCustomRole("");
          setEditForm((current) => ({ ...current, member_role: "" }));
        }}
        roleOptions={roleSelectOptions}
      />
    );
  }

  function renderAddStatusField() {
    return (
      <CustomSelectBox
        label="Profile Status"
        value={addForm.is_active ? "active" : "inactive"}
        onChange={(value) => setAddForm((current) => ({ ...current, is_active: value === "active" }))}
        options={[
          { value: "active", label: "Active" },
          { value: "inactive", label: "Inactive" }
        ]}
      />
    );
  }

  function renderEditStatusField() {
    const active = Boolean(editForm.is_active);
    return (
      <div className="member-details-box member-details-input-box md2-seg-box">
        <span>Profile status</span>
        <div className="md2-seg" role="radiogroup" aria-label="Profile status">
          <button type="button" role="radio" aria-checked={active} className={active ? "on active" : ""} onClick={() => setEditForm((c) => ({ ...c, is_active: true }))}><i />Active</button>
          <button type="button" role="radio" aria-checked={!active} className={!active ? "on inactive" : ""} onClick={() => setEditForm((c) => ({ ...c, is_active: false }))}><i />Inactive</button>
        </div>
        <small>{active ? "Member can log in and use the app" : "Member cannot log in until reactivated"}</small>
      </div>
    );
  }

  async function handleSave() {
    if (!selected) return;

    if (isMyMember) {
      const phoneFields = [
        { key: "mobile", label: "Mobile" },
        { key: "resident_landline", label: "Resident Landline" },
        { key: "office_landline", label: "Office Landline" },
        { key: "whatsapp", label: "WhatsApp" },
        { key: "emergency_number", label: "Emergency Number" }
      ];
      const invalidPhoneField = phoneFields.find(({ key }) => String(editForm[key] || "").trim() && !isStrictTenDigitNumber(editForm[key]));
      if (invalidPhoneField) {
        setError(`${invalidPhoneField.label} must be exactly 10 digits.`);
        if (import.meta.env?.MODE !== "production") {
          console.warn("[MemberDetailsPage] validation failed", {
            selectedId,
            selectedName: selected?.name || "",
            invalidField: invalidPhoneField.label,
            value: editForm[invalidPhoneField.key]
          });
        }
        return;
      }
    }

    setSaving(true);
    try {
      const regId = selected.reg_id || "";
      const memberId = selected.member_id || "";
      const nextRole = roleInputMode === "custom" ? String(customRole || "").trim() : String(editForm.member_role || "").trim();
      const regPayload = {
        membership_number: editForm.membership_no,
        role: nextRole,
        joined_date: editForm.joined_date,
        is_active: editForm.is_active,
        userId: ""
      };
      if (import.meta.env?.MODE !== "production") {
        console.groupCollapsed("[MemberDetailsPage] save attempt");
        console.log("selected", {
          selectedId,
          selectedName: selected?.name || "",
          memberId,
          regId,
          isMyMember,
          roleInputMode,
          customRole
        });
        console.log("registration payload", regPayload);
        console.log("member payload", {
          name: editForm.name,
          mobile: editForm.mobile,
          email: editForm.email,
          address_home: editForm.home_address,
          address_office: editForm.office_address,
          company_name: editForm.company_name,
          resident_landline: editForm.resident_landline,
          office_landline: editForm.office_landline,
          gender: editForm.gender,
          marital_status: editForm.marital_status,
          date_of_birth: editForm.dob,
          blood_group: editForm.blood_group,
          nationality: editForm.nationality,
          aadhaar_id: editForm.aadhaar_id,
          whatsapp: editForm.whatsapp,
          instagram: editForm.instagram,
          linkedin: editForm.linkedin,
          facebook: editForm.facebook,
          twitter: editForm.twitter,
          emergency_contact_name: editForm.emergency_name,
          emergency_contact_number: editForm.emergency_number,
          spouse_name: editForm.spouse_name,
          spouse_contact: editForm.spouse_contact,
          no_of_children: editForm.no_of_children,
          profile_photo_url: editForm.profile_photo_url
        });
        console.groupEnd();
      }
      await updateRegisteredMember(regId, regPayload);
      if (import.meta.env?.MODE !== "production") {
        console.log("[MemberDetailsPage] registered member updated", { regId });
      }
      if (isMyMember && memberId) {
        const memberPayload = {
          name: editForm.name,
          mobile: editForm.mobile,
          email: editForm.email,
          address_home: editForm.home_address,
          address_office: editForm.office_address,
          company_name: editForm.company_name,
          resident_landline: editForm.resident_landline,
          office_landline: editForm.office_landline,
          gender: editForm.gender,
          marital_status: editForm.marital_status,
          date_of_birth: editForm.dob,
          blood_group: editForm.blood_group,
          nationality: editForm.nationality,
          aadhaar_id: editForm.aadhaar_id,
          whatsapp: editForm.whatsapp,
          instagram: editForm.instagram,
          linkedin: editForm.linkedin,
          facebook: editForm.facebook,
          twitter: editForm.twitter,
          emergency_contact_name: editForm.emergency_name,
          emergency_contact_number: editForm.emergency_number,
          spouse_name: editForm.spouse_name,
          spouse_contact: editForm.spouse_contact,
          no_of_children: editForm.no_of_children,
          profile_photo_url: editForm.profile_photo_url
        };
        if (import.meta.env?.MODE !== "production") {
          console.log("[MemberDetailsPage] updating member profile", { memberId, memberPayload });
        }
        const profileResult = await updateMemberProfile(memberId, memberPayload);
        if (import.meta.env?.MODE !== "production") {
          console.log("[MemberDetailsPage] member profile updated", {
            memberId,
            hasMember: Boolean(profileResult?.member),
            hasProfile: Boolean(profileResult?.profile),
            profileSnapshot: profileResult?.profile
              ? {
                  blood_group: profileResult.profile.blood_group || null,
                  profile_photo_url: profileResult.profile.profile_photo_url || null,
                  size: profileResult.profile.size ?? null
                }
              : null
          });
        }
      }
      const optimisticSelectedId = String(selected.member_id || selected.reg_id || "");
      const optimisticPatch = isMyMember
        ? {
            name: editForm.name,
            mobile: editForm.mobile,
            email: editForm.email,
            home_address: editForm.home_address,
            office_address: editForm.office_address,
            company_name: editForm.company_name,
            resident_landline: editForm.resident_landline,
            office_landline: editForm.office_landline,
            gender: editForm.gender,
            marital_status: editForm.marital_status,
            dob: editForm.dob,
            blood_group: editForm.blood_group,
            nationality: editForm.nationality,
            aadhaar_id: editForm.aadhaar_id,
            whatsapp: editForm.whatsapp,
            instagram: editForm.instagram,
            linkedin: editForm.linkedin,
            facebook: editForm.facebook,
            twitter: editForm.twitter,
            emergency_name: editForm.emergency_name,
            emergency_number: editForm.emergency_number,
            spouse_name: editForm.spouse_name,
            spouse_contact: editForm.spouse_contact,
            no_of_children: editForm.no_of_children,
            membership_no: editForm.membership_no,
            member_role: nextRole,
            joined_date: editForm.joined_date,
            is_active: editForm.is_active,
            profile_photo_url: editForm.profile_photo_url
          }
        : {
            membership_no: editForm.membership_no,
            member_role: nextRole,
            joined_date: editForm.joined_date,
            is_active: editForm.is_active
          };
      setItems((currentItems) =>
        currentItems.map((item) =>
          String(item.member_id || item.reg_id || "") === optimisticSelectedId
            ? { ...item, ...optimisticPatch }
            : item
        )
      );
      setDetail((current) =>
        current.key === optimisticSelectedId && current.data
          ? { ...current, data: { ...current.data, ...optimisticPatch } }
          : current
      );
      setEditMode(false);
      setError("");
      // Re-sync the page rows, trust-wide counts and this member's details from the backend.
      refreshMembers();
      setDetailReloadToken((token) => token + 1);
    } catch (saveError) {
      if (import.meta.env?.MODE !== "production") {
        console.error("[MemberDetailsPage] save failed", {
          selectedId,
          selectedName: selected?.name || "",
          isMyMember,
          regId: selected?.reg_id || "",
          memberId: selected?.member_id || "",
          message: saveError?.message || saveError
        });
      }
      setError(saveError.message || "Unable to save member details.");
    } finally {
      setSaving(false);
    }
  }

  function handlePhotoChange(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const nextValue = String(reader.result || "");
      setEditForm((current) => ({ ...current, profile_photo_url: nextValue }));
      setPhotoPreview(nextValue);
    };
    reader.readAsDataURL(file);
  }

  function handleRemovePhoto() {
    setEditForm((current) => ({ ...current, profile_photo_url: "" }));
    setPhotoPreview("");
  }

  function handleAddPhotoChange(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const nextValue = String(reader.result || "");
      setAddForm((current) => ({ ...current, profile_photo_url: nextValue }));
      setAddPhotoPreview(nextValue);
    };
    reader.readAsDataURL(file);
  }

  function handleRemoveAddPhoto() {
    setAddForm((current) => ({ ...current, profile_photo_url: "" }));
    setAddPhotoPreview("");
  }

  function handleStartAdd() {
    setEditMode(false);
    setIsMobileDetailOpen(false);
    setAddForm(buildEditState({}));
    setAddPhotoPreview("");
    setAddRoleInputMode("existing");
    setAddCustomRole("");
    setAddStage("mobile-search");
    setAddMobileSearch("");
    setAddMobileSearchLoading(false);
    setAddMobileSearchRequested(false);
    setAddMobileSearchResults([]);
    setAddSelectedCandidate(null);
    setError("");
    setAddMode(true);
  }

  function handleCancelAdd() {
    setAddMode(false);
    setIsMobileDetailOpen(false);
    setAddForm(buildEditState({}));
    setAddPhotoPreview("");
    setAddRoleInputMode("existing");
    setAddCustomRole("");
    setAddStage("mobile-search");
    setAddMobileSearch("");
    setAddMobileSearchLoading(false);
    setAddMobileSearchRequested(false);
    setAddMobileSearchResults([]);
    setAddSelectedCandidate(null);
  }

  async function handleSearchAddMobile() {
    const mobile = String(addMobileSearch || "").replace(/\D+/g, "").slice(0, 10);
    setAddMobileSearch(mobile);
    setAddMobileSearchRequested(true);
    if (mobile.length !== 10) {
      setAddMobileSearchResults([]);
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    setAddMobileSearchLoading(true);
    try {
      const response = await searchMembersByMobile({ mobile, trustId: trust.id, userId: "" });
      const found = response.items || [];
      setAddMobileSearchResults(found);
      setError("");
      if (!found.length) {
        setAddSelectedCandidate(null);
        setAddForm(buildEditState({ mobile }));
        setAddStage("create-form");
      } else {
        setAddStage("mobile-search");
      }
    } catch (searchError) {
      setAddMobileSearchResults([]);
      setError(searchError.message || "Unable to search member by mobile.");
    } finally {
      setAddMobileSearchLoading(false);
    }
  }

  function handleUseExistingCandidate(candidate) {
    setAddSelectedCandidate(candidate);
    setAddForm((current) => ({
      ...current,
      name: candidate.name || "",
      mobile: candidate.mobile || "",
      email: candidate.email || "",
      company_name: candidate.company_name || "",
      home_address: candidate.address_home || "",
      office_address: candidate.address_office || "",
      resident_landline: candidate.resident_landline || "",
      office_landline: candidate.office_landline || ""
    }));
    setAddStage("create-form");
  }

  function handleAddNewMember() {
    setAddSelectedCandidate(null);
    setAddForm(buildEditState({
      mobile: addMobileSearch
    }));
    setAddStage("create-form");
  }

  const addIsExistingMember = Boolean(addSelectedCandidate);

  async function handleCreateMember() {
    const addName = String(addForm.name || "").trim();
    if (!addName) {
      setError("Name is required to add a member.");
      return;
    }

    setAddSaving(true);
    try {
      if (addSelectedCandidate?.members_id) {
        const candidateMobile = String(addSelectedCandidate.mobile || addMobileSearch || "").replace(/\D+/g, "").slice(0, 10);
        const registration = await registerExistingMember({
          trustId: trust.id,
          memberId: addSelectedCandidate.members_id,
          membership_number: addForm.membership_no,
          role: addRoleInputMode === "custom" ? String(addCustomRole || "").trim() : String(addForm.member_role || "").trim(),
          joined_date: addForm.joined_date,
          is_active: addForm.is_active
        });
        setAddMode(false);
        setAddForm(buildEditState({}));
        setAddPhotoPreview("");
        setAddSelectedCandidate(null);
        setError("");
        if (candidateMobile) setAddMobileSearch(candidateMobile);
        resetListToFirstPage("all", registration?.id ? addSelectedCandidate.members_id : "");
      } else {
        const phoneFields = [
          { key: "mobile", label: "Mobile" },
          { key: "resident_landline", label: "Resident Landline" },
          { key: "office_landline", label: "Office Landline" },
          { key: "whatsapp", label: "WhatsApp" },
          { key: "emergency_number", label: "Emergency Number" },
          { key: "spouse_contact", label: "Spouse Contact" }
        ];
        const invalidPhoneField = phoneFields.find(({ key }) => String(addForm[key] || "").trim() && !isStrictTenDigitNumber(addForm[key]));
        if (invalidPhoneField) {
          setError(`${invalidPhoneField.label} must be exactly 10 digits.`);
          return;
        }

        const created = await createMemberFull({
          trustId: trust.id,
          name: addName,
          mobile: addForm.mobile,
          email: addForm.email,
          address_home: addForm.home_address,
          address_office: addForm.office_address,
          company_name: addForm.company_name,
          resident_landline: addForm.resident_landline,
          office_landline: addForm.office_landline,
          gender: addForm.gender,
          marital_status: addForm.marital_status,
          date_of_birth: addForm.dob,
          blood_group: addForm.blood_group,
          nationality: addForm.nationality,
          whatsapp: addForm.whatsapp,
          instagram: addForm.instagram,
          linkedin: addForm.linkedin,
          facebook: addForm.facebook,
          twitter: addForm.twitter,
          emergency_contact_name: addForm.emergency_name,
          emergency_contact_number: addForm.emergency_number,
          spouse_name: addForm.spouse_name,
          spouse_contact: addForm.spouse_contact,
          no_of_children: addForm.no_of_children,
          profile_photo_url: addForm.profile_photo_url,
          membership_number: addForm.membership_no,
          role: addRoleInputMode === "custom" ? String(addCustomRole || "").trim() : String(addForm.member_role || "").trim(),
          joined_date: addForm.joined_date,
          is_active: addForm.is_active
        });

        const newMemberId = created?.member?.members_id || "";
        setAddMode(false);
        setAddForm(buildEditState({}));
        setAddPhotoPreview("");
        setError("");

        resetListToFirstPage("all", newMemberId);
        setAddSelectedCandidate(null);
      }
    } catch (createError) {
      setError(createError.message || "Unable to create member.");
    } finally {
      setAddSaving(false);
    }
  }

  // After add/register: clear filters, go to page 1 of the scope, and focus the new member if it is on that page.
  function resetListToFirstPage(scope, focusMemberId = "") {
    focusMemberIdRef.current = focusMemberId;
    setSearchInput("");
    setSearch("");
    setRoleFilter("all");
    setStatusFilter("all");
    setMemberScope(scope);
    setCurrentPage(1);
    refreshMembers();
  }

  function handleDeleteMember() {
    if (!selected?.reg_id || !isMyMember) return;
    setShowDeleteConfirm(true);
  }

  async function confirmDeleteMember() {
    if (!selected?.reg_id) return;

    setDeleting(true);
    try {
      await deleteRegisteredMember(selected.reg_id);
      const deletedKey = String(selected.member_id || selected.reg_id || "");
      setItems((currentItems) => currentItems.filter((item) => String(item.member_id || item.reg_id || "") !== deletedKey));
      setSelectedId("");
      setError("");
      setShowDeleteConfirm(false);
      refreshMembers();
    } catch (deleteError) {
      setError(deleteError.message || "Unable to delete member.");
      setShowDeleteConfirm(false);
    } finally {
      setDeleting(false);
    }
  }

  const showInitialLoader = loading && items.length === 0 && !error;

  return (
    <PageShell
      title="Membership"
      headerContent={({ openMobileSidebar }) => (
        <div className="member-details-shell-head module-page-header">
          <button type="button" className="member-details-back member-details-shell-back-icon module-page-back" onClick={() => { if (isMobileView && isMobileDetailOpen && !addMode) closeMobileDetail(); else navigate(-1); }} aria-label="Go back">
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy md2-title">
            <span className="md2-crumb">Members · {trust.name || "selected trust"}</span>
            <h2>Member details</h2>
          </div>
          <div className="md2-head-actions">
            <button type="button" className="md2-btn ghost" onClick={() => handleDownload("downloaded")}>
              <Download size={14} />
              <span>Download list</span>
            </button>
            <button type="button" className="md2-btn solid" onClick={handleStartAdd} disabled={addMode}>
              <Plus size={14} />
              <span>Add member</span>
            </button>
          </div>
          <button type="button" className="member-details-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="member-details-page">
        {showInitialLoader ? <PageLoader overlay /> : null}

        <aside className={showMobileListView ? "member-details-list-panel" : "member-details-list-panel mobile-hidden"}>
          <div className="md2-stats">
            <div className="md2-stat blue">
              <span>All members</span>
              <strong>{statusCounts.all}</strong>
            </div>
            <button type="button" className="md2-stat teal" onClick={() => handleDownload("downloaded")}>
              <span>Downloaded {!isPremiumSubscription ? <Lock size={11} className="member-details-download-lock" aria-label="Premium" /> : null}</span>
              <strong>{downloadCounts.downloaded ?? "—"}</strong>
            </button>
          </div>

          <div className="member-details-search-filter-row">
            <label className="member-details-search">
              <Search size={18} />
              <input
                type="text"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search by name or phone"
                aria-label="Search members"
              />
            </label>

            <button
              type="button"
              className={mobileFiltersOpen ? "member-details-mobile-filter-btn active" : "member-details-mobile-filter-btn"}
              onClick={() => setMobileFiltersOpen((current) => !current)}
              aria-expanded={mobileFiltersOpen}
              aria-controls="member-details-filter-group"
            >
              <SlidersHorizontal size={16} />
              Filters
            </button>
          </div>

          {mobileFiltersOpen ? (
            <button
              type="button"
              className="member-details-filter-backdrop"
              aria-label="Close filters"
              onClick={() => setMobileFiltersOpen(false)}
            />
          ) : null}

          <div
            id="member-details-filter-group"
            className={mobileFiltersOpen ? "member-details-filter-group open" : "member-details-filter-group"}
          >
            <div className="member-details-filter-sheet-head">
              <div>
                <strong>Filters</strong>
                <span>Role, status and sort order</span>
              </div>
              <button type="button" onClick={() => setMobileFiltersOpen(false)} aria-label="Close filters">
                <X size={18} />
              </button>
            </div>

            <div className="md2-filters">
              <FilterSelect
                label="Role"
                value={roleFilter}
                onChange={(v) => { setRoleFilter(v); setCurrentPage(1); }}
                options={[{ value: "all", label: "All roles" }, ...roleOptions.map(({ role, count }) => ({ value: role, label: `${role} (${count})` }))]}
              />
              <FilterSelect
                label="Status"
                value={statusFilter}
                onChange={(v) => { setStatusFilter(v); setCurrentPage(1); }}
                options={[
                  { value: "all", label: "All status" },
                  { value: "active", label: `Active (${statusCounts.active})` },
                  { value: "inactive", label: `Inactive (${statusCounts.inactive})` }
                ]}
              />
              <FilterSelect
                label="Sort"
                value={sortBy}
                onChange={(v) => { setSortBy(v); setCurrentPage(1); }}
                options={[
                  { value: "name_asc", label: "Name A-Z" },
                  { value: "name_desc", label: "Name Z-A" },
                  { value: "membership_asc", label: "Membership No Asc" },
                  { value: "membership_desc", label: "Membership No Desc" }
                ]}
              />
            </div>

            <div className="member-details-filter-sheet-actions">
              <button type="button" className="member-details-edit-btn" onClick={() => setMobileFiltersOpen(false)}>
                Done
              </button>
            </div>
          </div>

          <button type="button" className="md2-stat-add" onClick={handleStartAdd} disabled={addMode}>
            <Plus size={18} />
            <span>Add member</span>
          </button>

          {loading && !showInitialLoader ? <div className="member-details-empty-inline" role="status">Loading members...</div> : null}
          {!loading && error ? <div className="member-details-empty-inline error">{error}</div> : null}
          {!loading && !error && items.length === 0 ? (
            <div className="member-details-empty-inline">No members found.</div>
          ) : null}

          <div className="member-details-list" aria-busy={loading} style={loading && items.length > 0 ? { opacity: 0.55, pointerEvents: "none" } : undefined}>
            {items.map((item) => (
              <MemberCard
                key={item.member_id || item.reg_id || item.name}
                item={item}
                active={String(selected?.member_id || selected?.reg_id || "") === String(item.member_id || item.reg_id || "")}
                pressed={pressedKey !== "" && pressedKey === String(item.member_id || item.reg_id || "")}
                onClick={() => {
                  const key = item.member_id || item.reg_id || "";
                  if (isMobileView) {
                    // let the left-to-right colour sweep play before the detail view opens
                    setPressedKey(String(key));
                    window.setTimeout(() => { setPressedKey(""); openMobileDetail(key); }, 300);
                    return;
                  }
                  openMobileDetail(key);
                }}
              />
            ))}
          </div>

          <div className="member-details-pagination">
            <button type="button" onClick={() => setCurrentPage((value) => Math.max(1, value - 1))} disabled={safePage <= 1 || loading}>
              ‹ Prev
            </button>
            <span>Page {safePage} of {totalPages}</span>
            <button type="button" onClick={() => setCurrentPage((value) => Math.min(totalPages, value + 1))} disabled={safePage >= totalPages || loading}>
              Next ›
            </button>
          </div>
        </aside>

        <main className={showMobileDetailView ? "member-details-detail-panel" : "member-details-detail-panel mobile-hidden"}>
          {addMode ? (
            <>
              {isMobileView ? (
                <div className="member-details-mobile-panel-head">
                  <button type="button" className="member-details-mobile-back member-details-shell-back-icon" onClick={handleCancelAdd} aria-label="Go back">
                    <ArrowLeft size={18} />
                  </button>
                </div>
              ) : null}
              <div className="member-details-hero md2-add-hero">
                <div className="member-details-hero-avatar">
                  {addPhotoPreview ? (
                    <img src={addPhotoPreview} alt="Member" />
                  ) : addForm.name ? (
                    getInitials(addForm.name)
                  ) : (
                    "+"
                  )}
                </div>
                <div className="member-details-hero-copy">
                  <h3>Add member</h3>
                  <div className="member-details-hero-badges">
                    <span className="member-details-chip">Adding to {trust.name || "this trust"}</span>
                  </div>
                </div>
                <div className="member-details-hero-actions">
                  <div className="member-details-edit-actions">
                    <button type="button" className="member-details-edit-btn secondary" onClick={handleCancelAdd} disabled={addSaving}>
                      <X size={16} />
                      Cancel
                    </button>
                  </div>
                </div>
              </div>
              {error ? <div className="member-details-empty-inline error member-details-add-error">{error}</div> : null}
              <div className="md2-steps">
                <span className={addStage === "create-form" ? "done" : "now"}><i>{addStage === "create-form" ? <Check size={12} /> : "1"}</i>Find by mobile</span>
                <b />
                <span className={addStage === "create-form" ? "now" : ""}><i>2</i>Confirm &amp; add</span>
              </div>

              <section className="md2-find">
                <div className="md2-find-head">
                  <span className="md2-find-icon"><Phone size={16} /></span>
                  <div>
                    <strong>Find by mobile number</strong>
                    <small>We check if this person already has an account before adding.</small>
                  </div>
                </div>
                <div className="md2-find-label"><span>Mobile number</span><em>{addMobileSearch.length}/10</em></div>
                <div className="md2-find-row">
                  <div className="md2-find-input">
                    <span>+91</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={addMobileSearch}
                      placeholder="10-digit mobile number"
                      aria-label="Mobile number"
                      onKeyDown={(event) => { if (event.key === "Enter") handleSearchAddMobile(); }}
                      onChange={(event) => {
                        const nextValue = String(event.target.value || "").replace(/\D+/g, "").slice(0, 10);
                        setAddMobileSearch(nextValue);
                        setAddMobileSearchRequested(false);
                        setAddMobileSearchResults([]);
                        setAddSelectedCandidate(null);
                        setAddStage("mobile-search");
                      }}
                    />
                  </div>
                  <button type="button" className="md2-btn solid md2-find-btn" onClick={handleSearchAddMobile} disabled={addMobileSearchLoading}>
                    {addMobileSearchLoading ? <LoaderCircle size={14} className="spin" /> : <Search size={14} />}
                    {addMobileSearchLoading ? "Searching..." : "Search"}
                  </button>
                </div>
                {addMobileSearchRequested && addMobileSearch.length === 10 && !addMobileSearchLoading && addMobileSearchResults.length ? (
                  <div className="member-details-list md2-find-results">
                    {addMobileSearchResults.map((item) => (
                      <div key={item.id || item.members_id || item.mobile} className="member-search-result-card">
                        <div className="member-search-result-card-main">
                          <div className="member-search-result-card-copy">
                            <strong>{item.name || "Unnamed Member"}</strong>
                            <span>{item.company_name || item.role || "Member"}</span>
                          </div>
                          <div className="member-search-result-card-meta">
                            <span>{item.mobile || "-"}</span>
                          </div>
                        </div>
                        <div className="member-search-result-card-actions">
                          <button type="button" className="member-details-edit-btn" onClick={() => handleUseExistingCandidate(item)}>
                            Use This Member
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>

              {addStage === "create-form" ? (
                <div className="md2-edit md2-add">
                  <div className="md2-edit-head md2-add-head">
                    <strong>{addIsExistingMember ? `Add ${addSelectedCandidate.name || "member"} to ${trust.name || "this trust"}` : `No account with +91 ${addMobileSearch}`}</strong>
                    <span>{addIsExistingMember ? "Confirm the registration details below." : "Fill in a few details and we'll create the member for you."}</span>
                  </div>
                  <div className="md2-add-body">
                    <>
                  <DetailSection
                    title="Member Details"
                    subtitle={isPremiumSubscription ? "Core contact and address information" : "Quick summary"}
                    className={!isPremiumSubscription ? "member-details-summary-section" : ""}
                  >
                    <DetailInputBox label="Name *" value={addForm.name} disabled={addIsExistingMember} required onChange={(value) => setAddForm((current) => ({ ...current, name: value }))} />
                    <PhoneInputBox label="Mobile" value={addForm.mobile} disabled onChange={(value) => setAddForm((current) => ({ ...current, mobile: value }))} />
                    {isPremiumSubscription ? (
                      <>
                        <DetailInputBox label="Email" value={addForm.email} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, email: value }))} />
                        <DetailInputBox label="Home Address" value={addForm.home_address} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, home_address: value }))} />
                        <DetailInputBox label="Office Address" value={addForm.office_address} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, office_address: value }))} />
                      </>
                    ) : null}
                    <DetailInputBox label="Company Name" value={addForm.company_name} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, company_name: value }))} />
                    {isPremiumSubscription ? (
                      <>
                        <PhoneInputBox label="Resident Landline" value={addForm.resident_landline} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, resident_landline: value }))} />
                        <PhoneInputBox label="Office Landline" value={addForm.office_landline} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, office_landline: value }))} />
                      </>
                    ) : (
                      <>
                        {renderAddRoleField()}
                        {renderAddStatusField()}
                        <div className="member-details-more-actions">
                          {renderMoreDetailsButton()}
                        </div>
                      </>
                    )}
                  </DetailSection>
                  {isPremiumSubscription ? (
                    <>
                      <DetailSection title="Registration" subtitle="Trust registration and membership info">
                        <DetailInputBox label="Membership No" value={addForm.membership_no} onChange={(value) => setAddForm((current) => ({ ...current, membership_no: value }))} />
                        {renderAddRoleField()}
                        <DetailInputBox label="Joined Date" type="date" value={addForm.joined_date} onChange={(value) => setAddForm((current) => ({ ...current, joined_date: value }))} />
                        {renderAddStatusField()}
                      </DetailSection>
                      <DetailSection title="Profile" subtitle="Personal and identity details">
                    <div className="member-details-photo-panel member-details-photo-inline-panel">
                      <div className="member-details-photo-panel-head">
                        <div>
                          <h4>Profile Photo</h4>
                          <p>Optional profile photo for this member</p>
                        </div>
                        <span className="member-details-photo-note">Max file size: 25 KB</span>
                      </div>
                      {addPhotoPreview ? (
                        <div className="member-details-photo-preview-solo">
                          <img src={addPhotoPreview} alt="Profile preview" />
                          <div className="member-details-edit-actions">
                            <label className="member-details-edit-btn secondary member-details-photo-change-btn">
                              <input
                                type="file"
                                accept="image/*"
                                disabled={addIsExistingMember}
                                onChange={(event) => handleAddPhotoChange(event.target.files?.[0] || null)}
                              />
                              Change Photo
                            </label>
                            <button
                              type="button"
                              className="member-details-edit-btn danger"
                              onClick={handleRemoveAddPhoto}
                              disabled={addIsExistingMember}
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <PhotoUploadBox value={addPhotoPreview} disabled={addIsExistingMember} onChange={handleAddPhotoChange} />
                      )}
                    </div>
                    <GenderRadioGroup value={addForm.gender} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, gender: value }))} />
                    <DetailInputBox label="DOB" type="date" value={addForm.dob} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, dob: value }))} />
                    <SelectInputBox label="Blood Group" value={addForm.blood_group} onChange={(value) => setAddForm((current) => ({ ...current, blood_group: value }))} options={BLOOD_GROUP_OPTIONS} />
                    <SelectInputBox label="Marital Status" value={addForm.marital_status} onChange={(value) => setAddForm((current) => ({ ...current, marital_status: value }))} options={MARITAL_STATUS_OPTIONS} />
                    <SelectInputBox label="Nationality" value={addForm.nationality} onChange={(value) => setAddForm((current) => ({ ...current, nationality: value }))} options={COUNTRY_OPTIONS} />
                    <DetailInputBox label="Spouse Name" value={addForm.spouse_name} onChange={(value) => setAddForm((current) => ({ ...current, spouse_name: value }))} />
                    <PhoneInputBox label="Spouse Contact" value={addForm.spouse_contact} onChange={(value) => setAddForm((current) => ({ ...current, spouse_contact: value }))} />
                    <SelectInputBox label="No. of Children" value={String(addForm.no_of_children ?? "")} onChange={(value) => setAddForm((current) => ({ ...current, no_of_children: value }))} options={CHILD_COUNT_OPTIONS} />
                  </DetailSection>
                  <DetailSection title="Contact Details" subtitle="Communication and emergency contacts">
                  <PhoneInputBox label="WhatsApp" value={addForm.whatsapp} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, whatsapp: value }))} />
                  <DetailInputBox label="Emergency Name" value={addForm.emergency_name} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, emergency_name: value }))} />
                  <PhoneInputBox label="Emergency Number" value={addForm.emergency_number} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, emergency_number: value }))} />
                  </DetailSection>
                  <DetailSection title="Social Media Details" subtitle="Connected social profiles">
                    <DetailInputBox label="Instagram" value={addForm.instagram} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, instagram: value }))} />
                    <DetailInputBox label="LinkedIn" value={addForm.linkedin} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, linkedin: value }))} />
                    <DetailInputBox label="Facebook" value={addForm.facebook} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, facebook: value }))} />
                    <DetailInputBox label="Twitter" value={addForm.twitter} disabled={addIsExistingMember} onChange={(value) => setAddForm((current) => ({ ...current, twitter: value }))} />
                  </DetailSection>
                    </>
                  ) : null}
                    </>
                  </div>
                  <div className="md2-edit-foot">
                    <span className="md2-add-note">{addIsExistingMember ? "This member already has an account." : "They can log in later with this mobile number."}</span>
                    <div>
                      <button type="button" className="md2-foot-cancel" onClick={() => setAddStage("mobile-search")} disabled={addSaving}>Back</button>
                      <button type="button" className="md2-foot-save" onClick={handleCreateMember} disabled={addSaving}>
                        {addSaving ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />}
                        {addSaving ? "Creating..." : addIsExistingMember ? "Add member" : "Create & add member"}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : selected ? (
            <>
              <div className="member-details-hero">
                <div className="member-details-hero-avatar">{getInitials(selected.name)}</div>
                <div className="member-details-hero-copy">
                  <h3>{selected.name || "Member"}</h3>
                  <div className="member-details-hero-badges">
                    <span className="member-details-chip">{selected.member_role || "Member"}</span>
                    <span className={selected.is_active === false ? "member-details-chip md2-status off" : "member-details-chip md2-status"}>{selected.is_active === false ? "Inactive" : "Active"}</span>
                    {editMode ? <span className="member-details-chip md2-editing"><Pencil size={11} /> Editing</span> : null}
                    {selected.joined_date && !editMode ? <span className="member-details-chip muted">Joined {formatDate(selected.joined_date)}</span> : null}
                  </div>
                </div>
                {!editMode ? (
                <div className="member-details-hero-actions view-actions">
                  {!editMode ? (
                    <>
                      {isMyMember ? (
                        <button type="button" className="member-details-edit-btn danger" onClick={handleDeleteMember} disabled={deleting} aria-label={deleting ? "Deleting..." : "Delete Member"}>
                          {deleting ? <LoaderCircle size={16} className="spin" /> : <Trash2 size={16} />}
                          <span className="member-details-edit-btn-label">{deleting ? "Deleting..." : "Delete Member"}</span>
                        </button>
                      ) : null}
                      <button type="button" className="member-details-edit-btn" onClick={() => setEditMode(true)} disabled={detailLoading || Boolean(detailError)} aria-label="Edit Details">
                        <Pencil size={16} />
                        <span className="member-details-edit-btn-label">Edit</span>
                      </button>
                      {selected.mobile ? (
                        <a className="member-details-edit-btn md2-call" href={`tel:${selected.mobile}`}>
                          <Phone size={16} />
                          <span className="member-details-edit-btn-label">Call</span>
                        </a>
                      ) : null}
                    </>
                  ) : null}
                </div>
                ) : null}
              </div>

              {detailLoading || detailError ? (
                <div
                  className={detailError ? "member-details-empty-inline error" : "member-details-empty-inline"}
                  role="status"
                  aria-live="polite"
                >
                  {detailError ? (
                    <>
                      {detailError}{" "}
                      <button type="button" className="member-details-edit-btn secondary" onClick={() => {
                          setDetail({ key: selectedKey, data: null, error: "" });
                          setDetailReloadToken((token) => token + 1);
                        }}>
                        Retry
                      </button>
                    </>
                  ) : (
                    <>
                      <LoaderCircle size={16} className="spin" /> Loading member details...
                    </>
                  )}
                </div>
              ) : (
              <>
              {!editMode ? (
                <>
                  <section className="md2m-card">
                    <h4><span className="md2-card-icon blue"><FileText size={14} /></span>Member details</h4>
                    <dl>
                      <div><dt>Name</dt><dd>{selected.name || "-"}</dd></div>
                      <div><dt>Mobile</dt><dd>{selected.mobile ? `+91 ${selected.mobile}` : "-"}</dd></div>
                      <div><dt>Company name</dt><dd>{selected.company_name || "-"}</dd></div>
                      <div><dt>Role</dt><dd>{selected.member_role || "-"}</dd></div>
                      <div><dt>Profile status</dt><dd className={selected.is_active === false ? "md2m-off" : "md2m-on"}>{selected.is_active === false ? "Inactive" : "Active"}</dd></div>
                    </dl>
                  </section>
                  <button type="button" className="md2m-more" onClick={handleMoreDetailsClick}>
                    <span className="md2m-more-icon"><Lock size={16} /></span>
                    <span className="md2m-more-copy">
                      <strong>{isPremiumSubscription && showMoreDetails ? "Hide details" : "More details"}</strong>
                      <small>{isPremiumSubscription ? "Address, documents and history" : "Address, documents and full history are locked"}</small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                </>
              ) : null}
              <div className={editMode ? "md2-edit" : "md2-view-rest"}>
              {editMode ? (
                <div className="md2-edit-head">
                  <strong>Edit member</strong>
                  <span>Nothing changes until you press <b>Save</b>.</span>
                </div>
              ) : null}
              {editMode ? (
              <DetailSection
                title="Member Details"
                subtitle={showSelectedFullDetails ? "Core contact and address information" : "Quick summary"}
                className={!showSelectedFullDetails ? "member-details-summary-section" : ""}
              >
                {editMode ? (
                  <>
                    {isMyMember ? (
                      <>
                        <DetailInputBox label="Name *" value={editForm.name} onChange={(value) => setEditForm((current) => ({ ...current, name: value }))} />
                        <PhoneInputBox label="Mobile number *" value={editForm.mobile} onChange={(value) => setEditForm((current) => ({ ...current, mobile: value }))} />
                      </>
                    ) : (
                      <>
                        <DetailInputBox label="Name *" value={selected.name} disabled />
                        <PhoneInputBox label="Mobile number *" value={selected.mobile} disabled />
                      </>
                    )}
                    {showSelectedFullDetails && isMyMember ? (
                      <>
                        <DetailInputBox label="Email" value={editForm.email} onChange={(value) => setEditForm((current) => ({ ...current, email: value }))} />
                        <DetailInputBox label="Home Address" value={editForm.home_address} onChange={(value) => setEditForm((current) => ({ ...current, home_address: value }))} />
                        <DetailInputBox label="Office Address" value={editForm.office_address} onChange={(value) => setEditForm((current) => ({ ...current, office_address: value }))} />
                      </>
                    ) : null}
                    {isMyMember ? (
                      <DetailInputBox label="Company name (optional)" value={editForm.company_name} onChange={(value) => setEditForm((current) => ({ ...current, company_name: value }))} />
                    ) : (
                      <DetailInputBox label="Company name (optional)" value={selected.company_name} disabled />
                    )}
                    {showSelectedFullDetails && isMyMember ? (
                      <>
                        <PhoneInputBox label="Resident Landline" value={editForm.resident_landline} onChange={(value) => setEditForm((current) => ({ ...current, resident_landline: value }))} />
                        <PhoneInputBox label="Office Landline" value={editForm.office_landline} onChange={(value) => setEditForm((current) => ({ ...current, office_landline: value }))} />
                      </>
                    ) : showSelectedFullDetails ? null : (
                      <>
                        <DetailInputBox label="Membership No" value={editForm.membership_no} onChange={(value) => setEditForm((current) => ({ ...current, membership_no: value }))} />
                        {renderEditRoleField()}
                        {renderEditStatusField()}
                        <div className="member-details-more-actions">
                          {renderMoreDetailsButton()}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <DetailBox label="Name" value={selected.name} icon={User} />
                    <DetailBox label="Mobile" value={selected.mobile} icon={Phone} />
                    <DetailBox label="Role" value={selected.member_role} icon={ShieldCheck} />
                    <DetailBox label="Company Name" value={selected.company_name} />
                    {showSelectedFullDetails ? (
                      <>
                        <DetailBox label="Email" value={selected.email} />
                        <DetailBox label="Home Address" value={selected.home_address} icon={MapPin} />
                        <DetailBox label="Office Address" value={selected.office_address} />
                        <DetailBox label="Resident Landline" value={selected.resident_landline} />
                        <DetailBox label="Office Landline" value={selected.office_landline} />
                      </>
                    ) : (
                      <DetailBox label="Profile Status" value={selected.is_active === false ? "Inactive" : "Active"} />
                    )}
                    <div className="member-details-more-actions">
                      {renderMoreDetailsButton()}
                    </div>
                  </>
                )}
              </DetailSection>
              ) : null}

              {showSelectedFullDetails ? (
                <>
                  <DetailSection
                    title="Registration"
                    subtitle="Trust registration and membership info"
                  >
                    {editMode ? (
                      <>
                        <DetailInputBox label="Membership No" value={editForm.membership_no} onChange={(value) => setEditForm((current) => ({ ...current, membership_no: value }))} />
                        {renderEditRoleField()}
                        <DetailInputBox label="Joined Date" type="date" value={editForm.joined_date} onChange={(value) => setEditForm((current) => ({ ...current, joined_date: value }))} />
                        {renderEditStatusField()}
                      </>
                    ) : (
                      <>
                        <DetailBox label="Membership No" value={selected.membership_no} icon={Users} />
                        <DetailBox label="Joined Date" value={formatDate(selected.joined_date)} icon={Calendar} />
                        <DetailBox label="Profile Status" value={selected.is_active === false ? "Inactive" : "Active"} />
                      </>
                    )}
                  </DetailSection>

              <DetailSection
                title="Profile"
                subtitle="Personal and identity details"
              >
                {editMode && isMyMember ? (
                  <>
                    <div className="member-details-photo-panel member-details-photo-inline-panel">
                      <div className="member-details-photo-panel-head">
                        <div>
                          <h4>Profile Photo</h4>
                          <p>Only My members can update profile photo</p>
                        </div>
                        <span className="member-details-photo-note">Max file size: 25 KB</span>
                      </div>
                      {photoPreview ? (
                        <div className="member-details-photo-preview-solo">
                          <img src={photoPreview} alt="Profile preview" />
                          <div className="member-details-edit-actions">
                            <label className="member-details-edit-btn secondary member-details-photo-change-btn">
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(event) => handlePhotoChange(event.target.files?.[0] || null)}
                              />
                              Change Photo
                            </label>
                            <button type="button" className="member-details-edit-btn danger" onClick={handleRemovePhoto}>
                              Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <PhotoUploadBox value={photoPreview} onChange={handlePhotoChange} />
                      )}
                    </div>
                    <GenderRadioGroup value={editForm.gender} onChange={(value) => setEditForm((current) => ({ ...current, gender: value }))} />
                    <DetailInputBox label="DOB" type="date" value={editForm.dob} onChange={(value) => setEditForm((current) => ({ ...current, dob: value }))} />
                    <SelectInputBox
                      label="Blood Group"
                      value={editForm.blood_group}
                      onChange={(value) => setEditForm((current) => ({ ...current, blood_group: value }))}
                      options={BLOOD_GROUP_OPTIONS}
                    />
                    <SelectInputBox
                      label="Marital Status"
                      value={editForm.marital_status}
                      onChange={(value) => setEditForm((current) => ({ ...current, marital_status: value }))}
                      options={MARITAL_STATUS_OPTIONS}
                    />
                    <SelectInputBox
                      label="Nationality"
                      value={editForm.nationality}
                      onChange={(value) => setEditForm((current) => ({ ...current, nationality: value }))}
                      options={COUNTRY_OPTIONS}
                    />
                    <DetailInputBox label="Aadhaar ID" value={editForm.aadhaar_id} onChange={(value) => setEditForm((current) => ({ ...current, aadhaar_id: value }))} />
                    <DetailInputBox label="Spouse Name" value={editForm.spouse_name} onChange={(value) => setEditForm((current) => ({ ...current, spouse_name: value }))} />
                    <PhoneInputBox label="Spouse Contact" value={editForm.spouse_contact} onChange={(value) => setEditForm((current) => ({ ...current, spouse_contact: value }))} />
                    <SelectInputBox
                      label="No. of Children"
                      value={String(editForm.no_of_children ?? "")}
                      onChange={(value) => setEditForm((current) => ({ ...current, no_of_children: value }))}
                      options={CHILD_COUNT_OPTIONS}
                    />
                  </>
                ) : (
                  <>
                    <DetailBox label="Gender" value={selected.gender} />
                    <DetailBox label="DOB" value={formatDate(selected.dob)} icon={Calendar} />
                    <DetailBox label="Blood Group" value={selected.blood_group} />
                    <DetailBox label="Marital Status" value={selected.marital_status} />
                    <DetailBox label="Nationality" value={selected.nationality} />
                    <DetailBox label="Aadhaar ID" value={selected.aadhaar_id} />
                    <DetailBox label="Spouse Name" value={selected.spouse_name} />
                    <DetailBox label="Spouse Contact" value={selected.spouse_contact} />
                    <DetailBox label="No. of Children" value={selected.no_of_children} />
                  </>
                )}
              </DetailSection>

              <DetailSection
                title="Contact Details"
                subtitle="Communication and emergency contacts"
              >
                {editMode && isMyMember ? (
                  <>
                    <PhoneInputBox label="WhatsApp" value={editForm.whatsapp} onChange={(value) => setEditForm((current) => ({ ...current, whatsapp: value }))} />
                    <DetailInputBox label="Emergency Name" value={editForm.emergency_name} onChange={(value) => setEditForm((current) => ({ ...current, emergency_name: value }))} />
                    <PhoneInputBox label="Emergency Number" value={editForm.emergency_number} onChange={(value) => setEditForm((current) => ({ ...current, emergency_number: value }))} />
                  </>
                ) : (
                  <>
                    <DetailBox label="WhatsApp" value={selected.whatsapp} />
                    <DetailBox label="Emergency Name" value={selected.emergency_name} />
                    <DetailBox label="Emergency Number" value={selected.emergency_number} />
                  </>
                )}
              </DetailSection>

              <DetailSection
                title="Social Media Details"
                subtitle="Connected social profiles"
              >
                {editMode && isMyMember ? (
                  <>
                    <DetailInputBox label="Instagram" value={editForm.instagram} onChange={(value) => setEditForm((current) => ({ ...current, instagram: value }))} />
                    <DetailInputBox label="LinkedIn" value={editForm.linkedin} onChange={(value) => setEditForm((current) => ({ ...current, linkedin: value }))} />
                    <DetailInputBox label="Facebook" value={editForm.facebook} onChange={(value) => setEditForm((current) => ({ ...current, facebook: value }))} />
                    <DetailInputBox label="Twitter" value={editForm.twitter} onChange={(value) => setEditForm((current) => ({ ...current, twitter: value }))} />
                  </>
                ) : (
                  <>
                    <DetailBox label="Instagram" value={selected.instagram} />
                    <DetailBox label="LinkedIn" value={selected.linkedin} />
                    <DetailBox label="Facebook" value={selected.facebook} />
                    <DetailBox label="Twitter" value={selected.twitter} />
                  </>
                )}
              </DetailSection>

                </>
              ) : null}
              {editMode ? (
                <div className="md2-edit-foot">
                  <span className={editDirty ? "md2-dirty on" : "md2-dirty"}>{editDirty ? "Unsaved changes" : "No changes yet"}</span>
                  <div>
                    <button type="button" className="md2-foot-cancel" onClick={() => { setEditMode(false); setEditForm(buildEditState(selected)); }} disabled={saving}>Cancel</button>
                    <button type="button" className="md2-foot-save" onClick={handleSave} disabled={saving || !editDirty}>
                      {saving ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}
                      {saving ? "Saving..." : "Save changes"}
                    </button>
                  </div>
                </div>
              ) : null}
              </div>
              </>
              )}

            </>
          ) : (
            <div className="member-details-empty-state">
              <h3>No data found</h3>
              <p>Select a member to view full details.</p>
            </div>
          )}
        </main>
      </section>

      {showDeleteConfirm && selected ? (
        <div className="member-details-delete-overlay" onClick={() => !deleting && setShowDeleteConfirm(false)}>
          <div className="member-details-delete-card" onClick={(event) => event.stopPropagation()}>
            <div className="member-details-delete-icon">
              <Trash2 size={22} />
            </div>
            <h3>Delete Member</h3>
            <p>
              Delete <strong>{selected.name || "this member"}</strong>? This will permanently remove their registration and profile details from this trust. This action cannot be undone.
            </p>
            <div className="member-details-delete-actions">
              <button type="button" className="member-details-edit-btn secondary" onClick={() => setShowDeleteConfirm(false)} disabled={deleting}>
                Cancel
              </button>
              <button type="button" className="member-details-edit-btn danger solid" onClick={confirmDeleteMember} disabled={deleting}>
                {deleting ? <LoaderCircle size={16} className="spin" /> : <Trash2 size={16} />}
                {deleting ? "Deleting..." : "Delete Member"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <PremiumFeatureModal open={premiumModalOpen} onClose={() => setPremiumModalOpen(false)} />
    </PageShell>
  );
}

export default MemberDetailsPage;
