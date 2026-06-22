import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Pencil, Plus, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../components/layout/PageShell";
import { fetchExecutiveBodyByTrust } from "../services/executiveBodyService";
import { fetchDashboard } from "../services/dashboardService";
import { createMember, fetchMemberProfileView, fetchMembersDirectory, fetchRegisteredMembersDirectory, registerExistingMember, searchMembersByMobile, updateMemberProfile, updateRegisteredMember } from "../services/membersService";
import { peekCachedQuery, peekStaleCachedQuery, primeCachedQuery } from "../utils/responseCache";
import "./MemberProfilePage.css";

const MEMBER_PICKER_INITIAL_PAGE_SIZE = 20;
const MEMBER_PICKER_PAGE_SIZE = 10;
const GENDER_OPTIONS = [
  { label: "Male", value: "male" },
  { label: "Female", value: "female" },
  { label: "Other", value: "other" }
];
const BLOOD_GROUP_OPTIONS = [
  { label: "Select", value: "" },
  { label: "A+", value: "A+" },
  { label: "A-", value: "A-" },
  { label: "B+", value: "B+" },
  { label: "B-", value: "B-" },
  { label: "AB+", value: "AB+" },
  { label: "AB-", value: "AB-" },
  { label: "O+", value: "O+" },
  { label: "O-", value: "O-" }
];
const ROLE_OPTIONS = [
  { label: "Select role", value: "" },
  { label: "app", value: "app" },
  { label: "MEMBER", value: "MEMBER" },
  { label: "+ Create New Role", value: "+ Create New Role" }
];
const MARITAL_STATUS_OPTIONS = [
  { label: "Select", value: "" },
  { label: "Single", value: "single" },
  { label: "Married", value: "married" },
  { label: "Divorced", value: "divorced" },
  { label: "Widowed", value: "widowed" }
];
const NATIONALITY_OPTIONS = [
  { label: "Select", value: "" },
  { label: "Afghanistan", value: "Afghanistan" },
  { label: "Albania", value: "Albania" },
  { label: "Algeria", value: "Algeria" },
  { label: "Andorra", value: "Andorra" },
  { label: "Angola", value: "Angola" },
  { label: "Antigua and Barbuda", value: "Antigua and Barbuda" },
  { label: "Argentina", value: "Argentina" },
  { label: "Armenia", value: "Armenia" },
  { label: "Australia", value: "Australia" },
  { label: "Austria", value: "Austria" },
  { label: "Azerbaijan", value: "Azerbaijan" },
  { label: "Bahamas", value: "Bahamas" },
  { label: "Bahrain", value: "Bahrain" },
  { label: "Bangladesh", value: "Bangladesh" },
  { label: "Barbados", value: "Barbados" },
  { label: "Belarus", value: "Belarus" },
  { label: "Belgium", value: "Belgium" },
  { label: "Belize", value: "Belize" },
  { label: "Benin", value: "Benin" },
  { label: "Bhutan", value: "Bhutan" },
  { label: "Bolivia", value: "Bolivia" },
  { label: "Bosnia and Herzegovina", value: "Bosnia and Herzegovina" },
  { label: "Botswana", value: "Botswana" },
  { label: "Brazil", value: "Brazil" },
  { label: "Brunei", value: "Brunei" },
  { label: "Bulgaria", value: "Bulgaria" },
  { label: "Burkina Faso", value: "Burkina Faso" },
  { label: "Burundi", value: "Burundi" },
  { label: "Cabo Verde", value: "Cabo Verde" },
  { label: "Cambodia", value: "Cambodia" },
  { label: "Cameroon", value: "Cameroon" },
  { label: "Canada", value: "Canada" },
  { label: "Central African Republic", value: "Central African Republic" },
  { label: "Chad", value: "Chad" },
  { label: "Chile", value: "Chile" },
  { label: "China", value: "China" },
  { label: "Colombia", value: "Colombia" },
  { label: "Comoros", value: "Comoros" },
  { label: "Congo", value: "Congo" },
  { label: "Costa Rica", value: "Costa Rica" },
  { label: "Croatia", value: "Croatia" },
  { label: "Cuba", value: "Cuba" },
  { label: "Cyprus", value: "Cyprus" },
  { label: "Czech Republic", value: "Czech Republic" },
  { label: "Democratic Republic of the Congo", value: "Democratic Republic of the Congo" },
  { label: "Denmark", value: "Denmark" },
  { label: "Djibouti", value: "Djibouti" },
  { label: "Dominica", value: "Dominica" },
  { label: "Dominican Republic", value: "Dominican Republic" },
  { label: "Ecuador", value: "Ecuador" },
  { label: "Egypt", value: "Egypt" },
  { label: "El Salvador", value: "El Salvador" },
  { label: "Equatorial Guinea", value: "Equatorial Guinea" },
  { label: "Eritrea", value: "Eritrea" },
  { label: "Estonia", value: "Estonia" },
  { label: "Eswatini", value: "Eswatini" },
  { label: "Ethiopia", value: "Ethiopia" },
  { label: "Fiji", value: "Fiji" },
  { label: "Finland", value: "Finland" },
  { label: "France", value: "France" },
  { label: "Gabon", value: "Gabon" },
  { label: "Gambia", value: "Gambia" },
  { label: "Georgia", value: "Georgia" },
  { label: "Germany", value: "Germany" },
  { label: "Ghana", value: "Ghana" },
  { label: "Greece", value: "Greece" },
  { label: "Grenada", value: "Grenada" },
  { label: "Guatemala", value: "Guatemala" },
  { label: "Guinea", value: "Guinea" },
  { label: "Guinea-Bissau", value: "Guinea-Bissau" },
  { label: "Guyana", value: "Guyana" },
  { label: "Haiti", value: "Haiti" },
  { label: "Honduras", value: "Honduras" },
  { label: "Hungary", value: "Hungary" },
  { label: "Iceland", value: "Iceland" },
  { label: "India", value: "India" },
  { label: "Indonesia", value: "Indonesia" },
  { label: "Iran", value: "Iran" },
  { label: "Iraq", value: "Iraq" },
  { label: "Ireland", value: "Ireland" },
  { label: "Israel", value: "Israel" },
  { label: "Italy", value: "Italy" },
  { label: "Jamaica", value: "Jamaica" },
  { label: "Japan", value: "Japan" },
  { label: "Jordan", value: "Jordan" },
  { label: "Kazakhstan", value: "Kazakhstan" },
  { label: "Kenya", value: "Kenya" },
  { label: "Kiribati", value: "Kiribati" },
  { label: "Korea, North", value: "Korea, North" },
  { label: "Korea, South", value: "Korea, South" },
  { label: "Kuwait", value: "Kuwait" },
  { label: "Kyrgyzstan", value: "Kyrgyzstan" },
  { label: "Laos", value: "Laos" },
  { label: "Latvia", value: "Latvia" },
  { label: "Lebanon", value: "Lebanon" },
  { label: "Lesotho", value: "Lesotho" },
  { label: "Liberia", value: "Liberia" },
  { label: "Libya", value: "Libya" },
  { label: "Liechtenstein", value: "Liechtenstein" },
  { label: "Lithuania", value: "Lithuania" },
  { label: "Luxembourg", value: "Luxembourg" },
  { label: "Madagascar", value: "Madagascar" },
  { label: "Malawi", value: "Malawi" },
  { label: "Malaysia", value: "Malaysia" },
  { label: "Maldives", value: "Maldives" },
  { label: "Mali", value: "Mali" },
  { label: "Malta", value: "Malta" },
  { label: "Marshall Islands", value: "Marshall Islands" },
  { label: "Mauritania", value: "Mauritania" },
  { label: "Mauritius", value: "Mauritius" },
  { label: "Mexico", value: "Mexico" },
  { label: "Micronesia", value: "Micronesia" },
  { label: "Moldova", value: "Moldova" },
  { label: "Monaco", value: "Monaco" },
  { label: "Mongolia", value: "Mongolia" },
  { label: "Montenegro", value: "Montenegro" },
  { label: "Morocco", value: "Morocco" },
  { label: "Mozambique", value: "Mozambique" },
  { label: "Myanmar", value: "Myanmar" },
  { label: "Namibia", value: "Namibia" },
  { label: "Nauru", value: "Nauru" },
  { label: "Nepal", value: "Nepal" },
  { label: "Netherlands", value: "Netherlands" },
  { label: "New Zealand", value: "New Zealand" },
  { label: "Nicaragua", value: "Nicaragua" },
  { label: "Niger", value: "Niger" },
  { label: "Nigeria", value: "Nigeria" },
  { label: "North Macedonia", value: "North Macedonia" },
  { label: "Norway", value: "Norway" },
  { label: "Oman", value: "Oman" },
  { label: "Pakistan", value: "Pakistan" },
  { label: "Palau", value: "Palau" },
  { label: "Panama", value: "Panama" },
  { label: "Papua New Guinea", value: "Papua New Guinea" },
  { label: "Paraguay", value: "Paraguay" },
  { label: "Peru", value: "Peru" },
  { label: "Philippines", value: "Philippines" },
  { label: "Poland", value: "Poland" },
  { label: "Portugal", value: "Portugal" },
  { label: "Qatar", value: "Qatar" },
  { label: "Romania", value: "Romania" },
  { label: "Russia", value: "Russia" },
  { label: "Rwanda", value: "Rwanda" },
  { label: "Saint Kitts and Nevis", value: "Saint Kitts and Nevis" },
  { label: "Saint Lucia", value: "Saint Lucia" },
  { label: "Saint Vincent and the Grenadines", value: "Saint Vincent and the Grenadines" },
  { label: "Samoa", value: "Samoa" },
  { label: "San Marino", value: "San Marino" },
  { label: "Sao Tome and Principe", value: "Sao Tome and Principe" },
  { label: "Saudi Arabia", value: "Saudi Arabia" },
  { label: "Senegal", value: "Senegal" },
  { label: "Serbia", value: "Serbia" },
  { label: "Seychelles", value: "Seychelles" },
  { label: "Sierra Leone", value: "Sierra Leone" },
  { label: "Singapore", value: "Singapore" },
  { label: "Slovakia", value: "Slovakia" },
  { label: "Slovenia", value: "Slovenia" },
  { label: "Solomon Islands", value: "Solomon Islands" },
  { label: "Somalia", value: "Somalia" },
  { label: "South Africa", value: "South Africa" },
  { label: "South Sudan", value: "South Sudan" },
  { label: "Spain", value: "Spain" },
  { label: "Sri Lanka", value: "Sri Lanka" },
  { label: "Sudan", value: "Sudan" },
  { label: "Suriname", value: "Suriname" },
  { label: "Sweden", value: "Sweden" },
  { label: "Switzerland", value: "Switzerland" },
  { label: "Syria", value: "Syria" },
  { label: "Taiwan", value: "Taiwan" },
  { label: "Tajikistan", value: "Tajikistan" },
  { label: "Tanzania", value: "Tanzania" },
  { label: "Thailand", value: "Thailand" },
  { label: "Timor-Leste", value: "Timor-Leste" },
  { label: "Togo", value: "Togo" },
  { label: "Tonga", value: "Tonga" },
  { label: "Trinidad and Tobago", value: "Trinidad and Tobago" },
  { label: "Tunisia", value: "Tunisia" },
  { label: "Turkey", value: "Turkey" },
  { label: "Turkmenistan", value: "Turkmenistan" },
  { label: "Tuvalu", value: "Tuvalu" },
  { label: "Uganda", value: "Uganda" },
  { label: "Ukraine", value: "Ukraine" },
  { label: "United Arab Emirates", value: "United Arab Emirates" },
  { label: "United Kingdom", value: "United Kingdom" },
  { label: "United States", value: "United States" },
  { label: "Uruguay", value: "Uruguay" },
  { label: "Uzbekistan", value: "Uzbekistan" },
  { label: "Vanuatu", value: "Vanuatu" },
  { label: "Vatican City", value: "Vatican City" },
  { label: "Venezuela", value: "Venezuela" },
  { label: "Vietnam", value: "Vietnam" },
  { label: "Yemen", value: "Yemen" },
  { label: "Zambia", value: "Zambia" },
  { label: "Zimbabwe", value: "Zimbabwe" }
];
const CHILDREN_COUNT_OPTIONS = [
  { label: "Select", value: "" },
  { label: "1", value: "1" },
  { label: "2", value: "2" },
  { label: "3", value: "3" },
  { label: "4", value: "4" },
  { label: "5", value: "5" },
  { label: "6", value: "6" },
  { label: "7", value: "7" },
  { label: "8", value: "8" },
  { label: "9", value: "9" },
  { label: "10", value: "10" }
];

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

