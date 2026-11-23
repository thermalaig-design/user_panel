import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Pencil, Plus, Search, Menu } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { fetchExecutiveBodyByTrust } from "../../services/executiveBodyService";
import { createMember, fetchMemberProfileView, fetchMembersDirectory, fetchRegisteredMembersDirectory, registerExistingMember, searchMembersByMobile, updateMemberProfile, updateRegisteredMember } from "../../services/membersService";
import { invalidateCache, peekCachedQuery, peekStaleCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./MemberProfilePage.css";

const MEMBER_PICKER_INITIAL_PAGE_SIZE = 20;
const MEMBER_PICKER_PAGE_SIZE = 10;

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    const trustIdFallback = String(localStorage.getItem("trustId") || "").trim();
    if (!raw) return { id: trustIdFallback, name: "" };
    const trust = JSON.parse(raw);
    return { id: trust?.id || trustIdFallback || "", name: trust?.name || "" };
  } catch {
    return { id: String(localStorage.getItem("trustId") || "").trim(), name: "" };
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function readSelection(keys) {
  if (typeof window === "undefined") return "";
  for (const key of keys) {
    const value = window.localStorage.getItem(key);
    if (value) return value;
  }
  return "";
}

function initials(name = "") {
  return String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("") || "M";
}

function formatCount(value) {
  return Number.isFinite(Number(value)) ? String(Number(value)) : "0";
}

const GENDER_OPTIONS = [
  { label: "Male", value: "Male" },
  { label: "Female", value: "Female" },
  { label: "Other", value: "Other" }
];

const BLOOD_GROUP_OPTIONS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const MARITAL_STATUS_OPTIONS = ["Single", "Married", "Divorced", "Widowed"];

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

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-GB");
}

function normalizeId(value) {
  return String(value || "").trim();
}

function normalizeMobileValue(value) {
  return String(value || "").replace(/\D+/g, "").trim();
}

function normalizeEmailValue(value) {
  return String(value || "").trim().toLowerCase();
}

function getCurrentTrustId() {
  return getSelectedTrust().id || String(localStorage.getItem("trustId") || "").trim();
}

function buildMemberLookupKeys(row = {}) {
  return [
    row?.members_id,
    row?.member_id,
    row?.id,
    row?.sno
  ]
    .map((value) => normalizeId(value))
    .filter(Boolean);
}

function resolveTrustId(row = {}) {
  return normalizeId(
    row?.trust_id ||
    row?.trustId ||
    row?.primary_trust_id ||
    row?.["Primary Trust Id"] ||
    row?.["Trust Id"] ||
    row?.trust
  );
}

function resolveMemberType(row = {}, currentTrustId = "") {
  const directType = String(row?.member_type || "").trim().toLowerCase();
  if (directType === "my" || directType === "others") return directType;
  const normalizedCurrentTrustId = normalizeId(currentTrustId);
  const normalizedTrustId = resolveTrustId(row);
  if (!normalizedCurrentTrustId || !normalizedTrustId) return "others";
  return normalizedTrustId === normalizedCurrentTrustId ? "my" : "others";
}

function decorateMember(row = {}, currentTrustId) {
  const memberType = resolveMemberType(row, currentTrustId);
  return {
    ...row,
    is_my: memberType === "my",
    member_type: memberType,
    is_editable: memberType === "my"
  };
}

function normalizeDetailRegMember(row = {}) {
  const currentTrustId = getCurrentTrustId();
  const memberType = resolveMemberType(row, currentTrustId);
  return {
    ...row,
    is_my: memberType === "my",
    member_type: memberType,
    is_editable: memberType === "my"
  };
}

function buildResolvedProfile(detail = {}) {
  const member = detail?.member || {};
  const regMember = detail?.regMember || {};
  const profile = detail?.profile || {};
  return {
    profile_photo_url: profile.profile_photo_url || member.profile_photo_url || "",
    gender: profile.gender || member.gender || "",
    date_of_birth: profile.date_of_birth || member.date_of_birth || null,
    blood_group: profile.blood_group || member.blood_group || "",
    marital_status: profile.marital_status || member.marital_status || "",
    nationality: profile.nationality || member.nationality || "",
    aadhaar_id: profile.aadhaar_id || member.aadhaar_id || "",
    emergency_contact_name: profile.emergency_contact_name || member.emergency_contact_name || "",
    emergency_contact_number: profile.emergency_contact_number || member.emergency_contact_number || "",
    spouse_name: profile.spouse_name || member.spouse_name || "",
    spouse_contact: profile.spouse_contact || member.spouse_contact || "",
    no_of_children: profile.no_of_children ?? member.no_of_children ?? 0,
    facebook: profile.facebook || member.facebook || "",
    twitter: profile.twitter || member.twitter || "",
    instagram: profile.instagram || member.instagram || "",
    linkedin: profile.linkedin || member.linkedin || "",
    whatsapp: profile.whatsapp || member.whatsapp || regMember.mobile || member.mobile || ""
  };
}

function getDisplayMemberName(row = {}) {
  return (
    row?.name ||
    row?.Name ||
    row?.member_name ||
    row?.members_name ||
    row?.membership_name ||
    row?.full_name ||
    row?.display_name ||
    row?.Name ||
    row?.membersName ||
    row?.memberName ||
    row?.first_name ||
    row?.last_name ||
    ""
  );
}

function compareMembers(left = {}, right = {}, sortBy = "name_asc") {
  const leftName = String(left.name || "").toLowerCase();
  const rightName = String(right.name || "").toLowerCase();
  const leftMembership = String(left.membership_number || "").toLowerCase();
  const rightMembership = String(right.membership_number || "").toLowerCase();

  if (sortBy === "name_desc") {
    return rightName.localeCompare(leftName, undefined, { sensitivity: "base", numeric: true });
  }
  if (sortBy === "membership_asc") {
    return leftMembership.localeCompare(rightMembership, undefined, { sensitivity: "base", numeric: true });
  }
  if (sortBy === "membership_desc") {
    return rightMembership.localeCompare(leftMembership, undefined, { sensitivity: "base", numeric: true });
  }
  return leftName.localeCompare(rightName, undefined, { sensitivity: "base", numeric: true });
}

function compareStrings(left = "", right = "") {
  return String(left || "").toLowerCase().localeCompare(String(right || "").toLowerCase(), undefined, { sensitivity: "base", numeric: true });
}

function normalizeRoleText(value = "") {
  return String(value || "").trim().toLowerCase();
}

function getRegisteredMemberKey(item = {}) {
  return String(item?.registration_id || item?.id || item?.members_id || item?.member_id || "").trim();
}

function getMemberTrustLabel(row = {}, currentTrustName = "") {
  if (row?.is_my) return "My";
  const label = String(
    row?.member_original_trust_name ||
    row?.trust_name ||
    row?.trustName ||
    row?.trust_title ||
    currentTrustName ||
    "Others"
  ).trim();
  return label || "Others";
}

function matchesMemberSearch(member = {}, term = "") {
  const query = String(term || "").trim().toLowerCase();
  if (!query) return true;
  return [member.name, member.company_name, member.mobile, member.email, member.membership_number, member.role]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(query));
}

function ModuleHeader({ onBack, onMenu }) {
  return (
    <div className="module-page-header">
      <button type="button" className="member-profile-back module-page-back" onClick={onBack} aria-label="Go back">
        <ArrowLeft size={24} />
      </button>
      <div className="module-page-copy">
        <h2>Member Profile</h2>
      </div>
      <button type="button" className="module-page-menu" onClick={onMenu} aria-label="Open sidebar">
        <Menu size={18} />
      </button>
    </div>
  );
}

function MemberProfilePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams();
  const detailTopRef = useRef(null);
  const isMobileLayout = useMemo(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth <= 720;
  }, []);
  const routeSelectedMember = location.state?.member || null;
  const routeSearchParams = useMemo(() => new URLSearchParams(location.search || ""), [location.search]);
  const trust = useMemo(() => getSelectedTrust(), []);
  const userId = useMemo(() => getUserId(), []);
  const routeRegId = String(params.regId || "").trim();
  const routeMemberId = String(routeSearchParams.get("memberId") || "").trim();
  const cacheKey = useMemo(() => `member-profile:list:${trust.id}:${userId}`, [trust.id, userId]);
  const cachedPayload = useMemo(() => peekCachedQuery(cacheKey), [cacheKey]);
  const stalePayload = useMemo(() => peekStaleCachedQuery(cacheKey), [cacheKey]);
  const detailCacheKey = useMemo(() => `member-profile:${routeRegId || routeMemberId}`, [routeRegId, routeMemberId]);
  const cachedDetailPayload = useMemo(() => peekCachedQuery(detailCacheKey), [detailCacheKey]);
  const staleDetailPayload = useMemo(() => peekStaleCachedQuery(detailCacheKey), [detailCacheKey]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [memberGroup, setMemberGroup] = useState("my");
  const [sortBy, setSortBy] = useState("name_asc");
  const [roleFilter, setRoleFilter] = useState("all");
  const [listPage, setListPage] = useState(1);
  const [viewMode, setViewMode] = useState(() => (isMobileLayout ? "list" : "list"));
  const [selectedId, setSelectedId] = useState(() => {
    if (isMobileLayout) return "";
    const persistedSelection = routeRegId || readSelection(["selected_reg_id", "member_reg_id", "reg_id"]);
    if (persistedSelection) return persistedSelection;
    const cachedItems = cachedPayload?.registeredMembers || [];
    return String(cachedItems[cachedItems.length - 1]?.id || "");
  });
  const effectiveSelectedId = routeRegId || selectedId;
  const effectiveMemberId = routeMemberId;
  const [payload, setPayload] = useState(() => cachedPayload || stalePayload || { data: [], registeredMembers: [] });
  const [permissions, setPermissions] = useState(() => cachedPayload?.permissions || stalePayload?.permissions || {
    can_view: false,
    can_add: false,
    can_edit: false,
    can_delete: false
  });
  const [permissionsLoaded, setPermissionsLoaded] = useState(Boolean(cachedPayload?.permissions || stalePayload?.permissions));
  const [detail, setDetail] = useState(() => {
    const cachedDetail = cachedDetailPayload?.data || staleDetailPayload?.data || null;
    if (!cachedDetail) {
      return routeSelectedMember ? { member: routeSelectedMember, regMember: null, profile: null } : null;
    }
    return {
      ...cachedDetail,
      regMember: cachedDetail.regMember ? normalizeDetailRegMember(cachedDetail.regMember) : null
    };
  });
  const [detailLoading, setDetailLoading] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formState, setFormState] = useState({});
  const [showPicker, setShowPicker] = useState(false);
  const [pickerStage, setPickerStage] = useState("mobile-search");
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerFilter, setPickerFilter] = useState("all");
  const [pickerSortBy, setPickerSortBy] = useState("name_asc");
  const [mobileSearch, setMobileSearch] = useState("");
  const [mobileSearchRequested, setMobileSearchRequested] = useState(false);
  const [mobileSearchLoading, setMobileSearchLoading] = useState(false);
  const [mobileSearchApiResults, setMobileSearchApiResults] = useState([]);
  const [mobileSearchMeta, setMobileSearchMeta] = useState({ count: 0, registeredCount: 0 });
  const [registerCandidate, setRegisterCandidate] = useState(null);
  const [memberCreateMode, setMemberCreateMode] = useState("create-new");
  const [registerForm, setRegisterForm] = useState({ membership_number: "", role: "", joined_date: "", is_active: true });
  const [newMemberForm, setNewMemberForm] = useState({
    name: "",
    mobile: "",
    email: "",
    company_name: "",
    address_home: "",
    address_office: "",
    resident_landline: "",
    office_landline: ""
  });
  const [pickerDirectory, setPickerDirectory] = useState([]);
  const [pickerDirectoryHasMore, setPickerDirectoryHasMore] = useState(true);
  const [pickerDirectoryLoading, setPickerDirectoryLoading] = useState(false);
  const [pickerDirectoryLoaded, setPickerDirectoryLoaded] = useState(false);
  const [pickerDirectoryPage, setPickerDirectoryPage] = useState(1);
  const [roleInputMode, setRoleInputMode] = useState("existing");
  const [customRole, setCustomRole] = useState("");

  useEffect(() => {
    invalidateCache("member-profile:");
    invalidateCache("members-directory:");
  }, [trust.id, userId]);

  function resetPickerState() {
    setPickerStage("mobile-search");
    setRegisterCandidate(null);
    setMemberCreateMode("create-new");
    setRegisterForm({ membership_number: "", role: "", joined_date: "", is_active: true });
    setPickerSearch("");
    setMobileSearch("");
    setMobileSearchRequested(false);
    setMobileSearchLoading(false);
    setMobileSearchApiResults([]);
    setMobileSearchMeta({ count: 0, registeredCount: 0 });
    setPickerDirectory([]);
    setPickerDirectoryHasMore(true);
    setPickerDirectoryLoaded(false);
    setRoleInputMode("existing");
    setCustomRole("");
    setNewMemberForm({
      name: "",
      mobile: "",
      email: "",
      company_name: "",
      address_home: "",
      address_office: "",
      resident_landline: "",
      office_landline: ""
    });
  }

  function openMemberPicker() {
    resetPickerState();
    setShowPicker(true);
  }

  function closeMemberPicker() {
    setShowPicker(false);
    resetPickerState();
  }

  function handleModuleBack() {
    if (isMobileLayout && showDetailView) {
      setSelectedId("");
      setDetail(null);
      setEditMode(false);
      setViewMode("list");
      navigate("/member-profile", { replace: true, state: null });
      return;
    }
    navigate(-1);
  }

  useEffect(() => {
    let active = true;

    async function loadList() {
      try {
        if (!trust.id) throw new Error("Selected trust not found");
        invalidateCache(`member-profile:list:${trust.id}:${userId}`);
        invalidateCache(`member-profile:directory:${trust.id}:${userId}`);
        if (routeRegId || routeMemberId) {
          invalidateCache(`member-profile:${routeRegId || routeMemberId}`);
        }
        setLoading(!cachedPayload?.data && !stalePayload?.data);
        const allMembersResponse = await fetchMembersDirectory({ userId, trustId: trust.id });
        const allMembers = allMembersResponse.items || [];
        const registeredMembersResponse = await fetchRegisteredMembersDirectory(trust.id, userId);
        const registeredMembers = registeredMembersResponse.items || [];
        const trustPayload = await fetchExecutiveBodyByTrust(trust.id);
        if (!active) return;
        const memberById = new Map();
        const memberByMobile = new Map();
        const memberByEmail = new Map();
        for (const item of allMembers || []) {
          for (const key of buildMemberLookupKeys(item)) {
            if (!memberById.has(key)) memberById.set(key, item);
          }
          const mobileKey = normalizeMobileValue(item.mobile);
          if (mobileKey && !memberByMobile.has(mobileKey)) memberByMobile.set(mobileKey, item);
          const emailKey = normalizeEmailValue(item.email);
          if (emailKey && !memberByEmail.has(emailKey)) memberByEmail.set(emailKey, item);
        }
        const mergedMembers = registeredMembers.map((registeredRow) => {
          const candidateKeys = buildMemberLookupKeys(registeredRow);
          const memberRow = candidateKeys.map((key) => memberById.get(key)).find(Boolean)
            || memberByMobile.get(normalizeMobileValue(registeredRow.mobile))
            || memberByEmail.get(normalizeEmailValue(registeredRow.email))
            || {};
          const backendMemberType = String(registeredRow?.member_type || "").trim().toLowerCase();
          const memberType = (backendMemberType === "my" || backendMemberType === "others")
            ? backendMemberType
            : resolveMemberType(memberRow, trust.id);
          const finalName = String(
            memberRow?.name ||
            memberRow?.Name ||
            memberRow?.member_name ||
            memberRow?.members_name ||
            registeredRow?.name ||
            registeredRow?.Name ||
            registeredRow?.member_name ||
            registeredRow?.members_name ||
            ""
          ).trim();
          const finalMobile = memberRow.mobile || registeredRow?.mobile || "";

          return {
            ...memberRow,
            ...registeredRow,
            is_my: memberType === "my",
            member_type: memberType,
            is_editable: memberType === "my",
            is_registered: true,
            registration_id: registeredRow?.id || null,
            name: finalName,
            Name: finalName,
            member_name: finalName,
            members_name: finalName,
            membership_name: finalName,
            full_name: finalName,
            display_name: finalName,
            memberName: finalName,
            membersName: finalName,
            mobile: finalMobile,
            Mobile: finalMobile,
            email: memberRow.email || registeredRow?.email || "",
            company_name: memberRow.company_name || registeredRow?.company_name || "",
            membership_number: registeredRow?.membership_number || memberRow.membership_number || "",
            role: registeredRow?.role || memberRow.role || "",
            joined_date: registeredRow?.joined_date || memberRow.joined_date || null,
            is_active: registeredRow?.is_active !== false
          };
        });
        const nextPayload = {
          ...trustPayload,
          registeredMembers: mergedMembers
        };
        setPayload(nextPayload);
        setPermissions(registeredMembersResponse.permissions || allMembersResponse.permissions || { can_view: true, can_add: true, can_edit: true, can_delete: true });
        setPermissionsLoaded(true);
        primeCachedQuery(cacheKey, nextPayload, 15 * 60 * 1000);
        setError("");
        const defaultVisibleMembers = nextPayload.registeredMembers || [];
        if (!isMobileLayout) {
          const defaultId = selectedId || defaultVisibleMembers[defaultVisibleMembers.length - 1]?.id || "";
          if (defaultId && !selectedId) setSelectedId(defaultId);
        }
      } catch (fetchError) {
        if (!active) return;
        if (fetchError?.message === "You do not have view access for members") {
          setPermissions({ can_view: false, can_add: false, can_edit: false, can_delete: false });
          setPermissionsLoaded(true);
        }
        setError(fetchError.message || "Unable to load members");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadList();
    return () => {
      active = false;
    };
  }, [cacheKey, isMobileLayout, selectedId, trust.id, userId]);

  useEffect(() => {
    if (!showPicker || pickerDirectoryLoaded) return undefined;

    let active = true;
    async function loadInitialDirectory() {
      try {
        setPickerDirectoryLoading(true);
        const response = await fetchRegisteredMembersDirectory(trust.id, userId);
        if (!active) return;
        const initialItems = response.items || [];
        setPickerDirectory(initialItems);
        setPickerDirectoryHasMore(false);
        setPickerDirectoryLoaded(true);
        setPickerDirectoryPage(1);
      } catch (fetchError) {
        if (active) setError(fetchError.message || "Unable to load members");
      } finally {
        if (active) setPickerDirectoryLoading(false);
      }
    }

    loadInitialDirectory();
    return () => {
      active = false;
    };
  }, [pickerDirectoryLoaded, showPicker]);

  useEffect(() => {
    let active = true;

    async function loadDetail() {
      try {
        if (effectiveSelectedId || effectiveMemberId) {
          invalidateCache(`member-profile:${effectiveSelectedId || effectiveMemberId}`);
        }
        const nextDetail = await fetchMemberProfileView({ regId: effectiveSelectedId, memberId: effectiveMemberId || effectiveSelectedId });
        if (!active) return;
        setDetail({
          ...nextDetail,
          regMember: nextDetail.regMember ? normalizeDetailRegMember(nextDetail.regMember) : null
        });
        setError("");
        hydrateEditForm(nextDetail);
        setEditMode(false);
      } catch (fetchError) {
        if (!active) return;
        setError(fetchError.message || "Unable to load member profile");
      } finally {
        if (active) setDetailLoading(false);
      }
    }

    if (!effectiveSelectedId) {
      setDetail(routeSelectedMember ? { member: routeSelectedMember, regMember: null, profile: null } : null);
      setDetailLoading(false);
      return () => {
        active = false;
      };
    }

    if (!cachedDetailPayload && !staleDetailPayload) {
      setDetailLoading(false);
    }
    loadDetail();
    return () => {
      active = false;
    };
  }, [cachedDetailPayload, effectiveMemberId, effectiveSelectedId, routeSelectedMember, staleDetailPayload]);

  useEffect(() => {
    if (isMobileLayout && !routeRegId && !routeMemberId && !selectedId) {
      setViewMode("list");
      setDetail(null);
      return;
    }
    if (effectiveSelectedId) {
      setViewMode("detail");
      window.localStorage.setItem("selected_reg_id", String(effectiveSelectedId));
      window.requestAnimationFrame(() => {
        detailTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [effectiveSelectedId, isMobileLayout, routeMemberId, routeRegId, selectedId]);

  useEffect(() => {
    if (routeRegId && routeRegId !== selectedId) {
      setSelectedId(routeRegId);
      setViewMode("detail");
    }
  }, [routeRegId, selectedId]);

  const members = useMemo(() => {
    const items = payload.registeredMembers || [];
    const query = search.trim().toLowerCase();
    return items
      .map((item) => decorateMember(item, trust.id))
      .filter((item) => {
        if (!query) return true;
        return [item.name, item.mobile, item.membership_number, item.role, item.company_name]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query));
      });
  }, [payload.registeredMembers, search, trust.id]);

  const roleCounts = useMemo(() => {
    const counts = new Map();
    for (const item of members) {
      const role = String(item.role || "").trim();
      if (!role) continue;
      counts.set(role, (counts.get(role) || 0) + 1);
    }
    return [...counts.entries()]
      .sort(([left], [right]) => compareStrings(left, right))
      .map(([role, count]) => ({ role, count }));
  }, [members]);

  const roleOptions = useMemo(() => {
    return roleCounts;
  }, [roleCounts]);

  const memberTrustStats = useMemo(() => ({
    currentTrustId: normalizeId(trust.id),
    total: members.length,
    my: members.filter((item) => item.is_my).length,
    others: members.filter((item) => !item.is_my).length,
    othersSample: members.filter((item) => !item.is_my).slice(0, 20).map((item) => ({
      reg_id: item.id || null,
      members_id: item.members_id || null,
      name: item.name || "",
      member_trust_id: normalizeId(item.trust_id)
    }))
  }), [members, trust.id]);
  const myMembers = useMemo(() => members.filter((item) => item.is_my), [members]);
  const otherMembers = useMemo(() => members.filter((item) => !item.is_my), [members]);
  const visibleMembers = useMemo(() => {
    if (memberGroup === "my") return myMembers;
    if (memberGroup === "others") return otherMembers;
    return members;
  }, [memberGroup, members, myMembers, otherMembers]);

  const sortedMembers = useMemo(() => {
    const filtered = roleFilter === "all"
      ? visibleMembers
      : visibleMembers.filter((item) => String(item.role || "").trim().toLowerCase() === String(roleFilter).trim().toLowerCase());
    return [...filtered].sort((left, right) => compareMembers(left, right, sortBy));
  }, [roleFilter, sortBy, visibleMembers]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(sortedMembers.length / pageSize));
  const safePage = Math.min(listPage, totalPages);
  const pagedMembers = sortedMembers.slice((safePage - 1) * pageSize, safePage * pageSize);

  const selectedMember = sortedMembers.find((item) => String(item.id) === String(effectiveSelectedId)) || null;
  const resolvedSelectedMember = selectedMember || sortedMembers[0] || null;
  const regMember = detail?.regMember || resolvedSelectedMember || {};
  const member = detail?.member || {};
  const profile = buildResolvedProfile(detail);
  const isEditing = editMode;
  const currentGroupLabel = memberGroup === "my" ? "My Members" : "Others Members";
  const currentGroupCount = memberGroup === "my" ? myMembers.length : otherMembers.length;
  const totalMemberCount = myMembers.length + otherMembers.length;
  const showDetailView = viewMode === "detail" && Boolean(resolvedSelectedMember) && (!isMobileLayout || Boolean(effectiveSelectedId));
  const canViewMembers = permissions.can_view;
  const canAddMember = permissions.can_add;
  const canEditMember = permissions.can_edit;
  const canEditRegistration = canEditMember;
  const canEditPersonalDetails = canEditMember && Boolean(resolvedSelectedMember?.is_my ?? selectedMember?.is_my ?? memberGroup === "my");
  const canDeleteMember = permissions.can_delete;

  useEffect(() => {
    if (sortedMembers.length === 0) {
      if (effectiveSelectedId) setSelectedId("");
      setDetail(null);
      setEditMode(false);
      return;
    }

    const hasValidSelection = sortedMembers.some((item) => String(item.id) === String(effectiveSelectedId));
    if (!hasValidSelection) {
      if (isMobileLayout && !routeRegId && !routeMemberId) {
        setViewMode("list");
        setDetail(null);
        return;
      }
      const nextSelectedId = String(sortedMembers[0]?.id || "");
      if (nextSelectedId) {
        setSelectedId(nextSelectedId);
        window.localStorage.setItem("selected_reg_id", nextSelectedId);
        setViewMode("detail");
      }
    }
  }, [effectiveSelectedId, isMobileLayout, routeMemberId, routeRegId, sortedMembers]);

  function hydrateEditForm(sourceDetail = detail) {
    const nextDetail = sourceDetail || {};
    const nextProfile = buildResolvedProfile(nextDetail);
    const memberSource = nextDetail.member || nextDetail.regMember || routeSelectedMember || {};
    const resolvedRole = String(nextDetail.regMember?.role || memberSource.role || "").trim();
    setFormState({
      membership_number: nextDetail.regMember?.membership_number || memberSource.membership_number || "",
      role: resolvedRole || "",
      joined_date: nextDetail.regMember?.joined_date || memberSource.joined_date || "",
      is_active: nextDetail.regMember?.is_active !== false,
      name: nextDetail.member?.name || nextDetail.regMember?.name || memberSource.name || "",
      mobile: nextDetail.member?.mobile || nextDetail.regMember?.mobile || memberSource.mobile || "",
      email: nextDetail.member?.email || memberSource.email || "",
      resident_landline: nextDetail.member?.resident_landline || memberSource.resident_landline || "",
      office_landline: nextDetail.member?.office_landline || memberSource.office_landline || "",
      address_home: nextDetail.member?.address_home || memberSource.address_home || "",
      address_office: nextDetail.member?.address_office || memberSource.address_office || "",
      company_name: nextDetail.member?.company_name || memberSource.company_name || "",
      gender: nextProfile.gender || "",
      date_of_birth: nextProfile.date_of_birth || "",
      blood_group: nextProfile.blood_group || "",
      marital_status: nextProfile.marital_status || "",
      nationality: nextProfile.nationality || "",
      aadhaar_id: nextProfile.aadhaar_id || "",
      emergency_contact_name: nextProfile.emergency_contact_name || "",
      emergency_contact_number: nextProfile.emergency_contact_number || "",
      spouse_name: nextProfile.spouse_name || "",
      spouse_contact: nextProfile.spouse_contact || "",
      no_of_children: String(nextProfile.no_of_children ?? 0),
      facebook: nextProfile.facebook || "",
      twitter: nextProfile.twitter || "",
      instagram: nextProfile.instagram || "",
      linkedin: nextProfile.linkedin || "",
      whatsapp: nextProfile.whatsapp || "",
      profile_photo_url: nextProfile.profile_photo_url || ""
    });
    setRoleInputMode("existing");
    setCustomRole("");
  }
  const loadMorePickerMembers = async () => {
    return;
  };
  const pickerMembers = useMemo(() => {
    const source = pickerDirectory || [];
      const filtered = source
        .map((item) => decorateMember(item, trust.id))
        .map((item) => ({ ...item, trust_label: getMemberTrustLabel(item, trust.name) }))
      .filter((item) => {
        if (pickerFilter === "my" && !item.is_my) return false;
        if (pickerFilter === "others" && item.is_my) return false;
        return matchesMemberSearch(item, pickerSearch);
      });
    return filtered.sort((left, right) => compareMembers(left, right, pickerSortBy));
  }, [pickerDirectory, pickerFilter, pickerSearch, pickerSortBy, trust.id]);
  const pickerPageSize = MEMBER_PICKER_PAGE_SIZE;
  const pickerTotalPages = Math.max(1, Math.ceil(pickerMembers.length / pickerPageSize));
  const safePickerPage = Math.min(pickerDirectoryPage, pickerTotalPages);
  const pagedPickerMembers = pickerMembers.slice((safePickerPage - 1) * pickerPageSize, safePickerPage * pickerPageSize);
  const pickerAllCount = (pickerDirectory || []).length;
  const pickerMyCount = (pickerDirectory || []).filter((item) => decorateMember(item, trust.id).is_my).length;
  const pickerOthersCount = pickerAllCount - pickerMyCount;
  const normalizedMobileSearch = String(mobileSearch || "").replace(/\D+/g, "").slice(0, 10);
  const canCheckMobileSearch = normalizedMobileSearch.length === 10;
  useEffect(() => {
    setPickerDirectoryPage(1);
  }, [pickerFilter, pickerSearch, pickerSortBy, showPicker, pickerStage]);

  useEffect(() => {
    setListPage(1);
  }, [memberGroup, roleFilter, sortBy, search]);

  useEffect(() => {
    if (!showPicker || pickerStage !== "select") return;
    const maxPage = Math.max(1, Math.ceil(pickerMembers.length / pickerPageSize));
    if (pickerDirectoryPage > maxPage) setPickerDirectoryPage(maxPage);
  }, [pickerDirectoryPage, pickerMembers.length, pickerPageSize, pickerStage, showPicker]);
  const mobileSearchResults = useMemo(() => {
    return [...mobileSearchApiResults].sort((left, right) => compareMembers(left, right, "name_asc"));
  }, [mobileSearchApiResults]);
  const hasExactMobileMatch = mobileSearchResults.length > 0;

  async function handleMobileMemberCheck() {
    if (!canCheckMobileSearch) return;
    setMobileSearchLoading(true);
    try {
      const response = await searchMembersByMobile({
        mobile: normalizedMobileSearch,
        trustId: trust.id,
        userId
      });
      setMobileSearchApiResults(response.items || []);
      setMobileSearchMeta(response.meta || { count: 0, registeredCount: 0 });
      setMobileSearchRequested(true);
      setError("");
    } catch (searchError) {
      setMobileSearchApiResults([]);
      setMobileSearchMeta({ count: 0, registeredCount: 0 });
      setMobileSearchRequested(true);
      setError(searchError.message || "Unable to search member by mobile");
    } finally {
      setMobileSearchLoading(false);
    }
  }

  function handleUseExistingMember(item) {
    setRegisterCandidate(item);
    setMemberCreateMode("use-existing");
    setNewMemberForm({
      name: item.name || "",
      mobile: item.mobile || "",
      email: item.email || "",
      company_name: item.company_name || "",
      address_home: item.address_home || "",
      address_office: item.address_office || "",
      resident_landline: item.resident_landline || "",
      office_landline: item.office_landline || ""
    });
    setRegisterForm({
      membership_number: item.membership_number || "",
      role: item.role || "",
      joined_date: item.joined_date || "",
      is_active: item.is_active !== false
    });
    setPickerStage("create-form");
  }

  function handleCreateNewMemberFromSearch(item = null) {
    const source = item || mobileSearchResults[0] || {};
    setRegisterCandidate(null);
    setMemberCreateMode("create-new");
    setNewMemberForm({
      name: "",
      mobile: source.mobile || normalizedMobileSearch || "",
      email: "",
      company_name: "",
      address_home: "",
      address_office: "",
      resident_landline: "",
      office_landline: ""
    });
    setRegisterForm({
      membership_number: "",
      role: "",
      joined_date: "",
      is_active: true
    });
    setPickerStage("create-form");
  }

  useEffect(() => {
    if (!sortedMembers.length) {
      if (selectedId) setSelectedId("");
      setDetail(null);
      return;
    }
    const stillVisible = sortedMembers.some((item) => String(item.id) === String(selectedId));
    if (!stillVisible) {
      if (isMobileLayout && !routeRegId && !routeMemberId) {
        setSelectedId("");
        setDetail(null);
        setViewMode("list");
      } else {
        setSelectedId(sortedMembers[sortedMembers.length - 1]?.id || "");
      }
      setError("");
    }
  }, [isMobileLayout, routeMemberId, routeRegId, selectedId, sortedMembers]);

  useEffect(() => {
    if (!visibleMembers.length) {
      setDetail(null);
      setViewMode("list");
      return;
    }
    if (memberGroup === "my" && myMembers.length === 0) {
      setMemberGroup("others");
    }
    if (memberGroup === "others" && otherMembers.length === 0) {
      setMemberGroup("my");
    }
  }, [memberGroup, myMembers.length, otherMembers.length, visibleMembers.length]);

  useEffect(() => {
    if (editMode && !canEditRegistration) {
      setEditMode(false);
    }
  }, [canEditRegistration, editMode]);

  async function handleSave() {
    if (!selectedMember?.members_id && !regMember?.id) return;
    setSaving(true);
    try {
      const resolvedRole = roleInputMode === "custom" ? customRole.trim() : String(formState.role || "").trim();
      const [memberUpdated, registrationUpdated] = await Promise.all([
        canEditPersonalDetails && selectedMember?.members_id
          ? updateMemberProfile(selectedMember.members_id, formState)
          : Promise.resolve(null),
        canEditRegistration && regMember?.id
          ? updateRegisteredMember(regMember.id, {
              membership_number: formState.membership_number,
              role: resolvedRole,
              joined_date: formState.joined_date,
              is_active: formState.is_active !== false
            })
          : Promise.resolve(null)
      ]);
      setDetail((current) => ({
        ...(current || {}),
        member: memberUpdated?.member ? { ...(current?.member || {}), ...memberUpdated.member } : (current?.member || {}),
        profile: memberUpdated?.profile ? { ...(current?.profile || {}), ...memberUpdated.profile } : (current?.profile || {}),
        regMember: registrationUpdated ? { ...(current?.regMember || {}), ...registrationUpdated } : (current?.regMember || {})
      }));
      setEditMode(false);
    } catch (saveError) {
      setError(saveError.message || "Unable to save member");
    } finally {
      setSaving(false);
    }
  }

  function handleStartEdit() {
    if (!canEditRegistration) return;
    hydrateEditForm(detail);
    setRoleInputMode("existing");
    setCustomRole("");
    setEditMode(true);
  }

  function handleCancelEdit() {
    hydrateEditForm(detail);
    setEditMode(false);
  }

  async function handleRegisterExisting() {
    const targetMemberId = registerCandidate?.members_id || registerCandidate?.id || "";
    if (!targetMemberId) return;
    setSaving(true);
    try {
      const updated = await registerExistingMember({
        trustId: trust.id,
        memberId: targetMemberId,
        membership_number: registerForm.membership_number,
        role: registerForm.role,
        joined_date: registerForm.joined_date,
        is_active: registerForm.is_active
      });
      setPayload((current) => {
        const nextItem = {
          ...(registerCandidate || {}),
          ...(updated || {}),
          id: updated?.id || registerCandidate?.registration_id || registerCandidate?.id || "",
          registration_id: updated?.id || registerCandidate?.registration_id || registerCandidate?.id || "",
          members_id: updated?.members_id || registerCandidate?.members_id || registerCandidate?.id || "",
          membership_number: updated?.membership_number || registerForm.membership_number || "",
          role: updated?.role || registerForm.role || "",
          joined_date: updated?.joined_date || registerForm.joined_date || "",
          is_active: updated?.is_active !== false,
          is_registered: true,
          mobile: registerCandidate?.mobile || "",
          name: registerCandidate?.name || "",
          company_name: registerCandidate?.company_name || "",
          email: registerCandidate?.email || "",
          address_home: registerCandidate?.address_home || "",
          address_office: registerCandidate?.address_office || "",
          resident_landline: registerCandidate?.resident_landline || "",
          office_landline: registerCandidate?.office_landline || "",
          is_my: registerCandidate?.is_my === true,
          member_type: registerCandidate?.member_type || "others",
          is_editable: registerCandidate?.is_editable === true
        };
        const nextKey = getRegisteredMemberKey(nextItem);
        const nextRegisteredMembers = [
          nextItem,
          ...((current?.registeredMembers || []).filter((item) => getRegisteredMemberKey(item) !== nextKey))
        ];
        return {
          ...(current || {}),
          registeredMembers: nextRegisteredMembers
        };
      });
      setRegisterCandidate(null);
      setMobileSearch(String(registerCandidate?.mobile || "").replace(/\D+/g, "").slice(0, 10));
      setMobileSearchRequested(true);
      setPickerStage("mobile-search");
      setDetail((current) => (current ? { ...current, regMember: updated } : current));
    } catch (saveError) {
      setError(saveError.message || "Unable to register member");
    } finally {
      setSaving(false);
    }
  }

  function handleProfilePhotoChange(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result || "");
      setFormState((current) => ({ ...current, profile_photo_url: value }));
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateMember() {
    setSaving(true);
    try {
      const existingMemberId = registerCandidate?.members_id || registerCandidate?.id || "";
      const created = registerCandidate
        ? {
            ...registerCandidate,
            members_id: existingMemberId
          }
        : await createMember({
            ...newMemberForm,
            trustId: trust.id
          });

      if (!created?.members_id) throw new Error(registerCandidate ? "Existing member not found" : "Member creation failed");

      const registered = await registerExistingMember({
        trustId: trust.id,
        memberId: created.members_id,
        membership_number: registerForm.membership_number,
        role: registerForm.role,
        joined_date: registerForm.joined_date,
        is_active: registerForm.is_active
      });
      const createdMobile = String(created.mobile || newMemberForm.mobile || "").replace(/\D+/g, "").slice(0, 10);
      const mergedRegisteredMember = {
        ...created,
        ...registered,
        id: registered?.id || created?.registration_id || created?.id || "",
        registration_id: registered?.id || created?.registration_id || created?.id || "",
        members_id: registered?.members_id || created?.members_id || "",
        mobile: created.mobile || newMemberForm.mobile || "",
        name: created.name || newMemberForm.name || "",
        company_name: created.company_name || newMemberForm.company_name || "",
        address_home: created.address_home || newMemberForm.address_home || "",
        address_office: created.address_office || newMemberForm.address_office || "",
        resident_landline: created.resident_landline || newMemberForm.resident_landline || "",
        office_landline: created.office_landline || newMemberForm.office_landline || "",
        email: created.email || newMemberForm.email || "",
        is_my: true,
        member_type: "my",
        is_editable: true
      };
      setPayload((current) => ({
        ...(current || {}),
        registeredMembers: [
          mergedRegisteredMember,
          ...((current?.registeredMembers || []).filter((item) => getRegisteredMemberKey(item) !== getRegisteredMemberKey(mergedRegisteredMember)))
        ]
      }));
      setRegisterCandidate(null);
      setMobileSearch(createdMobile);
      setMobileSearchRequested(Boolean(createdMobile));
      setPickerStage("mobile-search");
      setSelectedId(registered?.id || "");
    } catch (saveError) {
      setError(saveError.message || "Unable to create member");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageShell title="Member Profile" headerContent={({ openMobileSidebar }) => <ModuleHeader onBack={handleModuleBack} onMenu={openMobileSidebar} />}>
      <section className="member-profile-page">
        <div className={`member-profile-grid ${routeRegId ? "detail-route" : ""} ${showDetailView ? "mobile-detail" : ""} ${viewMode === "list" ? "mobile-list" : ""}`}>
          <aside className="member-profile-sidebar">
            <div className="member-profile-sidebar-head">
              <h2>{currentGroupLabel}</h2>
              <span>{totalMemberCount}</span>
            </div>
            <div className="member-profile-stats">
              <button
                type="button"
                className={`member-stat-chip my ${memberGroup === "my" ? "active" : ""}`}
                onClick={() => {
                  setMemberGroup("my");
                  setListPage(1);
                  const nextMember = myMembers[0] || null;
                  if (nextMember) {
                    setSelectedId(nextMember.id);
                    setViewMode("detail");
                    window.localStorage.setItem("selected_reg_id", String(nextMember.id));
                    navigate(`/member-profile/${nextMember.id}?memberId=${encodeURIComponent(nextMember.members_id || nextMember.member_id || nextMember.id || "")}`, {
                      replace: true,
                      state: { member: nextMember }
                    });
                  }
                }}
              >
                <strong>My</strong>
                <span>{myMembers.length}</span>
              </button>
              <button
                type="button"
                className={`member-stat-chip others ${memberGroup === "others" ? "active" : ""}`}
                onClick={() => {
                  setMemberGroup("others");
                  setListPage(1);
                  const nextMember = otherMembers[0] || null;
                  if (nextMember) {
                    setSelectedId(nextMember.id);
                    setViewMode("detail");
                    window.localStorage.setItem("selected_reg_id", String(nextMember.id));
                    navigate(`/member-profile/${nextMember.id}?memberId=${encodeURIComponent(nextMember.members_id || nextMember.member_id || nextMember.id || "")}`, {
                      replace: true,
                      state: { member: nextMember }
                    });
                  }
                }}
              >
                <strong>Others</strong>
                <span>{otherMembers.length}</span>
              </button>
            </div>

            <label className="member-profile-search">
              <Search size={18} />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setListPage(1);
                }}
                placeholder="Search member..."
              />
            </label>

            <label className="member-role-control">
              <span>Role</span>
              <select
                value={roleFilter}
                onChange={(event) => {
                  setRoleFilter(event.target.value);
                  setListPage(1);
                }}
              >
                <option value="all">All Roles ({members.length})</option>
                {roleOptions.map(({ role, count }) => (
                  <option key={role} value={role}>
                    {role} ({count})
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className="member-add-btn"
              onClick={openMemberPicker}
              disabled={!canAddMember}
              title={!canAddMember ? "You do not have add access for members" : ""}
            >
              <Plus size={18} />
              <span>Add a Member</span>
            </button>

            <label className="member-sort-control">
              <span>Sort By</span>
              <select value={sortBy} onChange={(event) => { setSortBy(event.target.value); setListPage(1); }}>
                <option value="name_asc">Name A-Z</option>
                <option value="name_desc">Name Z-A</option>
                <option value="membership_asc">Membership No Asc</option>
                <option value="membership_desc">Membership No Desc</option>
              </select>
            </label>

            <div className="member-profile-list">
              {pagedMembers.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`member-list-item ${String(item.id) === String(selectedId) ? "active" : ""}`}
                  onClick={() => {
                    setSelectedId(item.id);
                    window.localStorage.setItem("selected_reg_id", String(item.id));
                    navigate(`/member-profile/${item.id}?memberId=${encodeURIComponent(item.members_id || item.member_id || item.id || "")}`, {
                      replace: true,
                      state: { member: item }
                    });
                  }}
                >
                  <div className="member-list-avatar">{initials(getDisplayMemberName(item))}</div>
                  <div className="member-list-copy">
                    <strong>{getDisplayMemberName(item) || "Unnamed Member"}</strong>
                    <span>{item.company_name || item.role || "Member"}</span>
                  </div>
                  <small>{item.is_my ? "My" : (item.member_original_trust_name || item.trust_name || item.trust_label || trust.name || "Others")}</small>
                </button>
              ))}
            </div>

            <div className="member-profile-pagination">
              <button type="button" onClick={() => setListPage((value) => Math.max(1, value - 1))} disabled={safePage <= 1}>Prev</button>
              <span>Page {safePage} / {totalPages}</span>
              <button type="button" onClick={() => setListPage((value) => Math.min(totalPages, value + 1))} disabled={safePage >= totalPages}>Next</button>
            </div>
          </aside>

          <section className="member-profile-main" ref={detailTopRef}>
            {error ? (
              <div className="member-profile-panel loading">{error}</div>
            ) : (
              <>
                {permissionsLoaded && !canViewMembers ? (
                  <div className="member-profile-panel loading">You do not have view access for members.</div>
                ) : (
                  <>
                {showDetailView ? (
                <div className="member-profile-card">
                  <div className="member-profile-card-top">
                    <button
                      type="button"
                    className="member-detail-back-btn member-card-back-btn"
                    onClick={() => {
                      setSelectedId("");
                      setViewMode("list");
                      setEditMode(false);
                      setDetail(null);
                      navigate("/member-profile", { replace: true, state: null });
                    }}
                  >
                      <ArrowLeft size={16} />
                      <span>Back</span>
                    </button>
                    <div className="member-profile-avatar-lg">{initials(getDisplayMemberName(member) || getDisplayMemberName(regMember) || getDisplayMemberName(routeSelectedMember))}</div>
                    <div className="member-profile-title">
                      <h2>{getDisplayMemberName(member) || getDisplayMemberName(regMember) || getDisplayMemberName(routeSelectedMember) || "Unnamed Member"}</h2>
                      <p>Member Profile</p>
                    </div>
                    <div className="member-profile-actions">
                      <span className={`status-chip ${regMember.is_active === false ? "inactive" : "active"}`}>{regMember.is_active === false ? "Inactive" : "Active"}</span>
                    </div>
                  </div>
                </div>
                ) : null}

                {showDetailView ? (
                <div className="member-profile-details">
                  <div className="section-head">
                    <h3>Profile Details</h3>
                    <div className="profile-actions-row">
                      {isEditing && canEditRegistration ? (
                        <>
                          <button
                            type="button"
                            className="cancel-btn"
                            onClick={handleCancelEdit}
                            disabled={saving}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="edit-btn"
                            onClick={handleSave}
                            disabled={saving || !canEditRegistration}
                          >
                            <Pencil size={16} />
                            {saving ? "Saving..." : "Save Details"}
                          </button>
                        </>
                      ) : (
                        canEditRegistration ? (
                          <button
                            type="button"
                            className="edit-btn"
                            onClick={handleStartEdit}
                            disabled={!canEditRegistration}
                          >
                            <Pencil size={16} />
                            Edit Details
                          </button>
                        ) : null
                      )}
                    </div>
                  </div>

                  {isEditing && canEditPersonalDetails ? (
                    <div className="detail-card">
                      <div className="profile-photo-edit-head">
                        <h4>Profile Photo</h4>
                        <span className="profile-photo-limit">Max file size: 25 KB</span>
                      </div>
                      <label
                        className="profile-photo-dropzone"
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          const file = event.dataTransfer.files?.[0];
                          if (file) handleProfilePhotoChange(file);
                        }}
                      >
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(event) => handleProfilePhotoChange(event.target.files?.[0])}
                        />
                        <div className="profile-photo-preview">
                          {formState.profile_photo_url ? (
                            <img src={formState.profile_photo_url} alt="Profile preview" />
                          ) : (
                            <span>Upload Photo</span>
                          )}
                        </div>
                      </label>
                    </div>
                  ) : null}

                  <div className="detail-card">
                    <div className="detail-card-head">
                      <h4>Registration</h4>
                      <p>Trust registration and membership status</p>
                    </div>
                    <div className="form-grid two-col">
                      {isEditing && canEditRegistration ? (
                        <>
                          <InputField label="Membership Number" value={formState.membership_number || ""} onChange={(value) => setFormState((current) => ({ ...current, membership_number: value }))} />
                          <div className="profile-field role-picker-field">
                            <span>Role</span>
                            <select
                              value={roleInputMode === "custom" ? "__custom__" : (formState.role || "")}
                              onChange={(event) => {
                                const nextValue = event.target.value;
                                if (nextValue === "__custom__") {
                                  setRoleInputMode("custom");
                                  setCustomRole((current) => current || String(formState.role || ""));
                                  return;
                                }
                                setRoleInputMode("existing");
                                setCustomRole("");
                                setFormState((current) => ({ ...current, role: nextValue }));
                              }}
                            >
                              <option value="">Select role</option>
                              {roleOptions.map(({ role, count }) => (
                                <option key={role} value={role}>
                                  {role} ({count})
                                </option>
                              ))}
                              <option value="__custom__">+ Add New Role</option>
                            </select>
                            {roleInputMode === "custom" ? (
                              <input
                                type="text"
                                value={customRole}
                                onChange={(event) => {
                                  const nextValue = event.target.value;
                                  setCustomRole(nextValue);
                                  setFormState((current) => ({ ...current, role: nextValue }));
                                }}
                                placeholder="Enter new role"
                              />
                            ) : null}
                          </div>
                          <InputField
                            label="Joined Date"
                            type="date"
                            value={formState.joined_date || ""}
                            onOpenPicker={(input) => input?.showPicker?.()}
                            onChange={(value) => setFormState((current) => ({ ...current, joined_date: value }))}
                          />
                          <InputField
                            label="Profile Status"
                            type="select"
                            value={regMember.is_active === false ? "inactive" : "active"}
                            options={[
                              { label: "Active", value: "active" },
                              { label: "Inactive", value: "inactive" }
                            ]}
                            onChange={(value) => setFormState((current) => ({ ...current, is_active: value === "active" }))}
                          />
                        </>
                      ) : (
                        <>
                          <Field label="Membership Number" value={regMember.membership_number} />
                          <Field label="Role" value={regMember.role} />
                          <Field label="Joined Date" value={formatDate(regMember.joined_date)} />
                          <Field label="Profile Status" value={regMember.is_active === false ? "Inactive" : "Active"} />
                        </>
                      )}
                    </div>
                  </div>

                  <div className="detail-card">
                    <div className="detail-card-head">
                      <h4>Member Details</h4>
                      <p>Core contact and address information</p>
                    </div>
                    <div className="form-grid two-col">
                      {isEditing && canEditPersonalDetails ? (
                        <>
                          <InputField label="Name" value={formState.name || ""} onChange={(value) => setFormState((current) => ({ ...current, name: value }))} />
                          <TextOnlyField label="Mobile" value={formState.mobile || ""} onChange={(value) => setFormState((current) => ({ ...current, mobile: value }))} />
                          <InputField label="Email" value={formState.email || ""} onChange={(value) => setFormState((current) => ({ ...current, email: value }))} />
                          <TextOnlyField label="Resident Landline" value={formState.resident_landline || ""} onChange={(value) => setFormState((current) => ({ ...current, resident_landline: value }))} />
                          <TextOnlyField label="Office Landline" value={formState.office_landline || ""} onChange={(value) => setFormState((current) => ({ ...current, office_landline: value }))} />
                          <InputField label="Home Address" value={formState.address_home || ""} onChange={(value) => setFormState((current) => ({ ...current, address_home: value }))} full />
                          <InputField label="Office Address" value={formState.address_office || ""} onChange={(value) => setFormState((current) => ({ ...current, address_office: value }))} full />
                          <InputField label="Company Name" value={formState.company_name || ""} onChange={(value) => setFormState((current) => ({ ...current, company_name: value }))} />
                        </>
                      ) : (
                        <>
                          <Field label="Name" value={member.name || regMember.name || routeSelectedMember?.name} />
                          <Field label="Mobile" value={member.mobile || regMember.mobile || routeSelectedMember?.mobile} />
                          <Field label="Email" value={member.email || routeSelectedMember?.email} />
                          <Field label="Resident Landline" value={member.resident_landline || routeSelectedMember?.resident_landline} />
                          <Field label="Office Landline" value={member.office_landline || routeSelectedMember?.office_landline} />
                          <Field label="Home Address" value={member.address_home || routeSelectedMember?.address_home} full />
                          <Field label="Office Address" value={member.address_office || routeSelectedMember?.address_office} full />
                          <Field label="Company Name" value={member.company_name || routeSelectedMember?.company_name} />
                        </>
                      )}
                    </div>
                  </div>

                  <div className="detail-card">
                    <div className="detail-card-head">
                      <h4>Profile</h4>
                      <p>Personal and identity details</p>
                    </div>
                    <div className="profile-section-group">
                      <h5>Basic Details</h5>
                      <div className="form-grid two-col">
                      {isEditing && canEditPersonalDetails ? (
                        <>
                          <RadioGroupField
                            label="Gender"
                            value={formState.gender || ""}
                            onChange={(value) => setFormState((current) => ({ ...current, gender: value }))}
                            options={GENDER_OPTIONS}
                          />
                          <InputField label="Date of Birth" type="date" value={formState.date_of_birth || ""} onChange={(value) => setFormState((current) => ({ ...current, date_of_birth: value }))} />
                          <SelectField
                            label="Blood Group"
                            value={formState.blood_group || ""}
                            onChange={(value) => setFormState((current) => ({ ...current, blood_group: value }))}
                            options={BLOOD_GROUP_OPTIONS}
                          />
                          <SelectField
                            label="Marital Status"
                            value={formState.marital_status || ""}
                            onChange={(value) => setFormState((current) => ({ ...current, marital_status: value }))}
                            options={MARITAL_STATUS_OPTIONS}
                          />
                          <SelectField
                            label="Nationality"
                            value={formState.nationality || ""}
                            onChange={(value) => setFormState((current) => ({ ...current, nationality: value }))}
                            options={COUNTRY_OPTIONS}
                          />
                          </>
                        ) : (
                          <>
                            <Field label="Gender" value={profile.gender} />
                            <Field label="Date of Birth" value={formatDate(profile.date_of_birth)} />
                            <Field label="Blood Group" value={profile.blood_group} />
                            <Field label="Marital Status" value={profile.marital_status} />
                            <Field label="Nationality" value={profile.nationality} />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="profile-section-group">
                      <h5>Contact Details</h5>
                      <div className="form-grid two-col">
                      {isEditing && canEditPersonalDetails ? (
                        <>
                          <TextOnlyField label="WhatsApp" value={formState.whatsapp || ""} onChange={(value) => setFormState((current) => ({ ...current, whatsapp: value }))} />
                          <InputField label="Emergency Contact Name" value={formState.emergency_contact_name || ""} onChange={(value) => setFormState((current) => ({ ...current, emergency_contact_name: value }))} />
                          <TextOnlyField label="Emergency Contact Number" value={formState.emergency_contact_number || ""} onChange={(value) => setFormState((current) => ({ ...current, emergency_contact_number: value }))} />
                          </>
                        ) : (
                          <>
                            <Field label="WhatsApp" value={profile.whatsapp} />
                            <Field label="Emergency Contact Name" value={profile.emergency_contact_name} />
                            <Field label="Emergency Contact Number" value={profile.emergency_contact_number} />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="profile-section-group">
                      <h5>Identity Details</h5>
                      <div className="form-grid two-col">
                      {isEditing && canEditPersonalDetails ? (
                        <>
                          <InputField label="Spouse Name" value={formState.spouse_name || ""} onChange={(value) => setFormState((current) => ({ ...current, spouse_name: value }))} />
                            <TextOnlyField label="Spouse Contact" value={formState.spouse_contact || ""} onChange={(value) => setFormState((current) => ({ ...current, spouse_contact: value }))} />
                            <TextOnlyField label="No. of Children" value={formState.no_of_children || "0"} maxLength={2} onChange={(value) => setFormState((current) => ({ ...current, no_of_children: value }))} />
                            <InputField label="Aadhaar ID" value={formState.aadhaar_id || ""} onChange={(value) => setFormState((current) => ({ ...current, aadhaar_id: value }))} />
                          </>
                        ) : (
                          <>
                            <Field label="Spouse Name" value={profile.spouse_name} />
                            <Field label="Spouse Contact" value={profile.spouse_contact} />
                            <Field label="No. of Children" value={formatCount(profile.no_of_children)} />
                            <Field label="Aadhaar ID" value={profile.aadhaar_id} />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="profile-section-group">
                      <h5>Social Media Details</h5>
                      <div className="form-grid two-col">
                      {isEditing && canEditPersonalDetails ? (
                        <>
                          <InputField label="Facebook" value={formState.facebook || ""} onChange={(value) => setFormState((current) => ({ ...current, facebook: value }))} />
                          <InputField label="Twitter" value={formState.twitter || ""} onChange={(value) => setFormState((current) => ({ ...current, twitter: value }))} />
                          <InputField label="Instagram" value={formState.instagram || ""} onChange={(value) => setFormState((current) => ({ ...current, instagram: value }))} />
                          <InputField label="LinkedIn" value={formState.linkedin || ""} onChange={(value) => setFormState((current) => ({ ...current, linkedin: value }))} />
                        </>
                      ) : (
                        <>
                          <Field label="Facebook" value={profile.facebook} />
                          <Field label="Twitter" value={profile.twitter} />
                          <Field label="Instagram" value={profile.instagram} />
                          <Field label="LinkedIn" value={profile.linkedin} />
                        </>
                      )}
                      </div>
                    </div>

                    <div className="profile-section-group">
                      <h5>Profile Photo</h5>
                      <div className="form-grid two-col">
                        {isEditing && canEditPersonalDetails ? (
                          <InputField
                            label="Profile Photo URL"
                            value={formState.profile_photo_url || ""}
                            onChange={(value) => setFormState((current) => ({ ...current, profile_photo_url: value }))}
                            full
                          />
                        ) : (
                          <Field label="Profile Photo URL" value={profile.profile_photo_url} full />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
                ) : null}
                  </>
                )}
              </>
            )}
          </section>
        </div>

        {showPicker ? (
          <div className="member-picker-overlay" onClick={closeMemberPicker}>
            <div className="member-picker-modal" onClick={(event) => event.stopPropagation()}>
              {pickerStage === "mobile-search" ? (
                <>
                <div className="member-picker-head">
                    <div>
                      <h3>Members</h3>
                      <p>Manage registered members for the current trust.</p>
                    </div>
                    <button type="button" className="member-picker-close" onClick={closeMemberPicker} aria-label="Close picker">x</button>
                  </div>

                  <div className="member-mobile-search-card">
                    <h4>Search Member By Mobile</h4>
                    <label className="member-mobile-search-field">
                      <span>Mobile Number</span>
                      <input
                        value={mobileSearch}
                        onChange={(event) => {
                          setMobileSearch(String(event.target.value || "").replace(/\D+/g, "").slice(0, 10));
                          setMobileSearchRequested(false);
                          setMobileSearchApiResults([]);
                          setMobileSearchMeta({ count: 0, registeredCount: 0 });
                        }}
                        placeholder="Enter mobile number"
                        inputMode="numeric"
                        pattern="[0-9]*"
                      />
                    </label>
                    {canCheckMobileSearch ? (
                      <div className="member-mobile-search-actions">
                        <button
                          type="button"
                          className="member-picker-create-btn compact"
                          onClick={handleMobileMemberCheck}
                          disabled={mobileSearchLoading}
                        >
                        {mobileSearchLoading ? "Searching..." : "Search Member"}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {mobileSearchRequested ? (
                    <div className="member-picker-list">
                      <h4>Search Results{mobileSearchMeta.count ? ` (${mobileSearchMeta.count})` : ""}</h4>
                      {mobileSearchResults.length ? mobileSearchResults.map((item) => (
                        <div className="member-picker-item" key={item.id}>
                          <div className="member-picker-copy">
                            <div className="member-picker-title-row">
                              <strong>{item.name || "Unnamed Member"}</strong>
                          </div>
                          <p>{item.company_name || item.role || "Member"}</p>
                          <small>{item.mobile || "-"}</small>
                          </div>
                          <div className="member-picker-result-actions">
                            <button
                              type="button"
                              className="member-picker-action"
                              onClick={() => handleUseExistingMember(item)}
                            >
                              Use This Member
                            </button>
                            <button
                              type="button"
                              className="member-picker-secondary-action"
                              onClick={() => handleCreateNewMemberFromSearch(item)}
                            >
                              Add This Member
                            </button>
                          </div>
                        </div>
                      )) : <div className="member-picker-empty">No member found for this mobile number.</div>}

                      {!hasExactMobileMatch ? (
                        <div className="member-create-panel">
                          <div className="member-create-inline">
                            <p>No exact registered member found for this 10-digit mobile number.</p>
                            <button
                              type="button"
                              className="member-picker-create-btn compact"
                              onClick={() => {
                                setNewMemberForm((current) => ({
                                  ...current,
                                  mobile: normalizedMobileSearch
                                }));
                                setRegisterCandidate(null);
                                setPickerStage("create-form");
                              }}
                            >
                              Add This Member
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : pickerStage === "register" ? (
                <>
                  <div className="member-picker-head">
                    <div>
                      <h3>Register Member to Trust</h3>
                      <p>{registerCandidate?.name || "Selected member"}</p>
                    </div>
                    <button type="button" className="member-picker-close" onClick={closeMemberPicker} aria-label="Close picker">x</button>
                  </div>
                  <div className="member-register-summary">
                    <div className="member-register-chip"><span>Name</span><strong>{registerCandidate?.name || "-"}</strong></div>
                    <div className="member-register-chip"><span>Company</span><strong>{registerCandidate?.company_name || "-"}</strong></div>
                    <div className="member-register-chip"><span>Mobile</span><strong>{registerCandidate?.mobile || "-"}</strong></div>
                    <div className="member-register-chip"><span>Member Type</span><strong>{registerCandidate?.is_my ? "My" : (registerCandidate?.member_original_trust_name || registerCandidate?.trust_name || trust.name || "Others")}</strong></div>
                  </div>
                  <div className="member-register-grid">
                    <label className="member-create-field"><span>Membership Number</span><input value={registerForm.membership_number} onChange={(event) => setRegisterForm((current) => ({ ...current, membership_number: event.target.value }))} /></label>
                    <label className="member-create-field"><span>Role</span><select value={registerForm.role} onChange={(event) => setRegisterForm((current) => ({ ...current, role: event.target.value }))}><option value="">Select role</option><option value="app">app</option><option value="MEMBER">MEMBER</option><option value="+ Create New Role">+ Create New Role</option></select></label>
                    <label className="member-create-field">
                      <span>Joined Date</span>
                      <input
                        type="date"
                        value={registerForm.joined_date}
                        onClick={(event) => event.currentTarget.showPicker?.()}
                        onFocus={(event) => event.currentTarget.showPicker?.()}
                        onChange={(event) => setRegisterForm((current) => ({ ...current, joined_date: event.target.value }))}
                      />
                    </label>
                    <label className="member-create-field"><span>Status</span><select value={registerForm.is_active ? "active" : "inactive"} onChange={(event) => setRegisterForm((current) => ({ ...current, is_active: event.target.value === "active" }))}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
                  </div>
                  <div className="member-picker-actions">
                    <button type="button" className="member-picker-mobile-back" onClick={() => setPickerStage("mobile-search")}>Cancel</button>
                    <button type="button" className="member-picker-create-btn compact" onClick={handleRegisterExisting} disabled={saving}>{saving ? "Saving..." : "Save to Trust"}</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="member-picker-head">
                    <div>
                      <h3>{registerCandidate ? "Use This Member" : "Add This Member"}</h3>
                      <p>{registerCandidate ? "Member and profile details are locked. Only registration details can be edited." : "Enter new member details to continue."}</p>
                    </div>
                    <button type="button" className="member-picker-close" onClick={closeMemberPicker} aria-label="Close picker">x</button>
                  </div>

                  <div className="member-picker-mobile-back-row">
                    <button type="button" className="member-picker-mobile-back" onClick={() => setPickerStage("mobile-search")}>
                      <ArrowLeft size={18} />
                      <span>Back</span>
                    </button>
                  </div>

                  <div className="member-create-form">
                    <section className="member-create-section">
                      <h4>Members Table</h4>
                      <div className="member-create-grid">
                        <label className="member-create-field">
                          <span>Member Name *</span>
                          <input value={newMemberForm.name} onChange={(event) => setNewMemberForm((current) => ({ ...current, name: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Company Name</span>
                          <input value={newMemberForm.company_name} onChange={(event) => setNewMemberForm((current) => ({ ...current, company_name: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Mobile</span>
                          <input value={newMemberForm.mobile} onChange={(event) => setNewMemberForm((current) => ({ ...current, mobile: String(event.target.value || "").replace(/\D+/g, "").slice(0, 10) }))} placeholder="" inputMode="numeric" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Email</span>
                          <input value={newMemberForm.email} onChange={(event) => setNewMemberForm((current) => ({ ...current, email: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Resident Landline</span>
                          <input value={newMemberForm.resident_landline} onChange={(event) => setNewMemberForm((current) => ({ ...current, resident_landline: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Office Landline</span>
                          <input value={newMemberForm.office_landline} onChange={(event) => setNewMemberForm((current) => ({ ...current, office_landline: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field full">
                          <span>Home Address</span>
                          <input value={newMemberForm.address_home} onChange={(event) => setNewMemberForm((current) => ({ ...current, address_home: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field full">
                          <span>Office Address</span>
                          <input value={newMemberForm.address_office} onChange={(event) => setNewMemberForm((current) => ({ ...current, address_office: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                      </div>
                    </section>

                    <section className="member-create-section">
                      <h4>Registered Members Table</h4>
                      <div className="member-register-grid">
                        <label className="member-create-field">
                          <span>Membership Number</span>
                          <input
                            value={registerForm.membership_number}
                            onChange={(event) => setRegisterForm((current) => ({ ...current, membership_number: event.target.value }))}
                            placeholder=""
                          />
                        </label>
                        <label className="member-create-field">
                          <span>Role</span>
                          <select
                            value={registerForm.role}
                            onChange={(event) => setRegisterForm((current) => ({ ...current, role: event.target.value }))}
                          >
                            <option value="">Select role</option>
                            <option value="app">app</option>
                            <option value="MEMBER">MEMBER</option>
                            <option value="+ Create New Role">+ Create New Role</option>
                          </select>
                        </label>
                        <label className="member-create-field">
                          <span>Joined Date</span>
                          <input
                            type="date"
                            value={registerForm.joined_date}
                            onClick={(event) => event.currentTarget.showPicker?.()}
                            onFocus={(event) => event.currentTarget.showPicker?.()}
                            onChange={(event) => setRegisterForm((current) => ({ ...current, joined_date: event.target.value }))}
                            placeholder=""
                          />
                        </label>
                        <label className="member-create-field">
                          <span>Status</span>
                          <select
                            value={registerForm.is_active ? "active" : "inactive"}
                            onChange={(event) => setRegisterForm((current) => ({ ...current, is_active: event.target.value === "active" }))}
                          >
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                          </select>
                        </label>
                      </div>
                    </section>

                    <div className="member-create-actions">
                      <button type="button" className="member-picker-mobile-back" onClick={() => setPickerStage("mobile-search")}>Back</button>
                      <button type="button" className="member-picker-create-btn compact" onClick={handleCreateMember} disabled={saving}>{saving ? "Saving..." : "Save Member"}</button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : null}
      </section>
    </PageShell>
  );
}

function Field({ label, value, full = false }) {
  return (
    <label className={`profile-field ${full ? "full" : ""}`}>
      <span>{label}</span>
      <div className="profile-field-value">{value || "-"}</div>
    </label>
  );
}

function InputField({ label, value, full = false, onChange, type = "text", options = [], onOpenPicker }) {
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
      className={`profile-field ${full ? "full" : ""} ${type === "date" ? "date-field" : ""}`}
      onMouseDown={(event) => {
        if (type !== "date") return;
        event.preventDefault();
        const input = event.currentTarget.querySelector("input");
        openDatePicker(input);
      }}
    >
      <span>{label}</span>
      {type === "select" ? (
        <select value={value || ""} onChange={(event) => onChange?.(event.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          value={value || ""}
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
      )}
    </label>
  );
}

function SelectField({ label, value, onChange, options = [], full = false }) {
  return (
    <label className={`profile-field select-field ${full ? "full" : ""}`}>
      <span>{label}</span>
      <select value={value || ""} onChange={(event) => onChange?.(event.target.value)}>
        <option value="">Select</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function RadioGroupField({ label, value, onChange, options = [] }) {
  return (
    <div className="profile-field radio-group-field">
      <span>{label}</span>
      <div className="radio-group-options">
        {options.map((option) => (
          <label key={option.value} className={`radio-chip ${String(value || "") === option.value ? "active" : ""}`}>
            <input
              type="radio"
              name={label}
              value={option.value}
              checked={String(value || "") === option.value}
              onChange={(event) => onChange?.(event.target.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function TextOnlyField({ label, value, onChange, maxLength = 10, inputMode = "numeric" }) {
  return (
    <label className="profile-field">
      <span>{label}</span>
      <input
        type="tel"
        value={value || ""}
        inputMode={inputMode}
        maxLength={maxLength}
        autoComplete="off"
        onChange={(event) => {
          const cleaned = String(event.target.value || "").replace(/\D+/g, "").slice(0, maxLength);
          onChange?.(cleaned);
        }}
      />
    </label>
  );
}

export default MemberProfilePage;
