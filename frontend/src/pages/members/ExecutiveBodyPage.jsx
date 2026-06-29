import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, Pencil, Search, Users, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import {
  createExecutiveRole,
  fetchExecutiveBodyByTrust,
  updateExecutiveRole
} from "../../services/executiveBodyService";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./ExecutiveBodyPage.css";

const GROUPS_PER_PAGE = 8;
const ROLE_TYPE_OPTIONS = ["committee", "elected"];
const SORT_OPTIONS = {
  name_asc: "Name A-Z",
  name_desc: "Name Z-A"
};
const EXECUTIVE_BODY_CACHE_TTL_MS = 30 * 60 * 1000;
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };

const initialForm = {
  reg_id: "",
  role_type: "committee",
  title: "",
  subtitle: "",
  priority: "",
  privacy: "true",
  status: "active"
};

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function matchesSearch(item, query) {
  if (!query) return true;
  const haystack = [
    item.title,
    item.subtitle,
    item.role_type,
    item.member?.name,
    item.member?.role,
    item.member?.membership_number,
    item.member?.mobile,
    item.member?.email,
    item.member?.company_name
  ]
    .map((value) => String(value || "").toLowerCase())
    .join(" ");

  return haystack.includes(query);
}

function groupExecutiveRows(rows, sortBy) {
  const groupsMap = new Map();

  rows.forEach((item) => {
    const titleKey = String(item.title || "Untitled").trim() || "Untitled";
    if (!groupsMap.has(titleKey)) {
      groupsMap.set(titleKey, {
        key: titleKey,
        title: titleKey,
        role_type: item.role_type || "committee",
        members: []
      });
    }

    groupsMap.get(titleKey).members.push(item);
  });

  const groups = [...groupsMap.values()].map((group) => {
    const sortedMembers = [...group.members].sort((left, right) => {
      const leftName = String(left.member?.name || "").toLowerCase();
      const rightName = String(right.member?.name || "").toLowerCase();
      return sortBy === "name_desc" ? rightName.localeCompare(leftName) : leftName.localeCompare(rightName);
    });

    return {
      ...group,
      role_type: sortedMembers[0]?.role_type || group.role_type,
      members: sortedMembers,
      count: sortedMembers.length,
      subtitlePreview: sortedMembers[0]?.subtitle || "",
      leadName: sortedMembers[0]?.member?.name || ""
    };
  });

  groups.sort((left, right) => {
    const leftName = String(left.leadName || left.title).toLowerCase();
    const rightName = String(right.leadName || right.title).toLowerCase();
    return sortBy === "name_desc" ? rightName.localeCompare(leftName) : leftName.localeCompare(rightName);
  });

  return groups;
}

function getInitials(value) {
  const text = String(value || "").trim();
  if (!text) return "EB";
  const letters = text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((item) => item[0]?.toUpperCase() || "")
    .join("");
  return letters || "EB";
}

function formatPriorityLabel(value) {
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return "Priority-1";
  return `Priority-${Math.max(1, Math.floor(numericValue))}`;
}

function formatPrivacyLabel(value) {
  return value ? "Priority-On" : "Priority-Off";
}

function ExecutiveBodyPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const trust = useMemo(() => location.state?.trust || getSelectedTrust(), [location.state]);
  const trustId = String(location.state?.trustId || trust?.id || "").trim();
  const cachedPayload = useMemo(() => peekCachedQuery(`executive-body:list:${trustId}`), [trustId]);
  const [rows, setRows] = useState(() => cachedPayload?.data || []);
  const [registeredMembers, setRegisteredMembers] = useState(() => cachedPayload?.registeredMembers || []);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("name_asc");
  const [roleTypeFilter, setRoleTypeFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedGroupKey, setSelectedGroupKey] = useState("");
  const [loading, setLoading] = useState(() => !cachedPayload);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [permissions, setPermissions] = useState(() => cachedPayload?.permissions || DEFAULT_PERMISSIONS);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState(null);
  const [formState, setFormState] = useState(initialForm);
  const [memberSearch, setMemberSearch] = useState("");
  const [isMemberDropdownOpen, setIsMemberDropdownOpen] = useState(false);
  const [isMobileLayout, setIsMobileLayout] = useState(() => window.innerWidth <= 640);
  const [isMobileDetailOpen, setIsMobileDetailOpen] = useState(false);

  useEffect(() => {
    const handleResize = () => setIsMobileLayout(window.innerWidth <= 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!trustId) {
      setLoading(false);
      setError("Trust select nahi hua hai. Pehle trust select karo.");
      return;
    }

    let ignore = false;
    const load = async () => {
      try {
        if (!cachedPayload) {
          setLoading(true);
        } else {
          setLoading(false);
        }
        setError("");
        const payload = await fetchExecutiveBodyByTrust(trustId);
        if (ignore) return;
        const nextRows = payload.data || [];
        const nextRegisteredMembers = payload.registeredMembers || [];
        setRows(nextRows);
        setRegisteredMembers(nextRegisteredMembers);
        setPermissions(payload.permissions || DEFAULT_PERMISSIONS);
        primeCachedQuery(
          `executive-body:list:${trustId}`,
          {
            data: nextRows,
            registeredMembers: nextRegisteredMembers,
            permissions: payload.permissions || DEFAULT_PERMISSIONS
          },
          EXECUTIVE_BODY_CACHE_TTL_MS
        );
      } catch (err) {
        if (!ignore) {
          setError(err.message || "Failed to load executive body data");
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    };

    if (cachedPayload?.data) {
      setRows(cachedPayload.data || []);
      setRegisteredMembers(cachedPayload.registeredMembers || []);
      setPermissions(cachedPayload.permissions || DEFAULT_PERMISSIONS);
      setLoading(false);
    }

    load();
    return () => {
      ignore = true;
    };
  }, [cachedPayload, trustId]);

  useEffect(() => {
    if (!isModalOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isModalOpen]);

  const searchedRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((item) => matchesSearch(item, query));
  }, [rows, search]);

  const roleTypeCounts = useMemo(
    () => ({
      all: groupExecutiveRows(searchedRows, sortBy).length,
      committee: groupExecutiveRows(
        searchedRows.filter((item) => item.role_type === "committee"),
        sortBy
      ).length,
      elected: groupExecutiveRows(
        searchedRows.filter((item) => item.role_type === "elected"),
        sortBy
      ).length
    }),
    [searchedRows, sortBy]
  );

  const filteredRows = useMemo(() => {
    if (roleTypeFilter === "all") return searchedRows;
    return searchedRows.filter((item) => item.role_type === roleTypeFilter);
  }, [roleTypeFilter, searchedRows]);

  const groupedRows = useMemo(() => groupExecutiveRows(filteredRows, sortBy), [filteredRows, sortBy]);
  const totalPages = Math.max(1, Math.ceil(groupedRows.length / GROUPS_PER_PAGE));
  const paginatedGroups = useMemo(() => {
    const startIndex = (currentPage - 1) * GROUPS_PER_PAGE;
    return groupedRows.slice(startIndex, startIndex + GROUPS_PER_PAGE);
  }, [currentPage, groupedRows]);

  useEffect(() => {
    setCurrentPage(1);
  }, [roleTypeFilter, search, sortBy]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useEffect(() => {
    if (!groupedRows.length) {
      setSelectedGroupKey("");
      setIsMobileDetailOpen(false);
      return;
    }
    const exists = groupedRows.some((group) => group.key === selectedGroupKey);
    if (!exists) {
      setSelectedGroupKey(groupedRows[0].key);
      setIsMobileDetailOpen(false);
    }
  }, [groupedRows, selectedGroupKey]);

  const selectedGroup = useMemo(
    () => groupedRows.find((group) => group.key === selectedGroupKey) || null,
    [groupedRows, selectedGroupKey]
  );
  const showMobileListScreen = isMobileLayout && !isModalOpen && !isMobileDetailOpen;
  const showMobileDetailScreen = isMobileLayout && !isModalOpen && isMobileDetailOpen && Boolean(selectedGroup);
  const showListPane = !isMobileLayout || showMobileListScreen;
  const showDetailPane = !isMobileLayout || showMobileDetailScreen;

  const filteredRegisteredMembers = useMemo(() => {
    const query = memberSearch.trim().toLowerCase();
    if (!query) return registeredMembers;

    return registeredMembers.filter((member) => {
      const haystack = [
        member.name,
        member.membership_number,
        member.mobile,
        member.email,
        member.company_name
      ]
        .map((value) => String(value || "").toLowerCase())
        .join(" ");

      return haystack.includes(query);
    });
  }, [memberSearch, registeredMembers]);

  const selectedRegisteredMember = useMemo(
    () => registeredMembers.find((member) => String(member.id) === String(formState.reg_id)) || null,
    [formState.reg_id, registeredMembers]
  );

  const closeModal = () => {
    if (saving) return;
    setIsModalOpen(false);
    setEditingRole(null);
    setFormState(initialForm);
    setMemberSearch("");
    setIsMemberDropdownOpen(false);
    setError("");
  };

  const openCreateModal = () => {
    if (!permissions.can_add) return;
    setEditingRole(null);
    setFormState(initialForm);
    setMemberSearch("");
    setIsMemberDropdownOpen(true);
    setError("");
    setIsModalOpen(true);
  };

  const openEditModal = (roleItem) => {
    if (!permissions.can_edit) return;
    if (!roleItem?.id) return;
    setEditingRole(roleItem);
    setFormState({
      reg_id: roleItem.reg_id || "",
      role_type: roleItem.role_type || "committee",
      title: roleItem.title || "",
      subtitle: roleItem.subtitle || "",
      priority: roleItem.priority === null || roleItem.priority === undefined ? "" : String(roleItem.priority),
      privacy: String(roleItem.privacy ?? true),
      status: roleItem.status || "active"
    });
    setError("");
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (!isModalOpen || editingRole) return undefined;

    const closeDropdown = (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest(".executive-member-picker")) return;
      setIsMemberDropdownOpen(false);
    };

    document.addEventListener("click", closeDropdown);
    return () => document.removeEventListener("click", closeDropdown);
  }, [editingRole, isModalOpen]);

  const persistRows = (nextRows) => {
    setRows(nextRows);
    primeCachedQuery(
      `executive-body:list:${trustId}`,
      {
        data: nextRows,
        registeredMembers
      },
      EXECUTIVE_BODY_CACHE_TTL_MS
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const title = String(formState.title || "").trim();

    if (!editingRole && !String(formState.reg_id || "").trim()) {
      setError("Registered member is required.");
      return;
    }
    if (!title) {
      setError("Title is required.");
      return;
    }
    if (!["true", "false"].includes(String(formState.privacy))) {
      setError("Privacy must be true or false.");
      return;
    }
    const statusValue = String(formState.status || "").trim().toLowerCase();
    if (!["active", "inactive"].includes(statusValue)) {
      setError("Status must be active or inactive.");
      return;
    }
  const priorityValue = String(formState.priority || "").trim() === "" ? null : Number(formState.priority);
    if (priorityValue === null) {
      setError("Priority is required.");
      return;
    }
    if (!Number.isInteger(priorityValue) || priorityValue < 1) {
      setError("Priority must be 1 or above.");
      return;
    }

    try {
      setSaving(true);
      setError("");

      if (editingRole?.id) {
        const updatedRole = await updateExecutiveRole(editingRole.id, {
          role_type: formState.role_type,
          title,
          subtitle: formState.subtitle,
          priority: priorityValue,
          privacy: String(formState.privacy) === "true",
          status: statusValue
        });
        const nextRows = rows.map((item) =>
          item.id === editingRole.id
            ? {
                ...item,
                role_type: updatedRole.role_type,
                title: updatedRole.title,
                subtitle: updatedRole.subtitle,
                priority: updatedRole.priority,
                privacy: updatedRole.privacy,
                status: updatedRole.status,
                updated_at: updatedRole.updated_at
              }
            : item
        );
        persistRows(nextRows);
        setSelectedGroupKey(title);
      } else {
        const createdRole = await createExecutiveRole({
          reg_id: formState.reg_id,
          role_type: formState.role_type,
          title,
          subtitle: formState.subtitle,
          priority: priorityValue,
          privacy: String(formState.privacy) === "true",
          status: statusValue
        });
        const member = registeredMembers.find((item) => item.id === formState.reg_id) || null;
        const nextRows = [
          {
            ...createdRole,
            member: {
              name: member?.name || "",
              membership_number: member?.membership_number || "",
              mobile: member?.mobile || "",
              email: member?.email || "",
              company_name: member?.company_name || "",
              role: member?.role || "",
              joined_date: member?.joined_date || null,
              is_active: member?.is_active !== false,
              members_id: member?.members_id || null
            }
          },
          ...rows
        ];
        persistRows(nextRows);
        setSelectedGroupKey(title);
      }

      closeModal();
    } catch (err) {
      setError(err.message || "Failed to save executive member.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageShell
      title="Executive Body"
      headerContent={
        <div className="executive-header module-page-header">
          <button type="button" className="executive-back-btn module-page-back" aria-label="Go back" onClick={() => navigate("/quick-access")}>
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Executive Body</h2>
            <p>Manage executive body roles for registered members.</p>
          </div>
        </div>
      }
    >
      <section className="executive-page">
        <div className="executive-filter-card">
          <div className="executive-filter-grid">
            <label className="executive-search-wrap">
              <span>Search</span>
              <div className="executive-search">
                <Search size={16} />
                <input
                  type="search"
                  placeholder="Search title, member, role, mobile..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </label>

            <div className="executive-role-type-block">
              <span>Role Type</span>
              <div className="executive-type-tabs">
                <button type="button" className={roleTypeFilter === "all" ? "active" : ""} onClick={() => setRoleTypeFilter("all")}>
                  All Types ({roleTypeCounts.all})
                </button>
                <button type="button" className={roleTypeFilter === "committee" ? "active" : ""} onClick={() => setRoleTypeFilter("committee")}>
                  Committee ({roleTypeCounts.committee})
                </button>
                <button type="button" className={roleTypeFilter === "elected" ? "active" : ""} onClick={() => setRoleTypeFilter("elected")}>
                  Elected ({roleTypeCounts.elected})
                </button>
              </div>
            </div>
          </div>

          <div className="executive-filter-actions">
            <label className="executive-sort">
              <span>Sort By</span>
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                {Object.entries(SORT_OPTIONS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {error && !isModalOpen ? <p className="executive-state error">{error}</p> : null}

        <div className="executive-layout">
          {showListPane ? (
          <aside className="executive-left-card">
            <div className="executive-left-head">
              <div>
                <div className="executive-count-line">
                  <h3>Members</h3>
                  <span className="executive-count-badge">{groupedRows.length}</span>
                </div>
                <p>{groupedRows.length} grouped titles</p>
              </div>
            </div>
            <button
              type="button"
              className="executive-create-btn executive-create-btn-full"
              onClick={openCreateModal}
              disabled={!permissions.can_add}
              title={!permissions.can_add ? "You do not have add access for executive body" : ""}
            >
              + Create Executive Member
            </button>

            {loading ? <div className="executive-state">Loading executive groups...</div> : null}
            {!loading && groupedRows.length === 0 ? <div className="executive-state">No executive body data found.</div> : null}

            {!loading && paginatedGroups.length > 0 ? (
              <div className="executive-group-list">
                {paginatedGroups.map((group) => (
                  <button
                    key={group.key}
                    type="button"
                    className={selectedGroupKey === group.key ? "executive-group-card active" : "executive-group-card"}
                    onClick={() => {
                      setSelectedGroupKey(group.key);
                      if (isMobileLayout) {
                        setIsMobileDetailOpen(true);
                        window.requestAnimationFrame(() => {
                          const detailElement = document.querySelector(".executive-right-card");
                          detailElement?.scrollIntoView({ behavior: "smooth", block: "start" });
                        });
                      }
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <div className="executive-group-icon">{getInitials(group.title)}</div>
                    <div className="executive-group-copy">
                      <strong>{group.title}{group.count > 1 ? ` (${group.count})` : ""}</strong>
                      <span>
                        {group.role_type}
                        {group.members[0]
                          ? ` • ${formatPriorityLabel(group.members[0].priority ?? 1)} • ${formatPrivacyLabel(group.members[0].privacy)} • ${group.members[0].status || "active"}`
                          : ""}
                      </span>
                    </div>
                    <b>{group.count}</b>
                  </button>
                ))}
              </div>
            ) : null}

            {!loading && groupedRows.length > 0 ? (
              <div className="executive-pagination">
                <button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                  Prev
                </button>
                <span>Page {currentPage} / {totalPages}</span>
                <button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>
                  Next
                </button>
              </div>
            ) : null}
          </aside>
          ) : null}

          {showDetailPane ? (
          <section className={isMobileLayout ? "executive-right-card executive-mobile-detail-card" : "executive-right-card"}>
            {isMobileLayout ? (
              <button type="button" className="executive-mobile-back" onClick={() => setIsMobileDetailOpen(false)}>
                <ArrowLeft size={16} />
                <span>Back to groups</span>
              </button>
            ) : null}
            {!selectedGroup ? (
              <div className="executive-empty-detail">
                <Users size={28} />
                <p>Select a title group to view executive members.</p>
              </div>
            ) : (
              <>
                <div className="executive-detail-head">
                  <div className="executive-detail-copy">
                    <h3>{selectedGroup.title}</h3>
                    <p>{selectedGroup.count} members in this title group</p>
                  </div>
                  <div className="executive-detail-actions">
                    <span className={`executive-role-pill ${selectedGroup.role_type}`}>{selectedGroup.role_type}</span>
                    <span className="executive-role-pill meta">{formatPriorityLabel(selectedGroup.members[0]?.priority ?? 1)}</span>
                    <span className="executive-role-pill meta">{formatPrivacyLabel(selectedGroup.members[0]?.privacy)}</span>
                    <span className={`executive-role-pill ${String(selectedGroup.members[0]?.status || "active").toLowerCase() === "inactive" ? "inactive" : "active"}`}>
                      {selectedGroup.members[0]?.status || "active"}
                    </span>
                  </div>
                </div>

                <div className="executive-members-list">
                  <div className="executive-members-head">
                    <span>Name</span>
                    <span>Role</span>
                    <span>Membership No</span>
                    <span>Mobile</span>
                    <span>Action</span>
                  </div>
                  {selectedGroup.members.map((item) => (
                    <article key={item.id} className="executive-member-row">
                      <div className="executive-member-main executive-member-name">
                        <strong>{item.member?.name || "-"}</strong>
                        <span>
                          {item.subtitle || "-"}
                          {` • ${formatPriorityLabel(item.priority ?? 1)} • ${formatPrivacyLabel(item.privacy)} • ${item.status || "active"}`}
                        </span>
                      </div>
                      <span className="executive-member-cell">{item.member?.role || "-"}</span>
                      <span className="executive-member-cell">{item.member?.membership_number || "-"}</span>
                      <span className="executive-member-cell">{item.member?.mobile || "-"}</span>
                      <button type="button" className="executive-edit-btn" onClick={() => openEditModal(item)} disabled={!permissions.can_edit}>
                        <Pencil size={15} />
                        <span>Edit</span>
                      </button>
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>
          ) : null}
        </div>

        {isModalOpen ? (
          <div className="executive-modal-overlay" onClick={closeModal}>
            <form className="executive-modal-card" onSubmit={handleSubmit} onClick={(event) => event.stopPropagation()}>
              <button type="button" className="executive-modal-close" onClick={closeModal}>
                <X size={18} />
              </button>
              <h3>{editingRole ? "Edit Executive Member" : "Create Executive Member"}</h3>

              {!editingRole ? (
                <div className="executive-member-picker">
                  <label>
                    <span>Member</span>
                    <input
                      type="search"
                      placeholder="Search member by name, membership no, mobile..."
                      value={memberSearch}
                      onFocus={() => setIsMemberDropdownOpen(true)}
                      onChange={(event) => {
                        setMemberSearch(event.target.value);
                        setIsMemberDropdownOpen(true);
                      }}
                    />
                  </label>
                  <p className="executive-member-count">{filteredRegisteredMembers.length} member(s) found</p>
                  <button
                    type="button"
                    className="executive-member-trigger"
                    onClick={() => setIsMemberDropdownOpen((prev) => !prev)}
                  >
                    <span>
                      {selectedRegisteredMember
                        ? `${selectedRegisteredMember.name || "Unnamed"}${
                            selectedRegisteredMember.membership_number ? ` - ${selectedRegisteredMember.membership_number}` : ""
                          }`
                        : "Select member"}
                    </span>
                    <ChevronDown size={18} className={isMemberDropdownOpen ? "open" : ""} />
                  </button>
                  {isMemberDropdownOpen ? (
                    <div className="executive-member-dropdown">
                      {filteredRegisteredMembers.length ? (
                        filteredRegisteredMembers.map((member) => (
                          <button
                            key={member.id}
                            type="button"
                            className={
                              String(formState.reg_id) === String(member.id)
                                ? "executive-member-option active"
                                : "executive-member-option"
                            }
                            onClick={() => {
                              setFormState((prev) => ({ ...prev, reg_id: member.id }));
                              setMemberSearch("");
                              setIsMemberDropdownOpen(false);
                            }}
                          >
                            <strong>{member.name || "Unnamed"}</strong>
                            <span>
                              {member.membership_number || "-"} {member.mobile ? `• ${member.mobile}` : ""}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="executive-member-empty">No matching members found.</div>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <label>
                <span>Role Type</span>
                <select value={formState.role_type} onChange={(event) => setFormState((prev) => ({ ...prev, role_type: event.target.value }))}>
                  {ROLE_TYPE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option.charAt(0).toUpperCase() + option.slice(1)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Title</span>
                <input
                  type="text"
                  placeholder="Enter title"
                  value={formState.title}
                  onChange={(event) => setFormState((prev) => ({ ...prev, title: event.target.value }))}
                />
              </label>

              <label>
                <span>Subtitle</span>
                <input
                  type="text"
                  placeholder="e.g. Committee"
                  value={formState.subtitle}
                  onChange={(event) => setFormState((prev) => ({ ...prev, subtitle: event.target.value }))}
                />
              </label>

              <label>
                <span>Priority</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  placeholder="set your priority"
                  value={formState.priority}
                  onChange={(event) =>
                    setFormState((prev) => {
                      const rawValue = event.target.value.trim();
                      if (rawValue === "") {
                        return { ...prev, priority: "" };
                      }
                      if (!/^\d+$/.test(rawValue)) {
                        return prev;
                      }
                      return { ...prev, priority: String(Math.max(1, Number(rawValue))) };
                    })
                  }
                  required
                />
              </label>

              <label>
                <span>Privacy</span>
                <div className="executive-radio-group" role="radiogroup" aria-label="Privacy">
                  <label className={formState.privacy === "true" ? "executive-radio-chip active" : "executive-radio-chip"}>
                    <span>true</span>
                    <input
                      type="radio"
                      name="privacy"
                      value="true"
                      checked={formState.privacy === "true"}
                      onChange={(event) => setFormState((prev) => ({ ...prev, privacy: event.target.value }))}
                    />
                  </label>
                  <label className={formState.privacy === "false" ? "executive-radio-chip active" : "executive-radio-chip"}>
                    <span>false</span>
                    <input
                      type="radio"
                      name="privacy"
                      value="false"
                      checked={formState.privacy === "false"}
                      onChange={(event) => setFormState((prev) => ({ ...prev, privacy: event.target.value }))}
                    />
                  </label>
                </div>
              </label>

              <label>
                <span>Status</span>
                <div className="executive-radio-group" role="radiogroup" aria-label="Status">
                  <label className={formState.status === "active" ? "executive-radio-chip active" : "executive-radio-chip"}>
                    <span>active</span>
                    <input
                      type="radio"
                      name="status"
                      value="active"
                      checked={formState.status === "active"}
                      onChange={(event) => setFormState((prev) => ({ ...prev, status: event.target.value }))}
                    />
                  </label>
                  <label className={formState.status === "inactive" ? "executive-radio-chip active" : "executive-radio-chip"}>
                    <span>inactive</span>
                    <input
                      type="radio"
                      name="status"
                      value="inactive"
                      checked={formState.status === "inactive"}
                      onChange={(event) => setFormState((prev) => ({ ...prev, status: event.target.value }))}
                    />
                  </label>
                </div>
              </label>

              {error ? <p className="executive-state error">{error}</p> : null}

              <div className="executive-modal-actions">
                <button type="button" className="executive-soft-btn" onClick={closeModal}>Cancel</button>
                <button type="submit" className="executive-submit-btn" disabled={saving}>
                  {saving ? "Saving..." : editingRole ? "Update Executive Member" : "Create Executive Member"}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </section>
    </PageShell>
  );
}

export default ExecutiveBodyPage;