function getTodayISODate() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeDateInput(value) {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  const parts = String(value).split(/[/-]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 3) {
    const [a, b, c] = parts;
    if (a.length === 4) return `${a.padStart(4, "0")}-${b.padStart(2, "0")}-${c.padStart(2, "0")}`;
    return `${c.padStart(4, "0")}-${a.padStart(2, "0")}-${b.padStart(2, "0")}`;
  }
  return getTodayISODate();
}

function normalizeId(value) {
  return String(value || "").trim();
}

function normalizeMobileValue(value) {
  return String(value || "").replace(/\D+/g, "").trim();
}

function normalizePhoneInput(value) {
  return String(value || "").replace(/\D+/g, "").slice(0, 10);
}

function isValidTenDigitPhone(value) {
  return /^\d{10}$/.test(normalizePhoneInput(value));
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
  const parts = [
    row?.name,
    row?.Name,
    row?.member_name,
    row?.members_name,
    row?.membership_name,
    row?.full_name,
    row?.display_name,
    row?.membersName,
    row?.memberName,
    row?.first_name,
    row?.last_name
  ];
  const resolved = parts.map((value) => String(value || "").trim()).find(Boolean) || "";
  if (resolved) return resolved;
  const fallbackFromMember = String(row?.member?.name || row?.member?.member_name || row?.member?.full_name || "").trim();
  if (fallbackFromMember) return fallbackFromMember;
  const fallbackFromReg = String(row?.regMember?.name || row?.regMember?.member_name || row?.regMember?.full_name || "").trim();
  if (fallbackFromReg) return fallbackFromReg;
  return "";
}

