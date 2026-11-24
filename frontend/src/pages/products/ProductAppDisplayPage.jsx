import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowLeft, Boxes, ChevronDown, ChevronRight, CornerDownRight, Info, Image as ImageIcon, LayoutGrid, ListTree, Menu, Package, Pencil, Plus, ScreenShare, ShoppingBag, Tag, Trash2, Upload, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import EditingHeader from "../../components/common/EditingHeader";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot, invalidateSnapshotCache } from "../../lib/catalogSnapshotCache";
import { getCachedPageData, setCachedPageData } from "../../lib/trustPageDataCache";
import { usePermissions } from "../../context/PermissionsContext";
import "./ProductsPage.css";
import BoxLoader from "../../components/common/BoxLoader";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";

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
  const location = useLocation();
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
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [insideTab, setInsideTab] = useState("categories");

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

  // Active and inactive categories are both shown.
  const filteredSliderItems = sliderItems;
  const filteredCardItems = cardItems;

  const availableCategoryOptions = useMemo(() => {
    if (modal.type !== "add") return [];
    const usedIds = new Set(getTypeItems(modal.displayType).map((item) => String(item.category_id)));
    return categoryOptions.filter((cat) => !usedIds.has(String(cat.id)));
  }, [categoryOptions, items, modal]);

  const selectedModalCategory = useMemo(() => {
    if (modal.type === "add") return modal.categoryId ? categoryById.get(String(modal.categoryId)) || null : null;
    if (modal.type === "edit") return categoryById.get(String(modal.item.category_id)) || null;
    return null;
  }, [categoryById, modal]);

  // What sits directly inside the category open in the Edit modal.
  const modalCategoryId = modal.type === "edit" ? String(modal.item.category_id) : "";
  const insideCategories = useMemo(() => {
    if (!modalCategoryId) return [];
    return [...(categoriesByParent.get(modalCategoryId) || [])].sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || "")),
    );
  }, [modalCategoryId, categoriesByParent]);
  const insideProducts = useMemo(() => {
    if (!modalCategoryId) return [];
    return [...(productsByCategory.get(modalCategoryId) || [])].sort(
      (a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0) || String(a.name || "").localeCompare(String(b.name || "")),
    );
  }, [modalCategoryId, productsByCategory]);

  // Opens on whichever tab has something to show.
  useEffect(() => {
    if (!modalCategoryId) return;
    setInsideTab(insideCategories.length === 0 && insideProducts.length > 0 ? "products" : "categories");
    // Only when a different category's modal opens, not on every data refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalCategoryId]);

  // The snapshot may be cached; refetch (one catalog "get") whenever the Edit
  // modal opens so newly added sub-categories/products show up.
  useEffect(() => {
    if (!modalCategoryId || !trustId) return;
    let active = true;
    api
      .getCatalogSnapshot(trustId)
      .then((snapshot) => {
        if (!active || !snapshot) return;
        setCategories(snapshot.categories || []);
        setProducts(snapshot.products || []);
        setCachedSnapshot(trustId, snapshot);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [modalCategoryId, trustId]);

  // Coming back from Create Category (via the dropdown's "Add Category"):
  // reopen the Add modal with the new category selected.
  useEffect(() => {
    const displayType = location.state?.reopenAddModal;
    if (!displayType || loading) return;
    const createdId = location.state?.createdCategoryId;
    setModal({
      type: "add",
      displayType,
      categoryId: createdId != null && categoryById.has(String(createdId)) ? createdId : "",
      order: "1",
      displayName: "",
    });
    navigate(location.pathname, { replace: true, state: null });
  }, [location.state, loading, categoryById]);

  function showAlert(message) {
    setAlertMessage(message);
  }

  const openAddModal = (displayType) => {
    setModal({ type: "add", displayType, categoryId: "", order: "1", displayName: "" });
    setIsCategoryDropdownOpen(false);
  };

  // "Add Category" in the dropdown: create the category on its own page, which
  // sends the user back here with the Add modal reopened on the new category.
  const goToCreateCategory = () => {
    if (modal.type !== "add") return;
    navigate("/products/category-create", {
      state: { returnTo: "/products/app-display", reopenAddModal: modal.displayType },
    });
  };

  const openEditModal = (item) => {
    setModal({ type: "edit", item, order: String(item.order ?? ""), displayName: item.display_name || "" });
    setShowCategoryPath(false);
    setIsEditingName(false);
  };

  const modalThemeColor = getLoaderColor();
  const modalThemeStyle = modalThemeColor ? { "--ta": modalThemeColor, "--ta-text": readableTextOn(modalThemeColor) } : undefined;
  const bulkThemeStyle = modalThemeStyle;
  const goBulkUpload = () => navigate("/products/bulk-upload", { state: { returnTo: "/products/app-display" } });

  const closeModal = () => {
    setModal({ type: "closed" });
    setIsCategoryDropdownOpen(false);
    setShowCategoryPath(false);
    setIsEditingName(false);
  };

  // Quick actions from the Edit modal: both pages send the user back here.
  const goToAddSubCategory = () => {
    if (modal.type !== "edit") return;
    navigate("/products/category-create", {
      state: { parentId: modal.item.category_id, returnTo: "/products/app-display" },
    });
  };

  const goToAddProduct = () => {
    if (modal.type !== "edit") return;
    navigate("/products/create", {
      state: { initialCategoryId: modal.item.category_id, returnTo: "/products/app-display", productMode: "product" },
    });
  };

  const startEditingName = (category) => {
    setNameDraft(category?.name || "");
    setIsEditingName(true);
  };

  // Renames the category itself (not just this item's display name). The
  // current parent is sent along because the API treats a missing parent as
  // "move to root".
  const handleRenameCategory = async (category) => {
    if (!category || nameSaving) return false;
    const nextName = nameDraft.trim();
    if (!nextName) {
      showAlert("Category name is required.");
      return false;
    }
    if (nextName === String(category.name || "").trim()) return true;
    const parentId = getCategoryParentId(category);
    const duplicate = (categories || []).some(
      (cat) =>
        String(cat.id) !== String(category.id) &&
        String(getCategoryParentId(cat) ?? "") === String(parentId ?? "") &&
        String(cat.name || "").trim().toLowerCase() === nextName.toLowerCase(),
    );
    if (duplicate) {
      showAlert("This category already exists under the same parent.");
      return false;
    }

    setNameSaving(true);
    try {
      const result = await api.updateCategory(category.id, { name: nextName, parentId: parentId ?? "" });
      if (!result?.ok) throw new Error(result?.message || "Failed to rename category.");
      setCategories((prev) => prev.map((cat) => (String(cat.id) === String(category.id) ? { ...cat, name: nextName } : cat)));
      invalidateSnapshotCache(trustId);
      toast.success("Category renamed successfully.", { autoClose: 3000 });
      return true;
    } catch (e) {
      showAlert(e.message || "Failed to rename category.");
      return false;
    } finally {
      setNameSaving(false);
    }
  };

  // Edit mode (pencil): the name and the display fields are saved together.
  const handleSaveEdit = async () => {
    if (modal.type !== "edit") return;
    if (isEditingName) {
      const renamed = await handleRenameCategory(categoryById.get(String(modal.item.category_id)));
      if (!renamed) return;
    }
    await handleUpdate();
  };

  // Leaves edit mode and drops any unsaved changes.
  const cancelEditMode = () => {
    setIsEditingName(false);
    setModal((prev) =>
      prev.type === "edit"
        ? { ...prev, order: String(prev.item.order ?? ""), displayName: prev.item.display_name || "" }
        : prev,
    );
  };

  const handleAdd = async () => {
    if (modal.type !== "add") return;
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
      // Inactivating a category from the Edit modal closes it ("status-<id>" is the edit modal's busy key).
      if (status === "inactive" && String(busyKey).startsWith("status-")) closeModal();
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
            className="module-page-back products-back-btn app-display-back-btn"
            aria-label="Back to dashboard"
            onClick={() => navigate("/dashboard")}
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
      <section className="products-shell app-display-shell">
        <EditingHeader
          showBanner={false}
          actions={
            <button
              type="button"
              className="sd2-bulk-top sd2-bulk-top--desktop"
              style={bulkThemeStyle}
              onClick={goBulkUpload}
              disabled={!permissions.can_add}
              title={!permissions.can_add ? "You do not have add access for products" : "Bulk Upload"}
            >
              <Upload size={16} />
              Bulk Upload
            </button>
          }
        />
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
        {modal.type === "edit"
          ? (() => {
              const editedCategory = categoryById.get(String(modal.item.category_id));
              const isActive = String(editedCategory?.status || "active").toLowerCase() === "active";
              const statusBusyKey = `status-${modal.item.id}`;
              const statusDisabled = busyId === statusBusyKey || !permissions.can_edit || !editedCategory;
              const pathText = buildCategoryPathLabel(editedCategory, categoryById);
              return (
                <div className="products-modal-overlay" onClick={closeModal}>
                  <div className="products-modal sd3-modal" style={modalThemeStyle} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                    <div className="sd3-head">
                      <span className="sd3-head-icon" aria-hidden="true">
                        <LayoutGrid size={22} />
                      </span>
                      <div className="sd3-head-copy">
                        {isEditingName ? (
                          <input
                            className="sd3-name-input"
                            type="text"
                            autoFocus
                            aria-label="Category name"
                            value={nameDraft}
                            disabled={nameSaving}
                            onChange={(e) => setNameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleSaveEdit();
                              } else if (e.key === "Escape") {
                                e.stopPropagation();
                                cancelEditMode();
                              }
                            }}
                          />
                        ) : (
                          <>
                            <div className="sd3-title-row">
                              <h3>{editedCategory?.name || "Untitled category"}</h3>
                              <button
                                type="button"
                                className="sd3-pencil"
                                aria-label="Edit category"
                                title={!permissions.can_edit ? "You do not have edit access for products" : "Edit category"}
                                disabled={!permissions.can_edit}
                                onClick={() => startEditingName(editedCategory)}
                              >
                                <Pencil size={13} />
                              </button>
                            </div>
                            <p className="sd3-path">
                              {showCategoryPath && pathText ? <strong>{pathText.split(" > ").join(" › ")}</strong> : null}
                              {showCategoryPath && pathText ? " " : null}
                              <button type="button" className="sd3-path-link" onClick={() => setShowCategoryPath((prev) => !prev)} aria-expanded={showCategoryPath}>
                                {showCategoryPath ? "Hide path" : "View path"}
                              </button>
                            </p>
                          </>
                        )}
                      </div>
                      <button type="button" className="sd3-close" onClick={closeModal} aria-label="Close">
                        <X size={18} />
                      </button>
                    </div>

                    <div className={isActive ? "sd3-status on" : "sd3-status"}>
                      <div>
                        <strong>{isActive ? "Active" : "Inactive"}</strong>
                        <span>{isActive ? "Members can see this category in the app" : "Hidden from members in the app"}</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isActive}
                        aria-label="Category status"
                        title={!permissions.can_edit ? "You do not have edit access for products" : isActive ? "Click to inactivate" : "Click to activate"}
                        className={isActive ? "sd3-switch on" : "sd3-switch"}
                        disabled={statusDisabled}
                        onClick={() => handleCategoryStatusChange(editedCategory.id, isActive ? "inactive" : "active", statusBusyKey)}
                      >
                        <span />
                      </button>
                    </div>

                    {isEditingName ? (
                      <>
                    <div className="sd3-fields">
                      <label>
                        <span>Display order</span>
                        <input
                          type="number"
                          min="0"
                          value={modal.order ?? ""}
                          onChange={(e) => setModal((prev) => ({ ...prev, order: e.target.value }))}
                        />
                      </label>
                      <label>
                        <span>Display name (optional)</span>
                        <input
                          type="text"
                          placeholder="Display name (optional)"
                          value={modal.displayName ?? ""}
                          onChange={(e) => setModal((prev) => ({ ...prev, displayName: e.target.value }))}
                        />
                      </label>
                    </div>
                    <div className="sd3-edit-buttons">
                      <button type="button" className="sd3-btn" onClick={cancelEditMode} disabled={nameSaving}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="sd3-btn primary"
                        onClick={handleSaveEdit}
                        disabled={busyId === String(modal.item.id) || !permissions.can_edit || nameSaving}
                      >
                        {busyId === String(modal.item.id) || nameSaving ? "Saving..." : "Save"}
                      </button>
                    </div>
                      </>
                    ) : (
                      <>
                    <div className="sd3-actions">
                      <button
                        type="button"
                        className="sd3-action"
                        onClick={goToAddSubCategory}
                        disabled={!permissions.can_add}
                        title={!permissions.can_add ? "You do not have add access for products" : ""}
                      >
                        <span className="sd3-action-icon amber">
                          <CornerDownRight size={18} />
                        </span>
                        Add sub-category
                      </button>
                      <button
                        type="button"
                        className="sd3-action"
                        onClick={goToAddProduct}
                        disabled={!permissions.can_add}
                        title={!permissions.can_add ? "You do not have add access for products" : ""}
                      >
                        <span className="sd3-action-icon teal">
                          <Package size={18} />
                        </span>
                        Add product
                      </button>
                    </div>

                    <div className="sd3-inside">
                      <h4 className="sd3-inside-title">See what is already inside</h4>
                      <div className="sd3-tabs" role="tablist">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={insideTab === "categories"}
                          className={insideTab === "categories" ? "sd3-tab active" : "sd3-tab"}
                          onClick={() => setInsideTab("categories")}
                        >
                          <LayoutGrid size={15} /> Categories ({insideCategories.length})
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={insideTab === "products"}
                          className={insideTab === "products" ? "sd3-tab active" : "sd3-tab"}
                          onClick={() => setInsideTab("products")}
                        >
                          <Package size={15} /> Products ({insideProducts.length})
                        </button>
                      </div>

                      {insideTab === "categories" ? (
                        insideCategories.length === 0 ? (
                          <p className="sd3-inside-empty">No categories inside yet.</p>
                        ) : (
                          <div className="sd3-mini-grid">
                            {insideCategories.slice(0, 3).map((cat) => (
                              <button
                                type="button"
                                key={cat.id}
                                className="sd3-mini-tile"
                                onClick={() => navigate(`/products/category/${cat.id}`)}
                                title={cat.name}
                              >
                                <span className="sd3-mini-thumb">
                                  {cat.image_url ? <img src={cat.image_url} alt="" /> : <ImageIcon size={22} />}
                                  {String(cat.status || "active").toLowerCase() === "inactive" ? (
                                    <span className="app-display-status-dot" title="Inactive" />
                                  ) : null}
                                </span>
                                <span className="sd3-mini-label">
                                  <span>{cat.name}</span>
                                  <ChevronRight size={14} />
                                </span>
                              </button>
                            ))}
                            {insideCategories.length > 3 ? (
                              <button
                                type="button"
                                className="sd3-mini-tile view-all"
                                onClick={() => navigate(`/products/category/${modal.item.category_id}`)}
                              >
                                <span className="sd3-mini-thumb plus">
                                  <Plus size={18} />
                                </span>
                                <span className="sd3-mini-label">
                                  <span>View all</span>
                                </span>
                              </button>
                            ) : null}
                          </div>
                        )
                      ) : insideProducts.length === 0 ? (
                        <p className="sd3-inside-empty">No products inside yet.</p>
                      ) : (
                        <div className="sd3-mini-grid">
                          {insideProducts.slice(0, 3).map((product) => {
                            const productInactive = String(product.status || "active").toLowerCase() !== "active";
                            return (
                              <button
                                type="button"
                                key={product.id}
                                className={productInactive ? "sd3-mini-tile dim" : "sd3-mini-tile"}
                                onClick={() =>
                                  navigate(`/products/detail/${product.id}`, {
                                    state: { returnTo: "/products/app-display" },
                                  })
                                }
                                title={product.name}
                              >
                                <span className="sd3-mini-thumb">
                                  {product.imageUrl ? <img src={product.imageUrl} alt="" /> : <ImageIcon size={22} />}
                                  {productInactive ? <span className="app-display-status-dot" title={product.status} /> : null}
                                </span>
                                <span className="sd3-mini-label">
                                  <span>{product.name}</span>
                                  <ChevronRight size={14} />
                                </span>
                              </button>
                            );
                          })}
                          {insideProducts.length > 3 ? (
                            <button
                              type="button"
                              className="sd3-mini-tile view-all"
                              onClick={() => navigate("/products/list", { state: { categoryId: modal.item.category_id } })}
                            >
                              <span className="sd3-mini-thumb plus">
                                <Plus size={18} />
                              </span>
                              <span className="sd3-mini-label">
                                <span>View all</span>
                              </span>
                            </button>
                          ) : null}
                        </div>
                      )}

                      <p className="sd3-inside-note">
                        <Info size={16} />
                        <span>If this category has smaller categories, customers see those first. If not, they see products.</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      className="sd3-remove"
                      onClick={() => handleDelete(modal.item)}
                      disabled={!permissions.can_delete}
                      title={!permissions.can_delete ? "You do not have delete access for products" : ""}
                    >
                      <Trash2 size={16} />
                      Remove category
                    </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })()
          : null}
        {modal.type === "add" ? (
          <div className="products-modal-overlay" onClick={closeModal}>
            <div className="products-modal sd3-modal sd3-add" style={modalThemeStyle} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
              <div className="sd3-head">
                <span className="sd3-head-icon" aria-hidden="true">
                  <Plus size={22} />
                </span>
                <div className="sd3-head-copy">
                  <div className="sd3-title-row">
                    <h3>{`Add to ${modal.displayType === "slider" ? "Slider" : "Cards"}`}</h3>
                  </div>
                  <p className="sd3-path">
                    {modal.displayType === "slider" ? "Round shortcut on the shop page" : "Product row on the shop page"}
                  </p>
                </div>
                <button type="button" className="sd3-close" onClick={closeModal} aria-label="Close">
                  <X size={18} />
                </button>
              </div>

              <div className="products-field sd3-field">
                <span>Category</span>
                <div className="products-combobox">
                  <button
                    type="button"
                    className="setu-input app-display-select-trigger"
                    aria-haspopup="listbox"
                    aria-expanded={isCategoryDropdownOpen}
                    onClick={() => setIsCategoryDropdownOpen((open) => !open)}
                    onBlur={() => setIsCategoryDropdownOpen(false)}
                  >
                    <span className={selectedModalCategory ? "" : "app-display-select-placeholder"}>
                      {selectedModalCategory ? buildCategoryPathLabel(selectedModalCategory, categoryById) : "Select a category"}
                    </span>
                    <ChevronDown size={16} />
                  </button>
                  {isCategoryDropdownOpen ? (
                    <ul className="products-combobox-list" role="listbox">
                      <li
                        role="option"
                        aria-selected="false"
                        className="products-combobox-option app-display-add-category-option"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={goToCreateCategory}
                      >
                        <Plus size={14} /> Add Category
                      </li>
                      {availableCategoryOptions.length === 0 ? (
                        <li className="products-combobox-empty">All categories already added</li>
                      ) : (
                        availableCategoryOptions.map((cat) => (
                          <li
                            key={cat.id}
                            role="option"
                            aria-selected={String(cat.id) === String(modal.categoryId)}
                            className={
                              String(cat.id) === String(modal.categoryId)
                                ? "products-combobox-option active"
                                : "products-combobox-option"
                            }
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              setModal((prev) => (prev.type === "add" ? { ...prev, categoryId: cat.id } : prev));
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
              </div>

              {selectedModalCategory
                ? (() => {
                    const isActive = String(selectedModalCategory.status || "active").toLowerCase() === "active";
                    const statusBusyKey = "new-status";
                    return (
                      <div className={isActive ? "sd3-status on" : "sd3-status"}>
                        <div>
                          <strong>{isActive ? "Active" : "Inactive"}</strong>
                          <span>{isActive ? "Members can see this category in the shop" : "Hidden from members in the shop"}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isActive}
                          aria-label="Category status"
                          title={!permissions.can_edit ? "You do not have edit access for products" : isActive ? "Click to inactivate" : "Click to activate"}
                          className={isActive ? "sd3-switch on" : "sd3-switch"}
                          disabled={busyId === statusBusyKey || !permissions.can_edit}
                          onClick={() => handleCategoryStatusChange(selectedModalCategory.id, isActive ? "inactive" : "active", statusBusyKey)}
                        >
                          <span />
                        </button>
                      </div>
                    );
                  })()
                : null}

              <div className="sd3-fields">
                <label>
                  <span>Display order</span>
                  <input
                    type="number"
                    min="0"
                    value={modal.order ?? ""}
                    onChange={(e) => setModal((prev) => ({ ...prev, order: e.target.value }))}
                  />
                </label>
                <label>
                  <span>Display name (optional)</span>
                  <input
                    type="text"
                    placeholder="Display name (optional)"
                    value={modal.displayName ?? ""}
                    onChange={(e) => setModal((prev) => ({ ...prev, displayName: e.target.value }))}
                  />
                </label>
              </div>

              <div className="sd3-edit-buttons">
                <button type="button" className="sd3-btn" onClick={closeModal} disabled={busyId === "new"}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="sd3-btn primary"
                  onClick={handleAdd}
                  disabled={busyId === "new" || !permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for products" : ""}
                >
                  {busyId === "new" ? "Saving..." : "Save"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        <div className="products-display-section products-display-section--compact">
          {loading ? (
            <BoxLoader title="Loading display order" steps={["Fetching display settings…", "Loading product images…", "Arranging display order…"]} style={modalThemeColor ? { "--ta": modalThemeColor } : undefined} />
          ) : null}
          {!loading && loadError ? <div className="products-error">{loadError}</div> : null}

          {!loading && !loadError ? (
            <>
              <div className="sd2-label-row">
                <h3 className="sd2-label">Product page layout</h3>
                <button
                  type="button"
                  className="sd2-bulk-top sd2-bulk-top--mobile"
                  style={bulkThemeStyle}
                  onClick={goBulkUpload}
                  disabled={!permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for products" : "Bulk Upload"}
                >
                  <Upload size={15} />
                  Bulk Upload
                </button>
              </div>

              <section className="sd2-card">
                <div className="sd2-head">
                  <div className="sd2-head-copy">
                    <h4>Slider</h4>
                  </div>
                </div>
                <div className="sd2-circles" role="list">
                  <button
                    type="button"
                    className="sd2-circle add"
                    role="listitem"
                    onClick={() => navigate("/products/create", { state: { returnTo: "/products/app-display", productMode: "product" } })}
                    disabled={!permissions.can_add}
                    title={!permissions.can_add ? "You do not have add access for products" : "Add Product"}
                  >
                    <span className="sd2-circle-thumb">
                      <Plus size={22} />
                    </span>
                    <span className="sd2-circle-label">Add</span>
                  </button>
                  {filteredSliderItems.map((item, index) => {
                    const category = categoryById.get(String(item.category_id));
                    const isInactive = String(category?.status || "active").toLowerCase() === "inactive";
                    const label = category ? buildCategoryPathLabel(category, categoryById) : item.display_name || "Untitled";
                    return (
                      <button
                        type="button"
                        key={item.id}
                        className={`sd2-circle tone-${index % 4}`}
                        role="listitem"
                        onClick={() => openEditModal(item)}
                        title={label}
                      >
                        <span className="sd2-circle-thumb">
                          {category?.image_url ? <img src={category.image_url} alt="" /> : <ImageIcon size={22} />}
                          {isInactive ? <span className="app-display-status-dot" title="Inactive" /> : null}
                        </span>
                        <span className="sd2-circle-label">{category?.name || label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {filteredCardItems.length > 0 ? (
                <button
                  type="button"
                  className="sd2-add-section"
                  onClick={() => navigate("/products/create", { state: { returnTo: "/products/app-display", productMode: "product" } })}
                  disabled={!permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for products" : "Add Product"}
                >
                  <Plus size={16} />
                  Add
                </button>
              ) : null}

              {filteredCardItems.length === 0 ? (
                <section className="sd2-card">
                  <div className="sd2-head">
                    <div className="sd2-head-copy">
                      <h4>Cards</h4>
                      <p>Empty · not shown to members yet</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="sd2-empty-add"
                    onClick={() => navigate("/products/create", { state: { returnTo: "/products/app-display", productMode: "product" } })}
                    disabled={!permissions.can_add}
                    title={!permissions.can_add ? "You do not have add access for products" : "Add Product"}
                  >
                    <Plus size={22} />
                    <strong>Add your first card</strong>
                    <span>Big banners for offers or featured items</span>
                  </button>
                </section>
              ) : null}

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
                  <section
                    className="sd2-card sd2-card--clickable"
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Edit ${item.display_name || category?.name || label}`}
                    onClick={(e) => {
                      // Ignore clicks on the tile strip's own scrollbar / empty gaps.
                      if (e.target instanceof Element && e.target.classList.contains("sd2-tiles")) return;
                      openEditModal(item);
                    }}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        openEditModal(item);
                      }
                    }}
                  >
                    <div className="sd2-head">
                      <div className="sd2-head-copy">
                        <h4>
                          {item.display_name || category?.name || label}
                          {isInactive ? <span className="app-display-status-dot app-display-status-dot-inline" title="Inactive" /> : null}
                        </h4>
                      </div>
                      <button
                        type="button"
                        className="sd2-edit-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditModal(item);
                        }}
                      >
                        Edit
                      </button>
                    </div>
                    {tiles.length > 0 ? (
                      <div className="sd2-tiles">
                        {tiles.map((tile, index) => (
                          <div className="sd2-tile" key={tile.id}>
                            <span className={`sd2-tile-thumb tone-${index % 3}`}>
                              {tile.image_url ? <img src={tile.image_url} alt="" /> : <ImageIcon size={22} />}
                            </span>
                            <span className="sd2-tile-label">{tile.name}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="sd2-note">
                        {isLeaf
                          ? "No products in this category yet."
                          : "No sub-categories under this category yet — add some in Manage Categories."}
                      </p>
                    )}
                  </section>
                );
              })}
            </>
          ) : null}

          <div className="products-display-tabs-row products-display-tabs-row--bottom">
            <div className="app-display-links" role="group" aria-label="Go to">
              <button type="button" className="app-display-link amber" onClick={() => navigate("/products/category-hierarchy")}>
                <span className="app-display-link-icon">
                  <LayoutGrid size={20} />
                </span>
                <span className="app-display-link-copy">
                  <strong>Categories</strong>
                  <span>Add or edit</span>
                </span>
              </button>
              <button type="button" className="app-display-link teal" onClick={() => navigate("/products/list")}>
                <span className="app-display-link-icon">
                  <Package size={20} />
                </span>
                <span className="app-display-link-copy">
                  <strong>Products</strong>
                  <span>Add or edit</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}

export default ProductAppDisplayPage;
