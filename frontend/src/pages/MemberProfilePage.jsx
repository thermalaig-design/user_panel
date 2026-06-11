import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Pencil, Plus, Search } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import PageShell from "../components/layout/PageShell";
import { fetchExecutiveBodyByTrust } from "../services/executiveBodyService";
import { createMember, deleteRegisteredMember, fetchMemberProfileView, fetchMembersDirectory, fetchRegisteredMembersDirectory, registerExistingMember, updateMemberProfile, updateRegisteredMember } from "../services/membersService";
import { peekCachedQuery, peekStaleCachedQuery, primeCachedQuery } from "../utils/responseCache";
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

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-GB");
}

function normalizeId(value) {
  return String(value || "").trim();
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

function compareMembers(left = {}, right = {}, sortBy = "name_asc") {
  const leftName = String(left.name || "").toLowerCase();
  const rightName = String(right.name || "").toLowerCase();
  if (sortBy === "name_desc") {
    return rightName.localeCompare(leftName, undefined, { sensitivity: "base", numeric: true });
  }
  return leftName.localeCompare(rightName, undefined, { sensitivity: "base", numeric: true });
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

function ModuleHeader() {
  return (
    <div className="module-page-header">
      <button type="button" className="member-profile-back module-page-back" onClick={() => window.history.back()} aria-label="Go back">
        <ArrowLeft size={24} />
      </button>
      <div className="module-page-copy">
        <h2>Member Profile</h2>
      </div>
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
  const [detail, setDetail] = useState(() => cachedDetailPayload?.data || staleDetailPayload?.data || (routeSelectedMember ? { member: routeSelectedMember, regMember: null, profile: null } : null));
  const [detailLoading, setDetailLoading] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formState, setFormState] = useState({});
  const [showPicker, setShowPicker] = useState(false);
  const [pickerStage, setPickerStage] = useState("select");
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerFilter, setPickerFilter] = useState("all");
  const [pickerSortBy, setPickerSortBy] = useState("name_asc");
  const [mobileSearch, setMobileSearch] = useState("");
  const [registerCandidate, setRegisterCandidate] = useState(null);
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

  useEffect(() => {
    let active = true;

    async function loadList() {
      try {
        if (!trust.id) throw new Error("Selected trust not found");
        setLoading(!cachedPayload?.data && !stalePayload?.data);
        const allMembersResponse = await fetchMembersDirectory({ userId, trustId: trust.id });
        const allMembers = allMembersResponse.items || [];
        const registeredMembersResponse = await fetchRegisteredMembersDirectory(trust.id, userId);
        const registeredMembers = registeredMembersResponse.items || [];
        const trustPayload = await fetchExecutiveBodyByTrust(trust.id);
        if (!active) return;
        const memberById = new Map();
        for (const item of allMembers || []) {
          for (const key of buildMemberLookupKeys(item)) {
            if (!memberById.has(key)) memberById.set(key, item);
          }
        }
        const mergedMembers = registeredMembers.map((registeredRow) => {
          const candidateKeys = buildMemberLookupKeys(registeredRow);
          const memberRow = candidateKeys.map((key) => memberById.get(key)).find(Boolean) || {};
          const backendMemberType = String(registeredRow?.member_type || "").trim().toLowerCase();
          const memberType = (backendMemberType === "my" || backendMemberType === "others")
            ? backendMemberType
            : resolveMemberType(memberRow, trust.id);

          return {
            ...memberRow,
            ...registeredRow,
            is_my: memberType === "my",
            member_type: memberType,
            is_editable: memberType === "my",
            is_registered: true,
            registration_id: registeredRow?.id || null,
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
        const defaultId = selectedId || defaultVisibleMembers[defaultVisibleMembers.length - 1]?.id || "";
        if (defaultId && !selectedId) setSelectedId(defaultId);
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
  }, [cacheKey, trust.id, userId]);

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
        const nextDetail = await fetchMemberProfileView({ regId: effectiveSelectedId, memberId: effectiveMemberId || effectiveSelectedId });
        if (!active) return;
        setDetail(nextDetail);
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
    if (effectiveSelectedId) {
      setViewMode("detail");
      window.localStorage.setItem("selected_reg_id", String(effectiveSelectedId));
      window.requestAnimationFrame(() => {
        detailTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [effectiveSelectedId]);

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
    return [...visibleMembers].sort((left, right) => compareMembers(left, right, sortBy));
  }, [sortBy, visibleMembers]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(sortedMembers.length / pageSize));
  const safePage = Math.min(listPage, totalPages);
  const pagedMembers = sortedMembers.slice((safePage - 1) * pageSize, safePage * pageSize);

  const selectedMember = sortedMembers.find((item) => String(item.id) === String(effectiveSelectedId)) || null;
  const regMember = detail?.regMember || selectedMember || {};
  const member = detail?.member || {};
  const profile = detail?.profile || {};
  const isEditing = editMode;
  const currentGroupLabel = memberGroup === "my" ? "My Members" : "Others Members";
  const currentGroupCount = memberGroup === "my" ? myMembers.length : otherMembers.length;
  const totalMemberCount = myMembers.length + otherMembers.length;
  const showDetailView = viewMode === "detail" && Boolean(effectiveSelectedId);
  const canViewMembers = permissions.can_view;
  const canAddMember = permissions.can_add;
  const canEditMember = permissions.can_edit;
  const canEditCurrentMember = canEditMember && regMember?.is_my !== false;
  const canDeleteMember = permissions.can_delete;
  function hydrateEditForm(sourceDetail = detail) {
    const nextDetail = sourceDetail || {};
    setFormState({
      membership_number: nextDetail.regMember?.membership_number || "",
      role: nextDetail.regMember?.role || "",
      joined_date: nextDetail.regMember?.joined_date || "",
      name: nextDetail.member?.name || nextDetail.regMember?.name || "",
      mobile: nextDetail.member?.mobile || nextDetail.regMember?.mobile || "",
      email: nextDetail.member?.email || "",
      resident_landline: nextDetail.member?.resident_landline || "",
      office_landline: nextDetail.member?.office_landline || "",
      address_home: nextDetail.member?.address_home || "",
      address_office: nextDetail.member?.address_office || "",
      company_name: nextDetail.member?.company_name || "",
      gender: nextDetail.profile?.gender || "",
      date_of_birth: nextDetail.profile?.date_of_birth || "",
      blood_group: nextDetail.profile?.blood_group || "",
      marital_status: nextDetail.profile?.marital_status || "",
      nationality: nextDetail.profile?.nationality || "",
      aadhaar_id: nextDetail.profile?.aadhaar_id || "",
      emergency_contact_name: nextDetail.profile?.emergency_contact_name || "",
      emergency_contact_number: nextDetail.profile?.emergency_contact_number || "",
      spouse_name: nextDetail.profile?.spouse_name || "",
      spouse_contact: nextDetail.profile?.spouse_contact || "",
      no_of_children: String(nextDetail.profile?.no_of_children ?? 0),
      facebook: nextDetail.profile?.facebook || "",
      twitter: nextDetail.profile?.twitter || "",
      instagram: nextDetail.profile?.instagram || "",
      linkedin: nextDetail.profile?.linkedin || "",
      whatsapp: nextDetail.profile?.whatsapp || "",
      profile_photo_url: nextDetail.profile?.profile_photo_url || ""
    });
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
  useEffect(() => {
    setPickerDirectoryPage(1);
  }, [pickerFilter, pickerSearch, pickerSortBy, showPicker, pickerStage]);

  useEffect(() => {
    if (!showPicker || pickerStage !== "select") return;
    const maxPage = Math.max(1, Math.ceil(pickerMembers.length / pickerPageSize));
    if (pickerDirectoryPage > maxPage) setPickerDirectoryPage(maxPage);
  }, [pickerDirectoryPage, pickerMembers.length, pickerPageSize, pickerStage, showPicker]);
  const mobileSearchResults = useMemo(() => {
    const digits = String(mobileSearch || "").replace(/\D+/g, "");
    if (!digits) return [];
    const source = payload.registeredMembers || [];
    return source
      .map((item) => decorateMember(item, trust.id))
      .filter((item) => String(item.mobile || "").replace(/\D+/g, "").includes(digits))
      .sort((left, right) => compareMembers(left, right, "name_asc"));
  }, [mobileSearch, payload.registeredMembers, trust.id]);
  const hasExactMobileMatch = useMemo(() => {
    const digits = String(mobileSearch || "").replace(/\D+/g, "");
    if (digits.length !== 10) return false;
    return mobileSearchResults.some((item) => String(item.mobile || "").replace(/\D+/g, "") === digits);
  }, [mobileSearch, mobileSearchResults]);

  useEffect(() => {
    if (!sortedMembers.length) {
      if (selectedId) setSelectedId("");
      setDetail(null);
      return;
    }
    const stillVisible = sortedMembers.some((item) => String(item.id) === String(selectedId));
    if (!stillVisible) {
      setSelectedId(sortedMembers[sortedMembers.length - 1]?.id || "");
      setError("");
    }
  }, [selectedId, sortedMembers]);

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
    if (editMode && !canEditCurrentMember) {
      setEditMode(false);
    }
  }, [canEditCurrentMember, editMode]);

  async function handleSave() {
    if (!selectedMember?.members_id && !regMember?.id) return;
    setSaving(true);
    try {
      const [memberUpdated, registrationUpdated] = await Promise.all([
        selectedMember?.members_id
          ? updateMemberProfile(selectedMember.members_id, formState)
          : Promise.resolve(null),
        regMember?.id
          ? updateRegisteredMember(regMember.id, {
              membership_number: formState.membership_number,
              role: formState.role,
              joined_date: formState.joined_date,
              is_active: regMember.is_active !== false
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
    if (!canEditCurrentMember) return;
    hydrateEditForm(detail);
    setEditMode(true);
  }

  function handleCancelEdit() {
    hydrateEditForm(detail);
    setEditMode(false);
  }

  async function handleRegisterExisting() {
    if (!registerCandidate?.id) return;
    setSaving(true);
    try {
      const updated = await registerExistingMember({
        trustId: trust.id,
        memberId: registerCandidate.id,
        membership_number: registerForm.membership_number,
        role: registerForm.role,
        joined_date: registerForm.joined_date,
        is_active: registerForm.is_active
      });
      setShowPicker(false);
      setDetail((current) => (current ? { ...current, regMember: updated } : current));
    } catch (saveError) {
      setError(saveError.message || "Unable to register member");
    } finally {
      setSaving(false);
    }
  }

  async function handleUnregister() {
    if (!regMember?.id) return;
    setSaving(true);
    try {
      await deleteRegisteredMember(regMember.id);
      setEditMode(false);
      setDetail(null);
      setSelectedId("");
    } catch (saveError) {
      setError(saveError.message || "Unable to unregister member");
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
      const created = await createMember(newMemberForm);
      if (!created?.members_id) throw new Error("Member creation failed");
      const registered = await registerExistingMember({
        trustId: trust.id,
        memberId: created.members_id,
        membership_number: registerForm.membership_number,
        role: registerForm.role,
        joined_date: registerForm.joined_date,
        is_active: registerForm.is_active
      });
      setShowPicker(false);
      setPickerStage("select");
      setSelectedId(registered?.id || "");
    } catch (saveError) {
      setError(saveError.message || "Unable to create member");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageShell title="Member Profile" headerContent={<ModuleHeader />}>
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

            <button
              type="button"
              className="member-add-btn"
              onClick={() => {
                setPickerStage("select");
                setRegisterCandidate(null);
                setPickerDirectory([]);
                setPickerDirectoryHasMore(true);
                setPickerDirectoryLoaded(false);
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
                setShowPicker(true);
              }}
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
                  <div className="member-list-avatar">{initials(item.name)}</div>
                  <div className="member-list-copy">
                    <strong>{item.name || "Unnamed Member"}</strong>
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
                        setViewMode("list");
                        setEditMode(false);
                        setDetail(null);
                        if (!isMobileLayout) {
                          setSelectedId("");
                          navigate("/member-profile", { replace: true, state: null });
                        }
                      }}
                    >
                      <ArrowLeft size={16} />
                      <span>Back</span>
                    </button>
                    <div className="member-profile-avatar-lg">{initials(member.name || regMember.name || routeSelectedMember?.name)}</div>
                    <div className="member-profile-title">
                      <h2>{member.name || regMember.name || routeSelectedMember?.name || "Unnamed Member"}</h2>
                      <p>Member Profile</p>
                    </div>
                    <div className="member-profile-actions">
                      <span className={`status-chip ${regMember.is_active === false ? "inactive" : "active"}`}>{regMember.is_active === false ? "Inactive" : "Active"}</span>
                      <button type="button" className="ghost-btn" onClick={handleUnregister} disabled={saving || !canDeleteMember}>Unregister</button>
                    </div>
                  </div>
                </div>
                ) : null}

                {showDetailView ? (
                <div className="member-profile-details">
                  <div className="section-head">
                    <h3>Profile Details</h3>
                    <div className="profile-actions-row">
                      {isEditing && canEditCurrentMember ? (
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
                            disabled={saving || !canEditCurrentMember}
                          >
                            <Pencil size={16} />
                            {saving ? "Saving..." : "Save Details"}
                          </button>
                        </>
                      ) : (
                        canEditCurrentMember ? (
                          <button
                            type="button"
                            className="edit-btn"
                            onClick={handleStartEdit}
                            disabled={!canEditCurrentMember}
                          >
                            <Pencil size={16} />
                            Edit Details
                          </button>
                        ) : null
                      )}
                    </div>
                  </div>

                  {isEditing && canEditCurrentMember ? (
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
                    <h4>Registration</h4>
                    <div className="form-grid two-col">
                      {isEditing && canEditCurrentMember ? (
                        <>
                          <InputField label="Membership Number" value={formState.membership_number || ""} onChange={(value) => setFormState((current) => ({ ...current, membership_number: value }))} />
                          <InputField label="Role" value={formState.role || ""} onChange={(value) => setFormState((current) => ({ ...current, role: value }))} />
                          <InputField label="Joined Date" value={formState.joined_date || ""} onChange={(value) => setFormState((current) => ({ ...current, joined_date: value }))} />
                          <InputField label="Profile Status" value={regMember.is_active === false ? "Inactive" : "Active"} onChange={() => {}} />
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
                    <h4>Member Details</h4>
                    <div className="form-grid two-col">
                      {isEditing && canEditCurrentMember ? (
                        <>
                          <InputField label="Name" value={formState.name || ""} onChange={(value) => setFormState((current) => ({ ...current, name: value }))} />
                          <InputField label="Mobile" value={formState.mobile || ""} onChange={(value) => setFormState((current) => ({ ...current, mobile: value }))} />
                          <InputField label="Email" value={formState.email || ""} onChange={(value) => setFormState((current) => ({ ...current, email: value }))} />
                          <InputField label="Resident Landline" value={formState.resident_landline || ""} onChange={(value) => setFormState((current) => ({ ...current, resident_landline: value }))} />
                          <InputField label="Office Landline" value={formState.office_landline || ""} onChange={(value) => setFormState((current) => ({ ...current, office_landline: value }))} />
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
                    <h4>Profile</h4>
                    <div className="profile-section-group">
                      <h5>Basic Details</h5>
                      <div className="form-grid two-col">
                      {isEditing && canEditCurrentMember ? (
                        <>
                          <InputField label="Gender" value={formState.gender || ""} onChange={(value) => setFormState((current) => ({ ...current, gender: value }))} />
                            <InputField label="Date of Birth" value={formState.date_of_birth || ""} onChange={(value) => setFormState((current) => ({ ...current, date_of_birth: value }))} />
                            <InputField label="Blood Group" value={formState.blood_group || ""} onChange={(value) => setFormState((current) => ({ ...current, blood_group: value }))} />
                            <InputField label="Marital Status" value={formState.marital_status || ""} onChange={(value) => setFormState((current) => ({ ...current, marital_status: value }))} />
                            <InputField label="Nationality" value={formState.nationality || ""} onChange={(value) => setFormState((current) => ({ ...current, nationality: value }))} />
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
                      {isEditing && canEditCurrentMember ? (
                        <>
                          <InputField label="WhatsApp" value={formState.whatsapp || ""} onChange={(value) => setFormState((current) => ({ ...current, whatsapp: value }))} />
                            <InputField label="Emergency Contact Name" value={formState.emergency_contact_name || ""} onChange={(value) => setFormState((current) => ({ ...current, emergency_contact_name: value }))} />
                            <InputField label="Emergency Contact Number" value={formState.emergency_contact_number || ""} onChange={(value) => setFormState((current) => ({ ...current, emergency_contact_number: value }))} />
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
                      {isEditing && canEditCurrentMember ? (
                        <>
                          <InputField label="Spouse Name" value={formState.spouse_name || ""} onChange={(value) => setFormState((current) => ({ ...current, spouse_name: value }))} />
                            <InputField label="Spouse Contact" value={formState.spouse_contact || ""} onChange={(value) => setFormState((current) => ({ ...current, spouse_contact: value }))} />
                            <InputField label="No. of Children" value={formState.no_of_children || "0"} onChange={(value) => setFormState((current) => ({ ...current, no_of_children: value }))} />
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
          <div className="member-picker-overlay" onClick={() => setShowPicker(false)}>
            <div className="member-picker-modal" onClick={(event) => event.stopPropagation()}>
              {pickerStage === "select" ? (
                <>
                  <div className="member-picker-head">
                    <div>
                      <h3>Select Member</h3>
                      <p>Search by name, company, mobile, or role.</p>
                    </div>
                    <button type="button" className="member-picker-close" onClick={() => setShowPicker(false)} aria-label="Close picker">x</button>
                  </div>

                  <div className="member-picker-search-row member-picker-search-row-split">
                    <label className="member-picker-search">
                      <Search size={18} />
                      <input
                        value={pickerSearch}
                        onChange={(event) => setPickerSearch(event.target.value)}
                        placeholder="Search by name, company, membership no, role, mobile..."
                      />
                    </label>
                    <button type="button" className="member-picker-create-btn" onClick={() => {
                      setPickerStage("mobile-search");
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
                    }}>
                      Create New Member
                    </button>
                  </div>

                  <div className="member-picker-controls">
                    <label className="member-picker-control">
                      <span>Filter</span>
                      <select value={pickerFilter} onChange={(event) => setPickerFilter(event.target.value)}>
                        <option value="all">All Members ({pickerAllCount})</option>
                        <option value="my">My Members ({pickerMyCount})</option>
                        <option value="others">Other Members ({pickerOthersCount})</option>
                      </select>
                    </label>
                    <label className="member-picker-control">
                      <span>Sort By</span>
                      <select value={pickerSortBy} onChange={(event) => setPickerSortBy(event.target.value)}>
                        <option value="name_asc">Name A-Z</option>
                        <option value="name_desc">Name Z-A</option>
                      </select>
                    </label>
                  </div>

                    <div
                      className="member-picker-list"
                      onScroll={(event) => {
                        const target = event.currentTarget;
                        const nearBottom = target.scrollTop + target.clientHeight >= target.scrollHeight - 80;
                        if (nearBottom) loadMorePickerMembers();
                      }}
                      >
                      <h4>
                        {pickerFilter === "my"
                          ? `My Members (${pickerMyCount})`
                          : pickerFilter === "others"
                            ? `Other Members (${pickerOthersCount})`
                            : `Members (${pickerAllCount})`}
                      </h4>
                      {pagedPickerMembers.length ? pagedPickerMembers.map((item) => (
                        <div className="member-picker-item" key={item.id}>
                        <div className="member-picker-copy">
                          <div className="member-picker-title-row">
                            <strong>{item.name || "Unnamed Member"}</strong>
                            <span className={`member-picker-badge ${item.is_my ? "my" : "others"}`}>{item.is_my ? "My" : (item.member_original_trust_name || item.trust_name || item.trust_label || trust.name || "Others")}</span>
                          </div>
                          <p>{item.company_name || item.role || "Member"}</p>
                          <small>{item.mobile || item.membership_number || "-"}</small>
                        </div>
                        <button
                          type="button"
                          className="member-picker-action"
                          onClick={() => {
                            setRegisterCandidate(item);
                            setRegisterForm({
                              membership_number: item.membership_number || "",
                              role: item.role || "",
                              joined_date: item.joined_date || "",
                              is_active: item.is_active !== false
                            });
                            setPickerStage("register");
                          }}
                        >
                          Add to Trust
                        </button>
                      </div>
                      )) : <div className="member-picker-empty">No members found.</div>}
                      <div className="member-picker-pagination">
                        <button
                          type="button"
                          onClick={() => setPickerDirectoryPage((current) => Math.max(1, current - 1))}
                          disabled={safePickerPage <= 1}
                        >
                          Prev
                        </button>
                        <span>Page {safePickerPage} / {pickerTotalPages}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextPage = safePickerPage + 1;
                            if (nextPage > pickerTotalPages && pickerDirectoryHasMore && !pickerDirectoryLoading) {
                              void loadMorePickerMembers();
                            }
                            setPickerDirectoryPage((current) => Math.min(pickerTotalPages + (pickerDirectoryHasMore ? 1 : 0), current + 1));
                          }}
                          disabled={!pickerDirectoryHasMore && safePickerPage >= pickerTotalPages}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                </>
              ) : pickerStage === "mobile-search" ? (
                <>
                <div className="member-picker-head">
                    <div>
                      <h3>Members</h3>
                      <p>Manage registered members for the current trust.</p>
                    </div>
                    <button type="button" className="member-picker-close" onClick={() => setShowPicker(false)} aria-label="Close picker">x</button>
                  </div>

                  <div className="member-picker-mobile-back-row">
                    <button type="button" className="member-picker-mobile-back" onClick={() => setPickerStage("select")}>
                      <ArrowLeft size={18} />
                      <span>Back</span>
                    </button>
                  </div>

                  <div className="member-mobile-search-card">
                    <h4>Search Member By Mobile</h4>
                    <label className="member-mobile-search-field">
                      <span>Mobile Number</span>
                      <input
                        value={mobileSearch}
                        onChange={(event) => setMobileSearch(String(event.target.value || "").replace(/\D+/g, "").slice(0, 10))}
                        placeholder="Enter mobile number"
                        inputMode="numeric"
                        pattern="[0-9]*"
                      />
                    </label>
                  </div>

                  {mobileSearch ? (
                    <div className="member-picker-list">
                      <h4>Search Results</h4>
                      {mobileSearchResults.length ? mobileSearchResults.map((item) => (
                        <div className="member-picker-item" key={item.id}>
                          <div className="member-picker-copy">
                            <div className="member-picker-title-row">
                              <strong>{item.name || "Unnamed Member"}</strong>
                            <span className="member-picker-badge others">{item.member_original_trust_name || item.trust_name || item.trust_label || trust.name || "Member"}</span>
                            </div>
                            <p>{item.company_name || item.role || "Member"}</p>
                            <small>{item.mobile || "-"}</small>
                          </div>
                          <button
                            type="button"
                            className="member-picker-action"
                            onClick={() => {
                              setRegisterCandidate(item);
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
                            }}
                          >
                            Use This Member
                          </button>
                        </div>
                      )) : <div className="member-picker-empty">No member found for this mobile number.</div>}

                      {String(mobileSearch || "").replace(/\D+/g, "").length === 10 && !hasExactMobileMatch ? (
                        <div className="member-create-panel">
                          <div className="member-create-inline">
                            <p>No exact registered member found for this 10-digit mobile number.</p>
                            <button
                              type="button"
                              className="member-picker-create-btn compact"
                              onClick={() => {
                                setNewMemberForm((current) => ({
                                  ...current,
                                  mobile: String(mobileSearch || "").replace(/\D+/g, "").slice(0, 10)
                                }));
                                setPickerStage("create-form");
                              }}
                            >
                              Create New Member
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
                    <button type="button" className="member-picker-close" onClick={() => setShowPicker(false)} aria-label="Close picker">x</button>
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
                    <button type="button" className="member-picker-mobile-back" onClick={() => setPickerStage("select")}>Cancel</button>
                    <button type="button" className="member-picker-create-btn compact" onClick={handleRegisterExisting} disabled={saving}>Save to Trust</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="member-picker-head">
                    <div>
                      <h3>{registerCandidate ? "Use This Member" : "Create Member"}</h3>
                      <p>{registerCandidate ? "Member details are prefilled. Update registered details below." : "Enter new member details to continue."}</p>
                    </div>
                    <button type="button" className="member-picker-close" onClick={() => setShowPicker(false)} aria-label="Close picker">x</button>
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
                      {registerCandidate ? (
                        <div className="member-create-note">Member details are loaded from the saved record and locked for this flow.</div>
                      ) : null}
                      <div className="member-create-grid">
                        <label className="member-create-field">
                          <span>Member Name *</span>
                          <input value={newMemberForm.name} onChange={(event) => setNewMemberForm((current) => ({ ...current, name: event.target.value }))} placeholder="" disabled={Boolean(registerCandidate)} />
                        </label>
                        <label className="member-create-field">
                          <span>Company Name</span>
                          <input value={newMemberForm.company_name} onChange={(event) => setNewMemberForm((current) => ({ ...current, company_name: event.target.value }))} placeholder="" disabled={Boolean(registerCandidate)} />
                        </label>
                        <label className="member-create-field">
                          <span>Mobile</span>
                          <input value={newMemberForm.mobile} onChange={(event) => setNewMemberForm((current) => ({ ...current, mobile: String(event.target.value || "").replace(/\D+/g, "").slice(0, 10) }))} placeholder="" inputMode="numeric" disabled={Boolean(registerCandidate)} />
                        </label>
                        <label className="member-create-field">
                          <span>Email</span>
                          <input value={newMemberForm.email} onChange={(event) => setNewMemberForm((current) => ({ ...current, email: event.target.value }))} placeholder="" disabled={Boolean(registerCandidate)} />
                        </label>
                        <label className="member-create-field">
                          <span>Resident Landline</span>
                          <input value={newMemberForm.resident_landline} onChange={(event) => setNewMemberForm((current) => ({ ...current, resident_landline: event.target.value }))} placeholder="" disabled={Boolean(registerCandidate)} />
                        </label>
                        <label className="member-create-field">
                          <span>Office Landline</span>
                          <input value={newMemberForm.office_landline} onChange={(event) => setNewMemberForm((current) => ({ ...current, office_landline: event.target.value }))} placeholder="" disabled={Boolean(registerCandidate)} />
                        </label>
                        <label className="member-create-field full">
                          <span>Home Address</span>
                          <input value={newMemberForm.address_home} onChange={(event) => setNewMemberForm((current) => ({ ...current, address_home: event.target.value }))} placeholder="" disabled={Boolean(registerCandidate)} />
                        </label>
                        <label className="member-create-field full">
                          <span>Office Address</span>
                          <input value={newMemberForm.address_office} onChange={(event) => setNewMemberForm((current) => ({ ...current, address_office: event.target.value }))} placeholder="" disabled={Boolean(registerCandidate)} />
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
                      <button type="button" className="member-picker-create-btn compact" onClick={handleCreateMember} disabled={saving}>Save Member</button>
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

function InputField({ label, value, full = false, onChange }) {
  return (
    <label className={`profile-field ${full ? "full" : ""}`}>
      <span>{label}</span>
      <input value={value || ""} onChange={(event) => onChange?.(event.target.value)} />
    </label>
  );
}

export default MemberProfilePage;
