import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, Boxes, ListTree, Menu, Package, Plus, ScreenShare, ShoppingBag, Tag, Trash2, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot, invalidateSnapshotCache } from "../../lib/catalogSnapshotCache";
import { getCachedPageData, setCachedPageData } from "../../lib/trustPageDataCache";
import { usePermissions } from "../../context/PermissionsContext";
import "./ProductsPage.css";

const APP_DISPLAY_ITEMS_CACHE_NS = "app-display-items";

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
  const [products, setProducts] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [alertMessage, setAlertMessage] = useState("");
  const [busyId, setBusyId] = useState("");
  const [modal, setModal] = useState({ type: "closed" });
  const [showCategoryPath, setShowCategoryPath] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [categorySearchText, setCategorySearchText] = useState("");
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [statusFilter, setStatusFilter] = useState("active");

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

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

      const cachedSnapshot = getCachedSnapshot(trustId);
      const cachedItems = getCachedPageData(APP_DISPLAY_ITEMS_CACHE_NS, trustId);

      if (cachedSnapshot && cachedItems) {
        setItems(cachedItems);
        setCategories(cachedSnapshot?.categories || []);
        setProducts(cachedSnapshot?.products || []);
        setLoadError("");
        setLoading(false);
        return;
      }

      setLoading(true);
      try {
        const [displayRows, snapshot] = await Promise.all([
          cachedItems ? Promise.resolve(cachedItems) : api.getAppDisplayOrder(trustId),
          cachedSnapshot ? Promise.resolve(cachedSnapshot) : api.getCatalogSnapshot(trustId),
        ]);
        if (!active) return;
        setItems(displayRows || []);
        setCategories(snapshot?.categories || []);
        setProducts(snapshot?.products || []);
        if (!cachedSnapshot) setCachedSnapshot(trustId, snapshot);
        if (!cachedItems) setCachedPageData(APP_DISPLAY_ITEMS_CACHE_NS, trustId, displayRows || []);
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

  // Keeps the shared cache in sync with every local items mutation (add/update/
  // delete) so a later remount of this page (or ProductCategoryHierarchyPage,
  // which reads the same order) hydrates from the latest state instead of a
  // stale network response.
  useEffect(() => {
    if (!trustId || loading) return;
    setCachedPageData(APP_DISPLAY_ITEMS_CACHE_NS, trustId, items);
  }, [trustId, items, loading]);

  const categoryById = useMemo(() => new Map((categories || []).map((cat) => [String(cat.id), cat])), [categories]);

  const categoriesByParent = useMemo(() => {
    const map = new Map();
    (categories || []).forEach((cat) => {
      const parentId = String(getCategoryParentId(cat) ?? "");
      if (!map.has(parentId)) map.set(parentId, []);
      map.get(parentId).push(cat);
    });
    return map;
  }, [categories]);

  const productsByCategory = useMemo(() => {
    const map = new Map();
    (products || []).forEach((product) => {
      const categoryId = String(product.categoryId ?? product.category_id ?? "");
      if (!map.has(categoryId)) map.set(categoryId, []);
      map.get(categoryId).push(product);
    });
    return map;
  }, [products]);

  const getDescendantCategories = (categoryId) => {
    const result = [];
    const visited = new Set();
    const stack = [...(categoriesByParent.get(String(categoryId)) || [])];
    while (stack.length) {
      const cat = stack.pop();
      if (visited.has(String(cat.id))) continue;
      visited.add(String(cat.id));
      result.push(cat);
      stack.push(...(categoriesByParent.get(String(cat.id)) || []));
    }
    return result.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  };

  const categoryOptions = useMemo(() => {
    return (categories || [])
      .map((cat) => ({
        id: cat.id,
        label: buildCategoryPathLabel(cat, categoryById),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [categories, categoryById]);

  const getTypeItems = (type) =>
    (items || [])
      .filter((item) => String(item.display_type).toLowerCase() === type)
      .sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));

  const sliderItems = useMemo(() => getTypeItems("slider"), [items]);
  const cardItems = useMemo(() => getTypeItems("cards"), [items]);

  const filterByStatus = (typeItems) => {
    return typeItems.filter((item) => {
      const category = categoryById.get(String(item.category_id));
      const status = String(category?.status || "active").toLowerCase() === "inactive" ? "inactive" : "active";
      return status === statusFilter;
    });
  };

  const filteredSliderItems = useMemo(() => filterByStatus(sliderItems), [sliderItems, categoryById, statusFilter]);
  const filteredCardItems = useMemo(() => filterByStatus(cardItems), [cardItems, categoryById, statusFilter]);

  const statusCounts = useMemo(() => {
    const combined = [...sliderItems, ...cardItems];
    return combined.reduce(
      (counts, item) => {
        const category = categoryById.get(String(item.category_id));
        const status = String(category?.status || "active").toLowerCase() === "inactive" ? "inactive" : "active";
        counts[status] += 1;
        return counts;
      },
      { active: 0, inactive: 0 },
    );
  }, [categoryById, sliderItems, cardItems]);

  const availableCategoryOptions = useMemo(() => {
    if (modal.type !== "add") return [];
    const usedIds = new Set(getTypeItems(modal.displayType).map((item) => String(item.category_id)));
    return categoryOptions.filter((cat) => !usedIds.has(String(cat.id)));
  }, [categoryOptions, items, modal]);

  const categorySuggestions = useMemo(() => {
    const query = categorySearchText.trim().toLowerCase();
    if (!query) return availableCategoryOptions;
    return availableCategoryOptions.filter((cat) => cat.label.toLowerCase().includes(query));
  }, [availableCategoryOptions, categorySearchText]);

  const selectedModalCategory = useMemo(() => {
    if (modal.type === "add") return modal.categoryId ? categoryById.get(String(modal.categoryId)) || null : null;
    if (modal.type === "edit") return categoryById.get(String(modal.item.category_id)) || null;
    return null;
  }, [categoryById, modal]);

  function showAlert(message) {
    setAlertMessage(message);
  }

  const openAddModal = (displayType) => {
    setModal({ type: "add", displayType, categoryId: "", order: "", displayName: "" });
    setCategorySearchText("");
    setIsCategoryDropdownOpen(false);
    setHighlightedIndex(0);
  };

  const openEditModal = (item) => {
    setModal({ type: "edit", item, order: String(item.order ?? ""), displayName: item.display_name || "" });
    setShowCategoryPath(false);
  };

  const closeModal = () => {
    setModal({ type: "closed" });
    setCategorySearchText("");
    setIsCategoryDropdownOpen(false);
    setHighlightedIndex(0);
    setShowCategoryPath(false);
  };

  const handleAdd = async () => {
    if (modal.type !== "add") return;
    const typedCategory = categorySearchText.trim();
    if (typedCategory && !modal.categoryId) {
      showAlert(`"${typedCategory}" category does not exist. Create this category first.`);
      return;
    }
    if (!modal.categoryId) {
      showAlert("Category is required.");
      return;
    }
    if (modal.order === "" || modal.order == null) {
      showAlert("Display order is required.");
      return;
    }
    const selectedCategory = categoryById.get(String(modal.categoryId));
    if (String(selectedCategory?.status || "active").toLowerCase() !== "active") {
      showAlert("Activate the category first before assigning display settings.");
      return;
    }

    setBusyId("new");
    try {
      const result = await api.createAppDisplayItem({
        category_id: modal.categoryId,
        display_type: modal.displayType,
        order: modal.order,
        display_name: modal.displayName || "",
      });
      const created = result?.item;
      if (created) {
        setItems((prev) => [...prev, created]);
      }
      closeModal();
      toast.success("Added successfully.", { autoClose: 3000 });
    } catch (e) {
      showAlert(e.message || "Failed to save app display row.");
    } finally {
      setBusyId("");
    }
  };

  const handleUpdate = async () => {
    if (modal.type !== "edit") return;
    const item = modal.item;
    if (modal.order === "" || modal.order == null) {
      showAlert("Display order is required.");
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
        order: modal.order,
        display_name: modal.displayName ?? "",
      });
      const updated = result?.item;
      if (updated) {
        setItems((prev) => prev.map((row) => (String(row.id) === String(item.id) ? updated : row)));
      }
      setModal({ type: "closed" });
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
      invalidateSnapshotCache(trustId);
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
      setModal((prev) => (prev.type === "edit" && String(prev.item.id) === String(item.id) ? { type: "closed" } : prev));
      toast.success("Removed successfully.", { autoClose: 3000 });
    } catch (e) {
      showAlert(e.message || "Failed to delete row.");
    } finally {
      setBusyId("");
      setDeleteTarget(null);
    }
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
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell">
        <ToastContainer position="top-center" />
        {alertMessage ? (
          <div className="products-modal-overlay app-display-overlay-top">
            <div className="products-modal compact">
              <div className="products-alert-icon warning">
                <AlertCircle size={28} color="#8b5c1f" />
              </div>
              <div className="products-modal-body no-top-margin">
                <p className="products-modal-message title">{alertMessage}</p>
              </div>
              <div className="products-alert-actions">
                <button
                  type="button"
                  className="products-action-btn small products-confirm-btn wide"
                  onClick={() => setAlertMessage("")}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {deleteTarget ? (
          <div className="products-modal-overlay app-display-overlay-mid">
            <div className="products-modal compact">
              <div className="products-alert-icon danger">
                <Trash2 size={26} color="#c43e3e" />
              </div>
              <div className="products-modal-body no-top-margin">
                <p className="products-modal-message title-strong">Remove from app display?</p>
                <p className="products-modal-subtext">This category won't show in the app anymore.</p>
              </div>
              <div className="products-alert-actions">
                <button
                  type="button"
                  className="products-mini-btn danger products-confirm-btn confirm-danger"
                  onClick={confirmDelete}
                  disabled={busyId === String(deleteTarget.id)}
                >
                  {busyId === String(deleteTarget.id) ? "Removing..." : "Yes"}
                </button>
                <button
                  type="button"
                  className="products-mini-btn products-confirm-btn confirm-neutral"
                  onClick={cancelDelete}
                  disabled={busyId === String(deleteTarget.id)}
                >
                  No
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {modal.type !== "closed" ? (
          <div className="products-modal-overlay" onClick={closeModal}>
            <div className="products-modal app-display-modal" onClick={(e) => e.stopPropagation()}>
              <div className="products-modal-head">
                <h3>
                  {modal.type === "add"
                    ? `Add to ${modal.displayType === "slider" ? "Slider" : "Cards"}`
                    : `Edit ${String(modal.item.display_type).toLowerCase() === "slider" ? "Slider" : "Cards"} item`}
                </h3>
                <button type="button" className="products-modal-close" onClick={closeModal}>
                  <X size={16} />
                </button>
              </div>
              <div className="products-modal-body">
                {modal.type === "add" ? (
                  <label className="products-field">
                    <span>Category</span>
                    <div className="products-combobox">
                      <input
                        className="setu-input"
                        type="text"
                        autoComplete="off"
                        placeholder="-- Select category --"
                        value={categorySearchText}
                        onFocus={() => setIsCategoryDropdownOpen(true)}
                        onBlur={() => setIsCategoryDropdownOpen(false)}
                        onChange={(e) => {
                          const text = e.target.value;
                          setCategorySearchText(text);
                          setIsCategoryDropdownOpen(true);
                          setHighlightedIndex(0);
                          const matched = availableCategoryOptions.find((cat) => cat.label === text);
                          setModal((prev) => (prev.type === "add" ? { ...prev, categoryId: matched ? matched.id : "" } : prev));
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
                              setModal((prev) => (prev.type === "add" ? { ...prev, categoryId: picked.id } : prev));
                              setCategorySearchText(picked.label);
                              setIsCategoryDropdownOpen(false);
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
                                  setModal((prev) => (prev.type === "add" ? { ...prev, categoryId: cat.id } : prev));
                                  setCategorySearchText(cat.label);
                                  setIsCategoryDropdownOpen(false);
                                }}
                              >
                                {cat.label}
                              </li>
                            ))
                          )}
                        </ul>
                      ) : null}
                    </div>
                  </label>
                ) : (
                  <div className="products-field">
                    <div className="app-display-category-row">
                      <span>Category</span>
                      <button
                        type="button"
                        className="app-display-hierarchy-btn"
                        onClick={() => setShowCategoryPath((prev) => !prev)}
                        aria-expanded={showCategoryPath}
                        title={showCategoryPath ? "Hide full hierarchy" : "Show full hierarchy"}
                      >
                        <ListTree size={14} />
                        {showCategoryPath ? "Hide path" : "View path"}
                      </button>
                    </div>
                    <p className="products-modal-subtext">
                      {showCategoryPath
                        ? buildCategoryPathLabel(categoryById.get(String(modal.item.category_id)), categoryById)
                        : categoryById.get(String(modal.item.category_id))?.name || "Untitled category"}
                    </p>
                  </div>
                )}

                {selectedModalCategory ? (
                  <div className="products-field">
                    <span>Category status</span>
                    <label
                      className={`products-mini-btn status-chip ${
                        String(selectedModalCategory.status || "active").toLowerCase() === "active" ? "success" : "danger"
                      }`}
                      title={!permissions.can_edit ? "You do not have edit access for products" : "Selected category status"}
                    >
                      <select
                        value={String(selectedModalCategory.status || "active").toLowerCase()}
                        disabled={
                          busyId === (modal.type === "add" ? "new-status" : `status-${modal.item.id}`) || !permissions.can_edit
                        }
                        onChange={(e) =>
                          handleCategoryStatusChange(
                            selectedModalCategory.id,
                            e.target.value,
                            modal.type === "add" ? "new-status" : `status-${modal.item.id}`,
                          )
                        }
                      >
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                      </select>
                    </label>
                  </div>
                ) : null}

                <label className="products-field">
                  <span>Display order</span>
                  <input
                    className="setu-input"
                    type="number"
                    min="0"
                    value={modal.order ?? ""}
                    onChange={(e) => setModal((prev) => ({ ...prev, order: e.target.value }))}
                  />
                </label>

                <label className="products-field">
                  <span>Display name (optional)</span>
                  <input
                    className="setu-input"
                    type="text"
                    placeholder="Display name (optional)"
                    value={modal.displayName ?? ""}
                    onChange={(e) => setModal((prev) => ({ ...prev, displayName: e.target.value }))}
                  />
                </label>
              </div>
              <div className="products-modal-actions">
                {modal.type === "edit" ? (
                  <button
                    type="button"
                    className="products-mini-btn danger"
                    style={{ marginRight: "auto" }}
                    onClick={() => handleDelete(modal.item)}
                    disabled={!permissions.can_delete}
                    title={!permissions.can_delete ? "You do not have delete access for products" : ""}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                ) : null}
                <button type="button" className="products-mini-btn app-display-modal-cancel" onClick={closeModal}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="products-action-btn small"
                  onClick={modal.type === "add" ? handleAdd : handleUpdate}
                  disabled={
                    (modal.type === "add" && (busyId === "new" || !permissions.can_add)) ||
                    (modal.type === "edit" && (busyId === String(modal.item.id) || !permissions.can_edit))
                  }
                >
                  {(modal.type === "add" && busyId === "new") ||
                  (modal.type === "edit" && busyId === String(modal.item.id))
                    ? "Saving..."
                    : "Save"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        <div className="products-display-section products-display-section--compact">
          <div className="products-display-tabs-row">
            <div className="app-display-status-toggle" role="group" aria-label="Filter by status">
              <button
                type="button"
                className={statusFilter === "active" ? "app-display-status-btn active" : "app-display-status-btn"}
                onClick={() => setStatusFilter("active")}
              >
                Active Categories ({statusCounts.active})
              </button>
              <button
                type="button"
                className={statusFilter === "inactive" ? "app-display-status-btn active" : "app-display-status-btn"}
                onClick={() => setStatusFilter("inactive")}
              >
                Inactive Categories ({statusCounts.inactive})
              </button>
            </div>
          </div>

          {loading ? (
            <div className="products-loading-card">
              <div className="products-icon-loader">
                <Package className="products-icon-loader-item" style={{ animationDelay: "0s" }} />
                <ShoppingBag className="products-icon-loader-item" style={{ animationDelay: "1s" }} />
                <Tag className="products-icon-loader-item" style={{ animationDelay: "2s" }} />
                <Boxes className="products-icon-loader-item" style={{ animationDelay: "3s" }} />
              </div>
              <span>Loading display order...</span>
            </div>
          ) : null}
          {!loading && loadError ? <div className="products-error">{loadError}</div> : null}

          {!loading && !loadError ? (
            <>
              <div className="app-display-group">
                <h4 className="app-display-group-title">Slider</h4>
                <div className="app-display-strip" role="list">
                  <button
                    type="button"
                    className="app-display-circle add"
                    role="listitem"
                    onClick={() => openAddModal("slider")}
                    disabled={!permissions.can_add}
                    title={!permissions.can_add ? "You do not have add access for products" : "Add to Slider"}
                  >
                    <span className="app-display-circle-thumb app-display-thumb-dashed">
                      <Plus size={22} />
                    </span>
                    <span className="app-display-circle-label">Add</span>
                  </button>
                  {filteredSliderItems.map((item) => {
                    const category = categoryById.get(String(item.category_id));
                    const isInactive = String(category?.status || "active").toLowerCase() === "inactive";
                    const label = category ? buildCategoryPathLabel(category, categoryById) : item.display_name || "Untitled";
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className="app-display-circle"
                        role="listitem"
                        onClick={() => openEditModal(item)}
                        title={label}
                      >
                        <span className="app-display-circle-thumb">
                          <span className="app-display-circle-thumb-inner">
                            {category?.image_url ? (
                              <img src={category.image_url} alt="" />
                            ) : (
                              <span className="app-display-circle-fallback">{label.charAt(0).toUpperCase()}</span>
                            )}
                          </span>
                          {isInactive ? <span className="app-display-status-dot" title="Inactive" /> : null}
                        </span>
                        <span className="app-display-circle-label">{category?.name || label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="app-display-group">
                <h4 className="app-display-group-title">Cards</h4>
                <button
                  type="button"
                  className="app-display-descendant-card app-display-add-card-tile"
                  onClick={() => openAddModal("cards")}
                  disabled={!permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for products" : "Add to Cards"}
                >
                  <span className="app-display-descendant-thumb app-display-thumb-dashed">
                    <Plus size={22} />
                  </span>
                  <span className="app-display-descendant-label">Add card</span>
                </button>
                {filteredCardItems.map((item) => {
                  const category = categoryById.get(String(item.category_id));
                  const isInactive = String(category?.status || "active").toLowerCase() === "inactive";
                  const label = category ? buildCategoryPathLabel(category, categoryById) : item.display_name || "Untitled";
                  const descendants = category ? getDescendantCategories(category.id) : [];
                  const isLeaf = descendants.length === 0;
                  const leafProducts = isLeaf && category ? (productsByCategory.get(String(category.id)) || []).slice(0, 9) : [];
                  const tiles = isLeaf
                    ? leafProducts.map((product) => ({ id: product.id, name: product.name, image_url: product.imageUrl }))
                    : descendants;
                  return (
                    <div className="app-display-cardgroup" key={item.id}>
                      <button
                        type="button"
                        className="app-display-cardgroup-head"
                        onClick={() => openEditModal(item)}
                        title="Edit this Cards assignment"
                      >
                        <span className="app-display-cardgroup-title">{item.display_name || category?.name || label}</span>
                        {isInactive ? <span className="app-display-status-dot app-display-status-dot-inline" title="Inactive" /> : null}
                      </button>
                      {tiles.length > 0 ? (
                        <div className="app-display-cardgroup-row">
                          {tiles.map((tile) => (
                            <div className="app-display-descendant-card" key={tile.id}>
                              <span className="app-display-descendant-thumb">
                                {tile.image_url ? (
                                  <img src={tile.image_url} alt="" />
                                ) : (
                                  <span className="app-display-card-fallback">
                                    <ScreenShare size={18} />
                                  </span>
                                )}
                              </span>
                              <span className="app-display-descendant-label">{tile.name}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="app-display-cardgroup-empty">
                          {isLeaf
                            ? "No products in this category yet."
                            : "No sub-categories under this category yet — add some in Manage Categories."}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      </section>
    </PageShell>
  );
}

export default ProductAppDisplayPage;