function compareMembers(left = {}, right = {}, sortBy = "name_asc") {
  const leftName = String(left.name || "").toLowerCase();
  const rightName = String(right.name || "").toLowerCase();
  if (sortBy === "name_desc") {
    return rightName.localeCompare(leftName, undefined, { sensitivity: "base", numeric: true });
  }
  return leftName.localeCompare(rightName, undefined, { sensitivity: "base", numeric: true });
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
  const navigate = useNavigate();
  const detailTopRef = useRef(null);
  const isMobileLayout = useMemo(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth <= 720;
  }, []);
  const trust = useMemo(() => getSelectedTrust(), []);
  const userId = useMemo(() => getUserId(), []);
  const cacheKey = useMemo(() => `member-profile:list:${trust.id}:${userId}`, [trust.id, userId]);
  const cachedPayload = useMemo(() => peekCachedQuery(cacheKey), [cacheKey]);
  const stalePayload = useMemo(() => peekStaleCachedQuery(cacheKey), [cacheKey]);

  const [loading, setLoading] = useState(() => !(cachedPayload?.registeredMembers?.length || stalePayload?.registeredMembers?.length));
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [memberGroup, setMemberGroup] = useState("my");
  const [sortBy, setSortBy] = useState("name_asc");
  const [listPage, setListPage] = useState(1);
  const [viewMode, setViewMode] = useState(() => (isMobileLayout ? "list" : "list"));
  const [selectedId, setSelectedId] = useState(() => {
    if (isMobileLayout) return "";
    const persistedSelection = readSelection(["selected_reg_id", "member_reg_id", "reg_id"]);
    if (persistedSelection) return persistedSelection;
    const cachedItems = cachedPayload?.registeredMembers || [];
    return String(cachedItems[cachedItems.length - 1]?.id || "");
  });
  const detailCacheKey = useMemo(() => `member-profile:${selectedId || ""}`, [selectedId]);
  const cachedDetailPayload = useMemo(() => peekCachedQuery(detailCacheKey), [detailCacheKey]);
  const staleDetailPayload = useMemo(() => peekStaleCachedQuery(detailCacheKey), [detailCacheKey]);
  const effectiveSelectedId = selectedId;
  const [payload, setPayload] = useState(() => cachedPayload || stalePayload || { data: [], registeredMembers: [] });
  const [dashboardTotalMembers, setDashboardTotalMembers] = useState(0);
  const [permissions, setPermissions] = useState(() => cachedPayload?.permissions || stalePayload?.permissions || {
    can_view: false,
    can_add: false,
    can_edit: false,
    can_delete: false
  });
  const [permissionsLoaded, setPermissionsLoaded] = useState(Boolean(cachedPayload?.permissions || stalePayload?.permissions));
  const [detail, setDetail] = useState(() => {
    const cachedDetail = cachedDetailPayload?.data || staleDetailPayload?.data || null;
    if (!cachedDetail) return null;
    return {
      ...cachedDetail,
      regMember: cachedDetail.regMember ? normalizeDetailRegMember(cachedDetail.regMember) : null
    };
  });
  const [detailLoading, setDetailLoading] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState("");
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
  const [registerForm, setRegisterForm] = useState({ membership_number: "", role: "", joined_date: getTodayISODate(), is_active: true });
  const [newMemberForm, setNewMemberForm] = useState({
    name: "",
    mobile: "",
    email: "",
    company_name: "",
    address_home: "",
    address_office: "",
    resident_landline: "",
    office_landline: "",
    facebook: "",
    twitter: "",
    instagram: "",
    linkedin: ""
  });
  const [pickerDirectory, setPickerDirectory] = useState([]);
  const [pickerDirectoryHasMore, setPickerDirectoryHasMore] = useState(true);
  const [pickerDirectoryLoading, setPickerDirectoryLoading] = useState(false);
  const [pickerDirectoryLoaded, setPickerDirectoryLoaded] = useState(false);
  const [pickerDirectoryPage, setPickerDirectoryPage] = useState(1);
  const effectiveMemberId = useMemo(() => {
    const items = payload.registeredMembers || [];
    const currentSelectedId = String(selectedId || effectiveSelectedId || "");
    const current = items.find((item) => String(item.id) === currentSelectedId) || null;
    return current?.members_id || items[0]?.members_id || "";
  }, [effectiveSelectedId, payload.registeredMembers, selectedId]);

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
    setNewMemberForm({
      name: "",
      mobile: "",
      email: "",
      company_name: "",
      address_home: "",
      address_office: "",
      resident_landline: "",
      office_landline: "",
      facebook: "",
      twitter: "",
      instagram: "",
      linkedin: ""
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
    let active = true;

    async function loadDashboardCount() {
      try {
        if (!trust.id) return;
        const payload = await fetchDashboard(trust.id, userId);
        if (!active) return;
        setDashboardTotalMembers(Number(payload.data?.total_members || 0));
      } catch {
        if (active) setDashboardTotalMembers(0);
      }
    }

    loadDashboardCount();
    return () => {
      active = false;
    };
  }, [trust.id, userId]);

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
        setDetailLoading(true);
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
      setDetail(null);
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
  }, [cachedDetailPayload, effectiveMemberId, effectiveSelectedId, staleDetailPayload]);

  useEffect(() => {
    if (effectiveSelectedId) {
      setViewMode("detail");
      window.localStorage.setItem("selected_reg_id", String(effectiveSelectedId));
      window.requestAnimationFrame(() => {
        detailTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [effectiveSelectedId]);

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
  const activeMembers = useMemo(() => members.filter((item) => item.is_active !== false), [members]);
  const activeMyMembers = useMemo(() => activeMembers.filter((item) => item.is_my), [activeMembers]);
  const activeOtherMembers = useMemo(() => activeMembers.filter((item) => !item.is_my), [activeMembers]);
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
  const activeListMemberId = search.trim() ? "" : String(selectedId || effectiveSelectedId || "");

  const selectedMember = sortedMembers.find((item) => String(item.id) === activeListMemberId) || null;
  const resolvedSelectedMember = selectedMember || sortedMembers[0] || null;
  const detailRegId = normalizeId(detail?.regMember?.id || detail?.regMember?.registration_id || detail?.id);
  const isDetailForCurrentSelection = !detailRegId || detailRegId === normalizeId(effectiveSelectedId);
  const activeDetail = isDetailForCurrentSelection ? detail : null;
  const regMember = activeDetail?.regMember || resolvedSelectedMember || {};
  const member = activeDetail?.member || {};
  const profile = buildResolvedProfile(activeDetail || {});
  const isEditing = editMode;
  const currentGroupLabel = memberGroup === "my" ? "My Members" : "Others Members";
  const currentGroupCount = memberGroup === "my" ? activeMyMembers.length : activeOtherMembers.length;
  const totalMemberCount = dashboardTotalMembers || activeMembers.length;
  const isInitialLoading = loading && !members.length && !error;
  const hasSearchQuery = Boolean(search.trim());
  const hasNoSearchResults = !isInitialLoading && hasSearchQuery && sortedMembers.length === 0;
  const showDetailView = isMobileLayout
    ? viewMode === "detail" && Boolean(detail || resolvedSelectedMember)
    : Boolean(resolvedSelectedMember || detail);
  const hasMemberData = (value) => Boolean(value && Object.keys(value).length > 0);
  const displayMember = hasMemberData(activeDetail?.member)
    ? activeDetail.member
    : (hasMemberData(member) ? member : (resolvedSelectedMember || {}));
  const displayRegMember = hasMemberData(activeDetail?.regMember)
    ? activeDetail.regMember
    : (hasMemberData(regMember) ? regMember : (resolvedSelectedMember || {}));
  const selectedDisplayName = getDisplayMemberName(displayMember) || getDisplayMemberName(displayRegMember);
  const resolveListItemName = (item = {}) => {
    const itemName = getDisplayMemberName(item);
    if (itemName) return itemName;
    if (String(item.id) === activeListMemberId) return selectedDisplayName;
    return "";
  };
  const canViewMembers = permissions.can_view;
  const canAddMember = permissions.can_add;
  const canEditMember = permissions.can_edit;
  const canEditRegistration = canEditMember;
  const canEditPersonalDetails = canEditMember && memberGroup === "my";
  const canDeleteMember = permissions.can_delete;

  function showMemberDetailImmediately(nextMember) {
    if (!nextMember) return;
    const optimisticDetail = {
      member: nextMember,
      regMember: normalizeDetailRegMember(nextMember),
      profile: null
    };
    setDetail(optimisticDetail);
    hydrateEditForm(optimisticDetail);
    setEditMode(false);
    setViewMode("detail");
  }

  useEffect(() => {
    if (sortedMembers.length === 0) {
      if (search.trim()) {
        setSelectedId("");
        setViewMode("list");
      } else if (effectiveSelectedId) {
        setSelectedId("");
      }
      setDetail(null);
      setEditMode(false);
      return;
    }

    if (isMobileLayout && !selectedId && !search.trim()) {
      setDetail(null);
      setEditMode(false);
      setViewMode("list");
      return;
    }

    const currentSelectedId = String(selectedId || effectiveSelectedId || "");
    const hasValidSelection = sortedMembers.some((item) => String(item.id) === currentSelectedId);
    if (!hasValidSelection) {
      if (search.trim()) {
        setSelectedId("");
        setViewMode("list");
        return;
      }
      const nextSelectedId = String(sortedMembers[0]?.id || "");
      if (nextSelectedId) {
        showMemberDetailImmediately(sortedMembers[0]);
        setSelectedId(nextSelectedId);
        window.localStorage.setItem("selected_reg_id", nextSelectedId);
        setViewMode("detail");
      }
    }
  }, [effectiveSelectedId, search, selectedId, sortedMembers]);

  function hydrateEditForm(sourceDetail = detail) {
    const nextDetail = sourceDetail || {};
    const nextProfile = buildResolvedProfile(nextDetail);
    const memberSource = nextDetail.member || nextDetail.regMember || {};
    setFormState({
      membership_number: nextDetail.regMember?.membership_number || memberSource.membership_number || "",
      role: nextDetail.regMember?.role || memberSource.role || "",
      joined_date: normalizeDateInput(nextDetail.regMember?.joined_date || memberSource.joined_date || getTodayISODate()),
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
      company_name: item.company_name || "",
      mobile: item.mobile || "",
      email: item.email || "",
      address_home: item.address_home || "",
      address_office: item.address_office || "",
      resident_landline: item.resident_landline || "",
      office_landline: item.office_landline || "",
      facebook: item.facebook || "",
      twitter: item.twitter || "",
      instagram: item.instagram || "",
      linkedin: item.linkedin || ""
    });
    setRegisterForm({
      membership_number: "",
      role: "",
      joined_date: "",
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
      joined_date: getTodayISODate(),
      is_active: true
    });
    setPickerStage("create-form");
  }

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
    if (canEditPersonalDetails) {
      const residentLandline = String(formState.resident_landline || "").trim();
      const officeLandline = String(formState.office_landline || "").trim();
      if (residentLandline && !isValidTenDigitPhone(residentLandline)) {
        setError("Resident Landline must be exactly 10 digits.");
        return;
      }
      if (officeLandline && !isValidTenDigitPhone(officeLandline)) {
        setError("Office Landline must be exactly 10 digits.");
        return;
      }
    }
    setSaving(true);
    try {
      const [memberUpdated, registrationUpdated] = await Promise.all([
        canEditPersonalDetails && selectedMember?.members_id
          ? updateMemberProfile(selectedMember.members_id, formState)
          : Promise.resolve(null),
        canEditRegistration && regMember?.id
          ? updateRegisteredMember(regMember.id, {
              membership_number: formState.membership_number,
              role: formState.role,
              joined_date: formState.joined_date,
              is_active: formState.is_active !== false
            })
          : Promise.resolve(null)
      ]);
      setDetail((current) => ({
        ...(current || {}),
        member: memberUpdated?.member
          ? {
              ...(current?.member || {}),
              ...memberUpdated.member,
              name: memberUpdated?.member?.name || formState.name || current?.member?.name || "",
              Name: memberUpdated?.member?.name || formState.name || current?.member?.Name || "",
              member_name: memberUpdated?.member?.name || formState.name || current?.member?.member_name || "",
              members_name: memberUpdated?.member?.name || formState.name || current?.member?.members_name || "",
              full_name: memberUpdated?.member?.name || formState.name || current?.member?.full_name || "",
              display_name: memberUpdated?.member?.name || formState.name || current?.member?.display_name || "",
              memberName: memberUpdated?.member?.name || formState.name || current?.member?.memberName || "",
              membersName: memberUpdated?.member?.name || formState.name || current?.member?.membersName || ""
            }
          : (current?.member || {}),
        profile: memberUpdated?.profile ? { ...(current?.profile || {}), ...memberUpdated.profile } : (current?.profile || {}),
        regMember: registrationUpdated ? { ...(current?.regMember || {}), ...registrationUpdated } : (current?.regMember || {})
      }));
      setPayload((current) => {
        if (!registrationUpdated?.id) return current;
        const nextRegisteredMembers = (current?.registeredMembers || []).map((item) => {
          const itemId = String(item?.id || "");
          const updatedId = String(registrationUpdated.id || "");
          if (itemId !== updatedId) return item;
          const resolvedName = String(
            memberUpdated?.member?.name ||
            memberUpdated?.member?.Name ||
            memberUpdated?.member?.member_name ||
            memberUpdated?.member?.members_name ||
            formState.name ||
            item?.name ||
            item?.Name ||
            item?.member_name ||
            item?.members_name ||
            ""
          ).trim();
          return {
            ...(item || {}),
            ...registrationUpdated,
            name: resolvedName,
            Name: resolvedName,
            member_name: resolvedName,
            members_name: resolvedName,
            full_name: resolvedName,
            display_name: resolvedName,
            memberName: resolvedName,
            membersName: resolvedName,
            is_active: registrationUpdated.is_active !== false
          };
        });
        const nextPayload = {
          ...(current || {}),
          registeredMembers: nextRegisteredMembers
        };
        primeCachedQuery(cacheKey, nextPayload, 15 * 60 * 1000);
        return nextPayload;
      });
      setEditMode(false);
      setSaveSuccess("Member saved successfully.");
      window.setTimeout(() => {
        setSaveSuccess("");
        navigate("/member-profile", { replace: true });
      }, 1500);
    } catch (saveError) {
      setError(saveError.message || "Unable to save member");
    } finally {
      setSaving(false);
    }
  }

  function handleStartEdit() {
    if (!canEditRegistration) return;
    hydrateEditForm(detail);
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
      const resolvedName = String(
        registerCandidate?.name ||
        registerCandidate?.Name ||
        registerCandidate?.member_name ||
        registerCandidate?.members_name ||
        registerCandidate?.display_name ||
        registerCandidate?.full_name ||
        ""
      ).trim();
      const updated = await registerExistingMember({
        trustId: trust.id,
        memberId: targetMemberId,
        membership_number: registerForm.membership_number,
        role: registerForm.role,
        joined_date: registerForm.joined_date,
        is_active: registerForm.is_active
      });
      let nextItem = null;
      setPayload((current) => {
        nextItem = {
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
          name: resolvedName,
          Name: resolvedName,
          member_name: resolvedName,
          members_name: resolvedName,
          full_name: resolvedName,
          display_name: resolvedName,
          memberName: resolvedName,
          membersName: resolvedName,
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
      setMobileSearch("");
      setMobileSearchRequested(false);
      setMobileSearchApiResults([]);
      setMobileSearchMeta({ count: 0, registeredCount: 0 });
      setPickerStage("mobile-search");
      setShowPicker(false);
      setSaveSuccess("Member saved successfully.");
      window.setTimeout(() => {
        setSaveSuccess("");
        navigate("/member-profile", { replace: true });
      }, 1500);
      if (nextItem) {
        setSelectedId(String(nextItem.id || ""));
        setDetail({
          member: nextItem,
          regMember: nextItem,
          profile: null
        });
      }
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
      const resolvedName = String(
        newMemberForm.name ||
        registerCandidate?.name ||
        registerCandidate?.Name ||
        registerCandidate?.member_name ||
        registerCandidate?.members_name ||
        registerCandidate?.display_name ||
        registerCandidate?.full_name ||
        ""
      ).trim();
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
        name: resolvedName,
        Name: resolvedName,
        member_name: resolvedName,
        members_name: resolvedName,
        full_name: resolvedName,
        display_name: resolvedName,
        memberName: resolvedName,
        membersName: resolvedName,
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
      setPayload((current) => {
        const nextPayload = {
          ...(current || {}),
          registeredMembers: [
            mergedRegisteredMember,
            ...((current?.registeredMembers || []).filter((item) => getRegisteredMemberKey(item) !== getRegisteredMemberKey(mergedRegisteredMember)))
          ]
        };
        primeCachedQuery(cacheKey, nextPayload, 15 * 60 * 1000);
        return nextPayload;
      });
      setRegisterCandidate(null);
      setMemberCreateMode("create-new");
      setMobileSearch("");
      setMobileSearchRequested(false);
      setMobileSearchApiResults([]);
      setMobileSearchMeta({ count: 0, registeredCount: 0 });
      setRegisterForm({ membership_number: "", role: "", joined_date: getTodayISODate(), is_active: true });
      setNewMemberForm({
        name: "",
        mobile: "",
        email: "",
        company_name: "",
        address_home: "",
        address_office: "",
        resident_landline: "",
        office_landline: "",
        facebook: "",
        twitter: "",
        instagram: "",
        linkedin: ""
      });
      setPickerStage("mobile-search");
      setShowPicker(false);
      setSaveSuccess("Member saved successfully.");
      window.setTimeout(() => {
        setSaveSuccess("");
        navigate("/member-profile", { replace: true });
      }, 1500);
      setSelectedId(String(mergedRegisteredMember.id || ""));
      setDetail({
        member: mergedRegisteredMember,
        regMember: mergedRegisteredMember,
        profile: null
      });
    } catch (saveError) {
      setError(saveError.message || "Unable to create member");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageShell title="Member Profile" headerContent={<ModuleHeader />}>
      <section className="member-profile-page">
        {saveSuccess ? (
          <div className="member-save-toast" role="status" aria-live="polite">
            <strong>{saveSuccess}</strong>
          </div>
        ) : null}
        <div className={`member-profile-grid ${showDetailView ? "mobile-detail" : ""} ${viewMode === "list" ? "mobile-list" : ""}`}>
          <aside className="member-profile-sidebar">
            <div className="member-profile-sidebar-head">
              <h2>{currentGroupLabel}</h2>
              <span>{isInitialLoading ? "..." : totalMemberCount}</span>
            </div>
            <div className="member-profile-stats">
              <button
                type="button"
                className={`member-stat-chip my ${memberGroup === "my" ? "active" : ""}`}
                disabled={isInitialLoading}
                onClick={() => {
                  setMemberGroup("my");
                  setListPage(1);
                  if (isMobileLayout) {
                    setSelectedId("");
                    setDetail(null);
                    setEditMode(false);
                    setViewMode("list");
                    return;
                  }
                  const nextMember = activeMyMembers[0] || null;
                  if (nextMember) {
                    showMemberDetailImmediately(nextMember);
                    setSelectedId(nextMember.id);
                    window.localStorage.setItem("selected_reg_id", String(nextMember.id));
                  }
                }}
              >
                <strong>My</strong>
                <span>{isInitialLoading ? "..." : activeMyMembers.length}</span>
              </button>
              <button
                type="button"
                className={`member-stat-chip others ${memberGroup === "others" ? "active" : ""}`}
                disabled={isInitialLoading}
                onClick={() => {
                  setMemberGroup("others");
                  setListPage(1);
                  if (isMobileLayout) {
                    setSelectedId("");
                    setDetail(null);
                    setEditMode(false);
                    setViewMode("list");
                    return;
                  }
                  const nextMember = activeOtherMembers[0] || null;
                  if (nextMember) {
                    showMemberDetailImmediately(nextMember);
                    setSelectedId(nextMember.id);
                    window.localStorage.setItem("selected_reg_id", String(nextMember.id));
                  }
                }}
              >
                <strong>Others</strong>
                <span>{isInitialLoading ? "..." : activeOtherMembers.length}</span>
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
              </select>
            </label>

            <div className="member-profile-list">
              {isInitialLoading ? (
                <div className="member-profile-panel loading">Loading members...</div>
              ) : hasNoSearchResults ? (
                <div className="member-profile-panel member-profile-panel-empty">No members found.</div>
              ) : pagedMembers.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`member-list-item ${String(item.id) === activeListMemberId ? "active" : ""}`}
                  onClick={() => {
                    showMemberDetailImmediately(item);
                    setSelectedId(item.id);
                    window.localStorage.setItem("selected_reg_id", String(item.id));
                    if (isMobileLayout) {
                      setViewMode("detail");
                    }
                  }}
                >
                  <div className="member-list-avatar">{initials(resolveListItemName(item) || item.role || item.company_name)}</div>
                  <div className="member-list-copy">
                    <strong>{resolveListItemName(item) || "Unnamed Member"}</strong>
                    <span>{item.company_name || item.role || "Member"}</span>
                  </div>
                  <small>{item.is_my ? "My" : (item.member_original_trust_name || item.trust_name || item.trust_label || trust.name || "Others")}</small>
                </button>
              ))}
            </div>

            <div className="member-profile-pagination">
              <button type="button" onClick={() => setListPage((value) => Math.max(1, value - 1))} disabled={isInitialLoading || hasNoSearchResults || safePage <= 1}>Prev</button>
              <span>{isInitialLoading ? "Loading..." : hasNoSearchResults ? "No results" : `Page ${safePage} / ${totalPages}`}</span>
              <button type="button" onClick={() => setListPage((value) => Math.min(totalPages, value + 1))} disabled={isInitialLoading || hasNoSearchResults || safePage >= totalPages}>Next</button>
            </div>
          </aside>

          <section className="member-profile-main" ref={detailTopRef}>
            {error ? (
              <div className="member-profile-panel loading">{error}</div>
            ) : (
              <>
                {permissionsLoaded && !canViewMembers ? (
                  <div className="member-profile-panel loading">You do not have view access for members.</div>
                ) : hasNoSearchResults ? (
                  <div className="member-profile-panel member-profile-panel-empty">No member matches your search.</div>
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
                        } else {
                          setDetail(null);
                        }
                      }}
                    >
                      <ArrowLeft size={16} />
                      <span>Back</span>
                    </button>
                    <div className="member-profile-avatar-lg">{initials(selectedDisplayName || displayRegMember.role || displayMember.role)}</div>
                    <div className="member-profile-title">
                      <h2>{selectedDisplayName || "Unnamed Member"}</h2>
                      <p>Member Profile</p>
                    </div>
                    <div className="member-profile-actions">
                      <span className={`status-chip ${displayRegMember.is_active === false ? "inactive" : "active"}`}>{displayRegMember.is_active === false ? "Inactive" : "Active"}</span>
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
                    <h4>Registration</h4>
                    <div className="form-grid two-col">
                      {isEditing && canEditRegistration ? (
                        <>
                          <InputField label="Membership Number" value={formState.membership_number || ""} onChange={(value) => setFormState((current) => ({ ...current, membership_number: value }))} />
                          <InputField label="Role" type="select" options={ROLE_OPTIONS} value={formState.role || ""} onChange={(value) => setFormState((current) => ({ ...current, role: value }))} />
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
                            value={formState.is_active ? "active" : "inactive"}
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
                    <h4>Member Details</h4>
                    <div className="form-grid two-col">
                      {isEditing && canEditPersonalDetails ? (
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
                          <Field label="Name" value={member.name || regMember.name} />
                          <Field label="Mobile" value={member.mobile || regMember.mobile} />
                          <Field label="Email" value={member.email} />
                          <Field label="Resident Landline" value={member.resident_landline} />
                          <Field label="Office Landline" value={member.office_landline} />
                          <Field label="Home Address" value={member.address_home} full />
                          <Field label="Office Address" value={member.address_office} full />
                          <Field label="Company Name" value={member.company_name} />
                        </>
                      )}
                    </div>
                  </div>

                  <div className="detail-card">
                    <h4>Profile</h4>
                    <div className="profile-section-group">
                      <h5>Basic Details</h5>
                      <div className="form-grid two-col">
                      {isEditing && canEditPersonalDetails ? (
                        <>
                          <InputField label="Gender" type="radio" options={GENDER_OPTIONS} value={formState.gender || ""} onChange={(value) => setFormState((current) => ({ ...current, gender: value }))} />
                            <InputField label="Date of Birth" type="date" value={formState.date_of_birth || ""} onOpenPicker={(input) => input?.showPicker?.()} onChange={(value) => setFormState((current) => ({ ...current, date_of_birth: value }))} />
                            <InputField label="Blood Group" type="select" options={BLOOD_GROUP_OPTIONS} value={formState.blood_group || ""} onChange={(value) => setFormState((current) => ({ ...current, blood_group: value }))} />
                            <InputField label="Marital Status" type="select" options={MARITAL_STATUS_OPTIONS} value={formState.marital_status || ""} onChange={(value) => setFormState((current) => ({ ...current, marital_status: value }))} />
                            <InputField label="Nationality" type="select" options={NATIONALITY_OPTIONS} value={formState.nationality || ""} onChange={(value) => setFormState((current) => ({ ...current, nationality: value }))} />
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
                      {isEditing && canEditPersonalDetails ? (
                        <>
                          <InputField label="Spouse Name" value={formState.spouse_name || ""} onChange={(value) => setFormState((current) => ({ ...current, spouse_name: value }))} />
                            <InputField label="Spouse Contact" value={formState.spouse_contact || ""} onChange={(value) => setFormState((current) => ({ ...current, spouse_contact: value }))} />
                            <InputField label="No. of Children" type="select" options={CHILDREN_COUNT_OPTIONS} value={formState.no_of_children || ""} onChange={(value) => setFormState((current) => ({ ...current, no_of_children: value }))} />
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
                          className="member-picker-create-btn member-picker-create-btn-green compact"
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
                              Add Again With Different Name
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
                              className="member-picker-create-btn member-picker-create-btn-blue compact"
                              onClick={() => {
                                setNewMemberForm((current) => ({
                                  ...current,
                                  mobile: normalizedMobileSearch
                                }));
                                setRegisterCandidate(null);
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
                      <button type="button" className="member-picker-create-btn member-picker-create-btn-green compact" onClick={handleRegisterExisting} disabled={saving}>{saving ? "Saving..." : "Save to Trust"}</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="member-picker-head">
                    <div>
                      <h3>{registerCandidate ? "Use This Member" : "Create Member"}</h3>
                      <p>{registerCandidate ? "Member table details are prefilled. Update registered details below." : "Enter new member details to continue."}</p>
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
                          <input value={newMemberForm.resident_landline} onChange={(event) => setNewMemberForm((current) => ({ ...current, resident_landline: normalizePhoneInput(event.target.value) }))} placeholder="" inputMode="numeric" maxLength={10} disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Office Landline</span>
                          <input value={newMemberForm.office_landline} onChange={(event) => setNewMemberForm((current) => ({ ...current, office_landline: normalizePhoneInput(event.target.value) }))} placeholder="" inputMode="numeric" maxLength={10} disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field full">
                          <span>Home Address</span>
                          <input value={newMemberForm.address_home} onChange={(event) => setNewMemberForm((current) => ({ ...current, address_home: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field full">
                          <span>Office Address</span>
                          <input value={newMemberForm.address_office} onChange={(event) => setNewMemberForm((current) => ({ ...current, address_office: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <div className="member-create-section-title full">Social Media Details</div>
                        <label className="member-create-field">
                          <span>Facebook</span>
                          <input value={newMemberForm.facebook} onChange={(event) => setNewMemberForm((current) => ({ ...current, facebook: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Twitter</span>
                          <input value={newMemberForm.twitter} onChange={(event) => setNewMemberForm((current) => ({ ...current, twitter: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>Instagram</span>
                          <input value={newMemberForm.instagram} onChange={(event) => setNewMemberForm((current) => ({ ...current, instagram: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
                        </label>
                        <label className="member-create-field">
                          <span>LinkedIn</span>
                          <input value={newMemberForm.linkedin} onChange={(event) => setNewMemberForm((current) => ({ ...current, linkedin: event.target.value }))} placeholder="" disabled={memberCreateMode === "use-existing"} />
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
                            {ROLE_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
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
                      <button type="button" className="member-picker-create-btn member-picker-create-btn-green compact" onClick={handleCreateMember} disabled={saving}>{saving ? "Saving..." : "Save Member"}</button>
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
  const isPhoneField = [
    "Mobile",
    "Contact",
    "WhatsApp",
    "Emergency Contact Number",
    "Spouse Contact",
    "Resident Landline",
    "Office Landline"
  ].includes(label);

  return (
    <label className={`profile-field ${full ? "full" : ""}`}>
      <span>{label}</span>
      {type === "select" ? (
        <select value={value || ""} onChange={(event) => onChange?.(event.target.value)}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : type === "radio" ? (
        <div className="profile-radio-group">
          {options.map((option) => (
            <label
              key={option.value}
              className={`profile-radio-option ${String(value || "").toLowerCase() === String(option.value).toLowerCase() ? "active" : ""}`}
              onClick={() => onChange?.(option.value)}
            >
              <input
                type="radio"
                name={label}
                value={option.value}
                checked={String(value || "").toLowerCase() === String(option.value).toLowerCase()}
                onChange={(event) => onChange?.(event.target.value)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      ) : (
        <input
          type={isPhoneField ? "tel" : type}
          value={value || ""}
          inputMode={isPhoneField ? "numeric" : undefined}
          maxLength={isPhoneField ? 10 : undefined}
          onClick={(event) => {
            if (type === "date") onOpenPicker?.(event.currentTarget);
          }}
          onFocus={(event) => {
            if (type === "date") onOpenPicker?.(event.currentTarget);
          }}
          onChange={(event) => onChange?.(isPhoneField ? normalizePhoneInput(event.target.value) : event.target.value)}
          onBlur={(event) => {
            if (!isPhoneField) return;
            const nextValue = normalizePhoneInput(event.target.value);
            if (nextValue !== event.target.value) {
              onChange?.(nextValue);
            }
          }}
        />
      )}
    </label>
  );
}

export default MemberProfilePage;


