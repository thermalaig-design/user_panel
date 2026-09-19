import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, House, Pencil, Plus, ScreenShare, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import { usePermissions } from "../../context/PermissionsContext";
import "./ProductsPage.css";

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };

function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

function getCategoryParentId(category) {
  return category?.parent_id ?? category?.parentId ?? category?.parent_id_fk ?? null;
}

function buildCategoryPathLabel(category, categoryById) {
  if (!category) return "";

  const parts = [];
  const visited = new Set();
  let current = category;

  while (current && !visited.has(String(current.id))) {
    visited.add(String(current.id));
    parts.unshift(current.name ?? `Category ${current.id}`);
    const parentId = getCategoryParentId(current);
    current = parentId == null ? null : categoryById.get(String(parentId));
  }

  return parts.join(" > ");
}

function ProductAppDisplayPage() {
  const navigate = useNavigate();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [categories, setCategories] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [alertMessage, setAlertMessage] = useState("");
  const [lockConflict, setLockConflict] = useState(null);
  const [activeDisplayType, setActiveDisplayType] = useState("slider");
  const [busyId, setBusyId] = useState("");
  const [mode, setMode] = useState({ type: "idle" });
  const [newRow, setNewRow] = useState({
    category_id: "",
    order: "",
    display_name: "",
  });
  const [draftOrders, setDraftOrders] = useState({});
  const [draftNames, setDraftNames] = useState({});
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [categorySearchText, setCategorySearchText] = useState("");
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);
  const editingRowId = mode.type === "editing" ? mode.rowId : "";
  const isLocked = mode.type !== "idle";

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!trustId) {
        if (active) {
          setLoading(false);
          setLoadError("No trust selected.");
        }
        return;
      }

      setLoading(true);
      try {
        const [displayRows, categoryRows] = await Promise.all([api.getAppDisplayOrder(trustId), api.getCategories(trustId)]);
        if (!active) return;
        setItems(displayRows || []);
        setCategories(categoryRows || []);
        setLoadError("");
      } catch (e) {
        if (!active) return;
        setLoadError(e.message || "Failed to load app display order.");
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [trustId]);

  const categoryById = useMemo(() => new Map((categories || []).map((cat) => [String(cat.id), cat])), [categories]);

  const categoryOptions = useMemo(() => {
    return (categories || [])
      .map((cat) => ({
        id: cat.id,
        label: buildCategoryPathLabel(cat, categoryById),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [categories, categoryById]);

  const displayTypeItems = useMemo(
    () =>
      (items || [])
        .filter((item) => String(item.display_type).toLowerCase() === activeDisplayType)
        .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0)),
    [items, activeDisplayType],
  );

  const statusCounts = useMemo(
    () =>
      displayTypeItems.reduce(
        (counts, item) => {
          const category = categoryById.get(String(item.category_id));
          const status = String(category?.status || "active").toLowerCase() === "inactive" ? "inactive" : "active";
          counts[status] += 1;
          return counts;
        },
        { all: displayTypeItems.length, active: 0, inactive: 0 },
      ),
    [categoryById, displayTypeItems],
  );

  const filteredItems = useMemo(() => {
    if (statusFilter === "all") return displayTypeItems;
    return displayTypeItems.filter((item) => {
      const category = categoryById.get(String(item.category_id));
      const status = String(category?.status || "active").toLowerCase() === "inactive" ? "inactive" : "active";
      return status === statusFilter;
    });
  }, [categoryById, displayTypeItems, statusFilter]);

  const usedCategoryIds = useMemo(
    () => new Set(displayTypeItems.map((item) => String(item.category_id))),
    [displayTypeItems],
  );

  const availableCategoryOptions = useMemo(
    () => categoryOptions.filter((cat) => !usedCategoryIds.has(String(cat.id))),
    [categoryOptions, usedCategoryIds],
  );

  const categorySuggestions = useMemo(() => {
    const query = categorySearchText.trim().toLowerCase();
    if (!query) return availableCategoryOptions;
    return availableCategoryOptions.filter((cat) => cat.label.toLowerCase().includes(query));
  }, [availableCategoryOptions, categorySearchText]);

  const selectedNewCategory = useMemo(
    () => (newRow.category_id ? categoryById.get(String(newRow.category_id)) || null : null),
    [categoryById, newRow.category_id],
  );

  useEffect(() => {
    setNewRow({ category_id: "", order: "", display_name: "" });
    setDraftOrders({});
    setDraftNames({});
    setMode({ type: "idle" });
    setCategorySearchText("");
    setIsCategoryDropdownOpen(false);
    setHighlightedIndex(0);
    setStatusFilter("all");
  }, [activeDisplayType]);

  useEffect(() => {
    const nextDrafts = {};
    const nextNames = {};
    for (const item of filteredItems) {
      nextDrafts[item.id] = String(item.order ?? "");
      nextNames[item.id] = item.display_name || "";
    }
    setDraftOrders(nextDrafts);
    setDraftNames(nextNames);
  }, [filteredItems]);

  const handleAdd = async () => {
    const typedCategory = categorySearchText.trim();
    if (typedCategory && !newRow.category_id) {
      showAlert(`"${typedCategory}" category does not exist. Create this category first.`);
      return;
    }
    if (!newRow.category_id || newRow.order === "") {
      showAlert("Category and order are required.");
      return;
    }
    const selectedCategory = categoryById.get(String(newRow.category_id));
    if (String(selectedCategory?.status || "active").toLowerCase() !== "active") {
      showAlert("Activate the category first before assigning display settings.");
      return;
    }

    setBusyId("new");
    try {
      const result = await api.createAppDisplayItem({
        category_id: newRow.category_id,
        display_type: activeDisplayType,
        order: newRow.order,
        display_name: newRow.display_name,
      });
      const created = result?.item;
      if (created) {
        setItems((prev) => [...prev, created]);
      }
      setNewRow({ category_id: "", order: "", display_name: "" });
      setMode({ type: "idle" });
      setCategorySearchText("");
      setIsCategoryDropdownOpen(false);
      setHighlightedIndex(0);
    } catch (e) {
      showAlert(e.message || "Failed to save app display row.");
    } finally {
      setBusyId("");
    }
  };

  const handleUpdate = async (item) => {
    const nextOrder = draftOrders[item.id];
    if (nextOrder === "" || nextOrder == null) {
      showAlert("Order is required.");
      return;
    }
    const category = categoryById.get(String(item.category_id));
    if (String(category?.status || "active").toLowerCase() !== "active") {
      showAlert("Activate the category first before updating display settings.");
      return;
    }

    setBusyId(String(item.id));
    try {
      const result = await api.updateAppDisplayItem(item.id, {
        order: nextOrder,
        display_name: draftNames[item.id] ?? "",
      });
      const updated = result?.item;
      if (updated) {
        setItems((prev) => prev.map((row) => (String(row.id) === String(item.id) ? updated : row)));
      }
      setMode({ type: "idle" });
      toast.success("Update successfully.", { autoClose: 3000 });
    } catch (e) {
      showAlert(e.message || "Failed to update row.");
    } finally {
      setBusyId("");
    }
  };

  const handleCategoryStatusChange = async (categoryId, nextStatus, busyKey) => {
    const status = String(nextStatus || "").trim().toLowerCase();
    if (!["active", "inactive"].includes(status)) return;

    setBusyId(busyKey);
    try {
      const result = await api.updateCategoryStatus(categoryId, status);
      const updatedCategory = result?.category;
      setCategories((prev) =>
        prev.map((category) =>
          String(category.id) === String(categoryId)
            ? { ...category, status: updatedCategory?.status ?? status }
            : category,
        ),
      );
      toast.success(status === "active" ? "Category activated successfully." : "Category inactivated successfully.", {
        autoClose: 3000,
      });
    } catch (e) {
      showAlert(e.message || "Failed to update category status.");
    } finally {
      setBusyId("");
    }
  };

  const handleDelete = (item) => {
    setDeleteTarget(item);
  };

  const cancelDelete = () => setDeleteTarget(null);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const item = deleteTarget;
    setBusyId(String(item.id));
    try {
      await api.deleteAppDisplayItem(item.id);
      setItems((prev) => prev.filter((row) => String(row.id) !== String(item.id)));
      toast.success("Removed successfully.", { autoClose: 3000 });
    } catch (e) {
      showAlert(e.message || "Failed to delete row.");
    } finally {
      setBusyId("");
      setDeleteTarget(null);
    }
  };

  const displayLabel = activeDisplayType === "slider" ? "Slider" : "Cards";

  function getLockMessage(currentMode, currentDisplayLabel) {
    if (currentMode.type === "creating") return `Finish adding the new category to ${currentDisplayLabel} first.`;
    if (currentMode.type === "editing") return "Finish editing the current row first.";
    return "";
  }

  function showAlert(message) {
    setAlertMessage(message);
    setLockConflict(null);
  }

  function showLockAlert(currentMode) {
    setAlertMessage(getLockMessage(currentMode, displayLabel));
    setLockConflict(currentMode);
  }

  const handleCancelLockedAction = () => {
    if (lockConflict?.type === "creating") {
      setNewRow({ category_id: "", order: "", display_name: "" });
      setCategorySearchText("");
      setIsCategoryDropdownOpen(false);
      setHighlightedIndex(0);
    } else if (lockConflict?.type === "editing") {
      const item = items.find((row) => String(row.id) === lockConflict.rowId);
      if (item) {
        setDraftOrders((prev) => ({ ...prev, [item.id]: String(item.order ?? "") }));
        setDraftNames((prev) => ({ ...prev, [item.id]: item.display_name || "" }));
      }
    }
    setMode({ type: "idle" });
    setAlertMessage("");
    setLockConflict(null);
  };

  const handleContinueLockedAction = () => {
    setAlertMessage("");
    setLockConflict(null);
  };

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back to products"
            onClick={() => navigate("/products")}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>App Display</h2>
            <p>Set slider & cards display order shown in the app.</p>
          </div>
          <button type="button" className="products-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <House size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell">
        <ToastContainer position="top-center" />
        {alertMessage ? (
          <div className="products-modal-overlay">
            <div className="products-modal" style={{ width: "min(100%, 400px)", textAlign: "center" }}>
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: "50%",
                  background: "rgba(184, 122, 51, 0.14)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 18px",
                }}
              >
                <AlertCircle size={28} color="#8b5c1f" />
              </div>
              <div className="products-modal-body" style={{ marginTop: 0 }}>
                <p
                  className="products-modal-message"
                  style={{
                    fontSize: "16px",
                    fontFamily: "Segoe UI, sans-serif",
                    color: "#2a1a12",
                    fontWeight: "600",
                    lineHeight: 1.5,
                    margin: 0,
                  }}
                >
                  {alertMessage}
                </p>
              </div>
              <div className="products-modal-actions" style={{ display: "flex", justifyContent: "center", gap: "12px", marginTop: "22px" }}>
                {lockConflict ? (
                  <>
                    <button
                      type="button"
                      className="products-mini-btn"
                      style={{
                        minWidth: 130,
                        padding: "14px 22px",
                        fontSize: 15,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                      onClick={handleCancelLockedAction}
                    >
                      {lockConflict.type === "creating" ? "Cancel Adding" : "Cancel Editing"}
                    </button>
                    <button
                      type="button"
                      className="products-action-btn small"
                      style={{
                        minWidth: 130,
                        padding: "14px 22px",
                        fontSize: 15,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                      onClick={handleContinueLockedAction}
                    >
                      Continue
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="products-action-btn small"
                    style={{
                      minWidth: 160,
                      padding: "14px 22px",
                      fontSize: 15,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                    onClick={() => setAlertMessage("")}
                  >
                    OK
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : null}
        {deleteTarget ? (
          <div className="products-modal-overlay">
            <div className="products-modal" style={{ width: "min(100%, 400px)", textAlign: "center" }}>
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: "50%",
                  background: "rgba(196, 62, 62, 0.12)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 18px",
                }}
              >
                <Trash2 size={26} color="#c43e3e" />
              </div>
              <div className="products-modal-body" style={{ marginTop: 0 }}>
                <p
                  className="products-modal-message"
                  style={{
                    fontSize: "17px",
                    fontFamily: "Segoe UI, sans-serif",
                    color: "#2a1a12",
                    fontWeight: "700",
                    margin: "0 0 8px",
                  }}
                >
                  Remove from app display?
                </p>
                <p style={{ fontSize: "14px", fontFamily: "Segoe UI, sans-serif", color: "#6b5744", lineHeight: 1.5, margin: 0 }}>
                  This category won't show in the app anymore.
                </p>
              </div>
              <div className="products-modal-actions" style={{ display: "flex", justifyContent: "center", gap: "12px", marginTop: "22px" }}>
                <button
                  type="button"
                  className="products-mini-btn danger"
                  style={{
                    minWidth: 130,
                    padding: "14px 22px",
                    fontSize: 15,
                    fontWeight: 700,
                    color: "#fff7f5",
                    background: "linear-gradient(135deg, #b15a4c, #d9836a)",
                    border: "none",
                    borderRadius: 14,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  onClick={confirmDelete}
                  disabled={busyId === String(deleteTarget.id)}
                >
                  {busyId === String(deleteTarget.id) ? "Removing..." : "Yes"}
                </button>
                <button
                  type="button"
                  className="products-mini-btn"
                  style={{
                    minWidth: 130,
                    padding: "14px 22px",
                    fontSize: 15,
                    fontWeight: 700,
                    color: "#fff7ef",
                    background: "linear-gradient(135deg, #b87a33, #d49a51)",
                    border: "none",
                    borderRadius: 14,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                  onClick={cancelDelete}
                  disabled={busyId === String(deleteTarget.id)}
                >
                  No
                </button>
              </div>
            </div>
          </div>
        ) : null}
        <div className="products-display-section products-display-section--compact">
          <div className="products-display-tabs-row">
            <div className="products-app-display-tabs">
              <button
                type="button"
                className={activeDisplayType === "slider" ? "products-display-tab active" : "products-display-tab"}
                onClick={() => {
                  if (isLocked) {
                    showLockAlert(mode);
                    return;
                  }
                  setActiveDisplayType("slider");
                }}
              >
                Slider
              </button>
              <button
                type="button"
                className={activeDisplayType === "cards" ? "products-display-tab active" : "products-display-tab"}
                onClick={() => {
                  if (isLocked) {
                    showLockAlert(mode);
                    return;
                  }
                  setActiveDisplayType("cards");
                }}
              >
                Cards
              </button>
            </div>
            <label className="products-display-status-filter" htmlFor="app-display-status-filter">
              <span>Status</span>
              <select
                id="app-display-status-filter"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="all">All Status ({statusCounts.all})</option>
                <option value="active">Active ({statusCounts.active})</option>
                <option value="inactive">Inactive ({statusCounts.inactive})</option>
              </select>
            </label>
          </div>

          {loading ? <div className="products-empty">Loading display order...</div> : null}
          {!loading && loadError ? <div className="products-error">{loadError}</div> : null}

          {!loading && !loadError ? (
            <>
              <div className="products-display-add-row">
                <div className="products-combobox">
                  <input
                    className="setu-input"
                    type="text"
                    autoComplete="off"
                    placeholder="-- Select category to add --"
                    value={categorySearchText}
                    onFocus={(e) => {
                      if (mode.type === "editing") {
                        e.target.blur();
                        showLockAlert(mode);
                        return;
                      }
                      setIsCategoryDropdownOpen(true);
                    }}
                    onBlur={() => setIsCategoryDropdownOpen(false)}
                    onChange={(e) => {
                      const text = e.target.value;
                      setCategorySearchText(text);
                      setIsCategoryDropdownOpen(true);
                      setHighlightedIndex(0);
                      const matched = availableCategoryOptions.find((cat) => cat.label === text);
                      setNewRow((prev) => ({ ...prev, category_id: matched ? matched.id : "" }));
                      setMode(text ? { type: "creating" } : { type: "idle" });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setIsCategoryDropdownOpen(true);
                        setHighlightedIndex((prev) => Math.min(prev + 1, categorySuggestions.length - 1));
                      } else if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setIsCategoryDropdownOpen(true);
                        setHighlightedIndex((prev) => Math.max(prev - 1, 0));
                      } else if (e.key === "Enter") {
                        const picked = categorySuggestions[highlightedIndex];
                        if (isCategoryDropdownOpen && picked) {
                          e.preventDefault();
                          setNewRow((prev) => ({ ...prev, category_id: picked.id }));
                          setCategorySearchText(picked.label);
                          setIsCategoryDropdownOpen(false);
                          setMode({ type: "creating" });
                        }
                      } else if (e.key === "Escape") {
                        setIsCategoryDropdownOpen(false);
                      }
                    }}
                  />
                  {isCategoryDropdownOpen ? (
                    <ul className="products-combobox-list" role="listbox">
                      {categorySuggestions.length === 0 ? (
                        <li className="products-combobox-empty">
                          {availableCategoryOptions.length === 0 ? "All categories already added" : "No matches found"}
                        </li>
                      ) : (
                        categorySuggestions.map((cat, idx) => (
                          <li
                            key={cat.id}
                            role="option"
                            aria-selected={idx === highlightedIndex}
                            className={idx === highlightedIndex ? "products-combobox-option active" : "products-combobox-option"}
                            onMouseDown={(e) => e.preventDefault()}
                            onMouseEnter={() => setHighlightedIndex(idx)}
                            onClick={() => {
                              setNewRow((prev) => ({ ...prev, category_id: cat.id }));
                              setCategorySearchText(cat.label);
                              setIsCategoryDropdownOpen(false);
                              setMode({ type: "creating" });
                            }}
                          >
                            {cat.label}
                          </li>
                        ))
                      )}
                    </ul>
                  ) : null}
                </div>
                <input
                  className="setu-input products-display-name-input"
                  type="text"
                  value={newRow.display_name}
                  onFocus={(e) => {
                    if (mode.type === "editing") {
                      e.target.blur();
                      showLockAlert(mode);
                    }
                  }}
                  onChange={(e) => setNewRow((prev) => ({ ...prev, display_name: e.target.value }))}
                  placeholder="Display name (optional)"
                />
                {selectedNewCategory ? (
                  <label
                    className={`products-mini-btn status-chip ${
                      String(selectedNewCategory.status || "active").toLowerCase() === "active" ? "success" : "danger"
                    }`}
                    title={!permissions.can_edit ? "You do not have edit access for products" : "Selected category status"}
                  >
                    <select
                      value={String(selectedNewCategory.status || "active").toLowerCase()}
                      disabled={busyId === "new-status" || !permissions.can_edit}
                      onChange={(e) => handleCategoryStatusChange(selectedNewCategory.id, e.target.value, "new-status")}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </label>
                ) : null}
                <input
                  className="setu-input products-display-order-input"
                  type="number"
                  min="0"
                  value={newRow.order}
                  onFocus={(e) => {
                    if (mode.type === "editing") {
                      e.target.blur();
                      showLockAlert(mode);
                    }
                  }}
                  onChange={(e) => setNewRow((prev) => ({ ...prev, order: e.target.value }))}
                  placeholder="Display order"
                />
                <button
                  type="button"
                  className="products-action-btn small"
                  onClick={() => {
                    if (mode.type === "editing") {
                      showLockAlert(mode);
                      return;
                    }
                    handleAdd();
                  }}
                  disabled={busyId === "new" || !permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for products" : ""}
                >
                  <Plus size={16} />
                  {busyId === "new" ? "Saving..." : `Save to ${displayLabel}`}
                </button>
              </div>

              {filteredItems.length > 0 ? (
                <div className="products-display-list">
                  {filteredItems.map((item) => {
                    const isThisRowEditing = editingRowId === String(item.id);
                    const isRowBusy = busyId === String(item.id);
                    const category = categoryById.get(String(item.category_id));
                    const categoryStatus = String(category?.status || "active").toLowerCase();
                    const blockedByOther = isLocked && !isThisRowEditing;
                    const handleFieldFocus = (e) => {
                      if (isThisRowEditing) return;
                      if (blockedByOther) {
                        e.target.blur();
                        showLockAlert(mode);
                        return;
                      }
                      setMode({ type: "editing", rowId: String(item.id) });
                    };
                    return (
                    <article key={item.id} className="products-display-row">
                      <div className="products-display-row-main">
                        <div className="products-display-icon">
                          <ScreenShare size={16} />
                        </div>
                        <div>
                          <h3>{category ? buildCategoryPathLabel(category, categoryById) : item.display_name || item.display_type}</h3>
                        </div>
                      </div>
                      <div className="products-display-row-actions">
                        <label
                          className={`products-mini-btn status-chip ${categoryStatus === "active" ? "success" : "danger"}`}
                          title={!permissions.can_edit ? "You do not have edit access for products" : "Category status"}
                        >
                          <select
                            value={categoryStatus}
                            disabled={busyId === `status-${item.id}` || !permissions.can_edit}
                            onChange={(e) => handleCategoryStatusChange(item.category_id, e.target.value, `status-${item.id}`)}
                          >
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                          </select>
                        </label>
                        <input
                          className="setu-input products-display-name-input"
                          type="text"
                          placeholder="Display name (optional)"
                          value={draftNames[item.id] ?? ""}
                          disabled={isRowBusy}
                          onFocus={handleFieldFocus}
                          onChange={(e) => {
                            setDraftNames((prev) => ({ ...prev, [item.id]: e.target.value }));
                          }}
                        />
                        <input
                          className="setu-input products-display-order-input"
                          type="number"
                          min="0"
                          value={draftOrders[item.id] ?? ""}
                          disabled={isRowBusy}
                          onFocus={handleFieldFocus}
                          onChange={(e) => {
                            setDraftOrders((prev) => ({ ...prev, [item.id]: e.target.value }));
                          }}
                        />
                        {isThisRowEditing ? (
                          <>
                            <button
                              type="button"
                              className="products-mini-btn success"
                              onClick={() => handleUpdate(item)}
                              disabled={busyId === String(item.id) || !permissions.can_edit}
                              title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                            >
                              {busyId === String(item.id) ? "Saving..." : "Save"}
                            </button>
                            <button
                              type="button"
                              className="products-mini-btn"
                              onClick={() => {
                                setMode({ type: "idle" });
                                setDraftOrders((prev) => ({ ...prev, [item.id]: String(item.order ?? "") }));
                                setDraftNames((prev) => ({ ...prev, [item.id]: item.display_name || "" }));
                              }}
                              disabled={busyId === String(item.id)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="products-mini-btn success"
                            onClick={() => {
                              if (isLocked) {
                                showLockAlert(mode);
                                return;
                              }
                              setMode({ type: "editing", rowId: String(item.id) });
                            }}
                            disabled={busyId === String(item.id) || !permissions.can_edit}
                            title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                          >
                            <Pencil size={14} />
                            <span className="products-display-action-label">Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="products-mini-btn danger"
                          onClick={() => {
                            if (isLocked) {
                              showLockAlert(mode);
                              return;
                            }
                            handleDelete(item);
                          }}
                          disabled={busyId === String(item.id) || !permissions.can_delete}
                          title={!permissions.can_delete ? "You do not have delete access for products" : ""}
                        >
                          <Trash2 size={14} />
                          <span className="products-display-action-label">{busyId === String(item.id) ? "Deleting..." : "Remove"}</span>
                        </button>
                      </div>
                    </article>
                    );
                  })}
                </div>
              ) : (
                <div className="products-empty">No {activeDisplayType} display rows yet.</div>
              )}
            </>
          ) : null}
        </div>
      </section>
    </PageShell>
  );
}

export default ProductAppDisplayPage;
