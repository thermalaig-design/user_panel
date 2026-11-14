import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Boxes, ChevronDown, ChevronRight, CornerDownRight, FolderTree, GripVertical, LayoutGrid, Menu, MoreVertical, Package, Plus, Pencil, Search, ShoppingBag, Tag, Trash2, Image as ImageIcon, SquarePen, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import PageShell from "../../components/layout/PageShell";
import CategoryPhotoCropModal from "../../components/products/CategoryPhotoCropModal";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot } from "../../lib/catalogSnapshotCache";
import { usePermissions } from "../../context/PermissionsContext";
import "./ProductsPage.css";
import BoxLoader from "../../components/common/BoxLoader";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";

// The category detail now lives on its own page (/products/category/:id).
const SHOW_INLINE_DETAIL = false;

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const MAX_CATEGORY_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;

const ATTRIBUTE_TYPE_OPTIONS = [
  { value: "display", label: "Display" },
  { value: "select", label: "Select" },
  { value: "multiselect", label: "Multiselect" },
];

function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatSizeKb(kb) {
  const size = Number(kb);
  if (!Number.isFinite(size) || size <= 0) return "0 KB";
  if (size >= 1024) return `${(size / 1024).toFixed(2)} MB`;
  return `${size.toFixed(size >= 100 ? 0 : 1)} KB`;
}

function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

function buildTree(rows) {
  const byParent = new Map();
  for (const row of rows) {
    const key = row.parent_id == null ? null : String(row.parent_id);
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(row);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }
  return byParent;
}

function getDescendantIds(tree, parentId) {
  const children = tree.get(String(parentId)) || [];
  const ids = [];
  for (const child of children) {
    ids.push(String(child.id));
    ids.push(...getDescendantIds(tree, child.id));
  }
  return ids;
}

function ProductCategoryHierarchyPage() {
  const navigate = useNavigate();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [snapshot, setSnapshot] = useState({ categories: [], attributes: [], products: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(() => new Set());
  const [selectedCategoryId, setSelectedCategoryId] = useState(null);
  const [editName, setEditName] = useState("");
  const [editStatus, setEditStatus] = useState("active");
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState("");
  const [cropFile, setCropFile] = useState(null);
  const [newAttributeName, setNewAttributeName] = useState("");
  const [newAttributeType, setNewAttributeType] = useState("display");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [alertMessage, setAlertMessage] = useState("");
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAttributeModal, setShowAttributeModal] = useState(false);
  const [showRemoveImageConfirm, setShowRemoveImageConfirm] = useState(false);
  const [attributeModal, setAttributeModal] = useState(null);
  const [editParentId, setEditParentId] = useState("");
  const [categoryDrafts, setCategoryDrafts] = useState({});
  const [isMobileLayout, setIsMobileLayout] = useState(false);
  const [mobileView, setMobileView] = useState("list");
  const [expandedProductGroups, setExpandedProductGroups] = useState(() => new Set());
  const [displayOrders, setDisplayOrders] = useState([]);
  const [displayType, setDisplayType] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [displayOrderValue, setDisplayOrderValue] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [quickCategoryId, setQuickCategoryId] = useState(null);
  const [quickShowPath, setQuickShowPath] = useState(false);
  const [drag, setDrag] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [moveCategoryId, setMoveCategoryId] = useState(null);
  const [moveSearch, setMoveSearch] = useState("");
  const [moveConfirm, setMoveConfirm] = useState(null);
  const dragRef = useRef(null);
  const dropRef = useRef(null);
  const detailRef = useRef(null);
  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  const reload = async () => {
    if (!trustId) return;
    const data = await api.getCatalogSnapshot(trustId);
    setSnapshot({
      categories: data?.categories || [],
      attributes: data?.attributes || [],
      products: data?.products || [],
    });
    setCachedSnapshot(trustId, data);
  };

  useEffect(() => {
    let active = true;
    async function load() {
      if (!trustId) {
        if (active) {
          setLoading(false);
          setSnapshot({ categories: [], attributes: [], products: [] });
          setError("No trust selected.");
        }
        return;
      }

      const cachedSnapshot = getCachedSnapshot(trustId);
      if (cachedSnapshot) {
        setSnapshot({
          categories: cachedSnapshot?.categories || [],
          attributes: cachedSnapshot?.attributes || [],
          products: cachedSnapshot?.products || [],
        });
        setLoading(false);
      } else {
        setLoading(true);
      }
      try {
        const [catalog, displayRows] = await Promise.all([
          cachedSnapshot ? Promise.resolve(cachedSnapshot) : api.getCatalogSnapshot(trustId),
          api.getAppDisplayOrder(trustId),
        ]);
        if (!active) return;
        setSnapshot({
          categories: catalog?.categories || [],
          attributes: catalog?.attributes || [],
          products: catalog?.products || [],
        });
        setDisplayOrders(displayRows || []);
        if (!cachedSnapshot) setCachedSnapshot(trustId, catalog);
        setError("");
      } catch (e) {
        if (!active) return;
        setError(e.message || "Failed to load category hierarchy.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [trustId]);

  useEffect(() => {
    if (selectedCategoryId == null && snapshot.categories?.length > 0) {
      const firstRoot = snapshot.categories.find((cat) => !cat.parent_id) || snapshot.categories[0];
      setSelectedCategoryId(firstRoot?.id ?? null);
    }
  }, [snapshot.categories, selectedCategoryId]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const media = window.matchMedia("(max-width: 720px)");
    const syncLayout = () => setIsMobileLayout(media.matches);

    syncLayout();
    media.addEventListener("change", syncLayout);
    return () => media.removeEventListener("change", syncLayout);
  }, []);

  useEffect(() => {
    if (!uploadFile) {
      setUploadPreviewUrl("");
      return undefined;
    }

    const previewUrl = URL.createObjectURL(uploadFile);
    setUploadPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [uploadFile]);

  useEffect(() => {
    if (!isMobileLayout) {
      setMobileView("list");
    }
  }, [isMobileLayout]);

  const tree = useMemo(() => buildTree(snapshot.categories || []), [snapshot.categories]);
  const roots = tree.get(null) || [];
  const totalImageSizeKb = useMemo(
    () => (snapshot.categories || []).reduce((sum, cat) => sum + (Number(cat.imageSizeKb) || 0), 0),
    [snapshot.categories],
  );
  const productCountByCategoryId = useMemo(() => {
    const counts = new Map();
    for (const product of snapshot.products || []) {
      const key = product.categoryId;
      if (key == null) continue;
      const normalizedKey = String(key);
      counts.set(normalizedKey, (counts.get(normalizedKey) || 0) + 1);
    }
    return counts;
  }, [snapshot.products]);

  const selectedCategory = useMemo(
    () => snapshot.categories.find((cat) => String(cat.id) === String(selectedCategoryId)) || null,
    [snapshot.categories, selectedCategoryId],
  );

  const selectedDraft = selectedCategoryId != null ? categoryDrafts[selectedCategoryId] || null : null;

  const selectedDescendantIds = useMemo(
    () => (selectedCategory ? [String(selectedCategory.id), ...getDescendantIds(tree, selectedCategory.id)] : []),
    [selectedCategory, tree],
  );

  const selectedProducts = useMemo(
    () => (snapshot.products || []).filter((product) => selectedDescendantIds.includes(String(product.categoryId))),
    [snapshot.products, selectedDescendantIds],
  );

  const productGroups = useMemo(() => {
    const byCategoryId = new Map();
    for (const product of selectedProducts) {
      const key = String(product.categoryId);
      if (!byCategoryId.has(key)) byCategoryId.set(key, []);
      byCategoryId.get(key).push(product);
    }
    const catById = new Map((snapshot.categories || []).map((cat) => [String(cat.id), cat]));
    return Array.from(byCategoryId.entries())
      .map(([categoryId, products]) => ({
        categoryId,
        categoryName: catById.get(categoryId)?.name || "Unassigned",
        products,
      }))
      .sort((a, b) => a.categoryName.localeCompare(b.categoryName));
  }, [selectedProducts, snapshot.categories]);

  const selectedAttributes = useMemo(
    () =>
      (snapshot.attributes || []).filter(
        (attr) => String(attr.category_id) === String(selectedCategoryId) && attr.status !== "inactive",
      ),
    [snapshot.attributes, selectedCategoryId],
  );

  const selectedCategoryStatus = String(selectedCategory?.status || "active").toLowerCase();
  const isSelectedCategoryActive = selectedCategoryStatus === "active";

  const currentDisplayEntry = useMemo(
    () =>
      displayOrders.find(
        (row) => String(row.category_id) === String(selectedCategoryId) && String(row.display_type).toLowerCase() === displayType,
      ) || null,
    [displayOrders, selectedCategoryId, displayType],
  );

  const categoryOptions = useMemo(
    () =>
      (snapshot.categories || [])
        .filter((cat) => String(cat.id) !== String(selectedCategoryId))
        .map((cat) => ({
          id: cat.id,
          label: cat.parent_id
            ? `${snapshot.categories.find((x) => String(x.id) === String(cat.parent_id))?.name || "Parent"} > ${cat.name}`
            : cat.name,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [snapshot.categories, selectedCategoryId],
  );

  const toggle = (id) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleProductGroup = (categoryId) => {
    setExpandedProductGroups((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      return next;
    });
  };

  const openEditProduct = (product) => {
    navigate("/products/create", {
      state: { editProductId: product.id, returnTo: "/products/category-hierarchy" },
    });
  };

  const countDescendants = (parentId) => getDescendantIds(tree, parentId).length;

  // While searching, keep a category if it or any of its descendants matches.
  const searchTerm = categorySearch.trim().toLowerCase();
  const visibleIds = useMemo(() => {
    if (!searchTerm) return null;
    const visible = new Set();
    const mark = (node) => {
      const kids = tree.get(String(node.id)) || [];
      let keep = String(node.name || "").toLowerCase().includes(searchTerm);
      for (const kid of kids) {
        if (mark(kid)) keep = true;
      }
      if (keep) visible.add(String(node.id));
      return keep;
    };
    for (const root of tree.get(null) || []) mark(root);
    return visible;
  }, [searchTerm, tree]);

  const renderNode = (node, depth = 0, parentName = "") => {
    if (visibleIds && !visibleIds.has(String(node.id))) return null;
    const children = tree.get(String(node.id)) || [];
    const hasChildren = children.length > 0;
    const isOpen = Boolean(searchTerm) || expanded.has(node.id);
    const isSelected = String(selectedCategoryId) === String(node.id);
    const directProductCount = productCountByCategoryId.get(String(node.id)) || 0;
    const isInactive = String(node.status || "active").toLowerCase() === "inactive";
    const openCategory = () => navigate(`/products/category/${node.id}`);

    return (
      <div key={node.id} className={depth === 0 ? "phv2-node" : "phv2-node child"}>
        <div
          data-cat-id={node.id}
          className={`phv2-row${isSelected ? " selected" : ""}${isInactive ? " inactive" : ""}${dropTarget === String(node.id) ? " drop-target" : ""}${drag?.id === String(node.id) ? " is-dragging" : ""}`}
          onClick={openCategory}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openCategory();
            }
          }}
        >
          <span className="phv2-toggle-slot">
            {hasChildren ? (
              <button
                type="button"
                className="phv2-toggle"
                aria-label={isOpen ? "Collapse" : "Expand"}
                aria-expanded={isOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(node.id);
                }}
              >
                {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
            ) : null}
          </span>
          <span className={`phv2-thumb tone-${Math.abs(Number(String(node.id).replace(/\D/g, "")) || String(node.id).length) % 5}`}>
            {node.image_url ? <img src={node.image_url} alt="" loading="lazy" decoding="async" /> : <ImageIcon size={18} />}
          </span>
          <span className="phv2-copy">
            <strong>{node.name}</strong>
            <span className={hasChildren ? "phv2-sub parent" : "phv2-sub"}>
              {hasChildren
                ? `${children.length} sub-categor${children.length === 1 ? "y" : "ies"}`
                : depth > 0
                  ? `In ${parentName}`
                  : "No sub-categories"}
              {isInactive ? " · Hidden" : ""}
            </span>
          </span>
          <span className={directProductCount > 0 ? "phv2-count has" : "phv2-count"}>
            {directProductCount} product{directProductCount === 1 ? "" : "s"}
          </span>
          {permissions.can_edit ? (
            <button
              type="button"
              className="phv2-grip"
              aria-label={`Drag ${node.name} to move it`}
              title="Drag to move into another category"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => startDrag(e, node)}
              onPointerMove={moveDrag}
              onPointerUp={() => endDrag(false)}
              onPointerCancel={() => endDrag(true)}
            >
              <GripVertical size={16} />
            </button>
          ) : null}
          <button
            type="button"
            className="phv2-kebab"
            aria-label={`Manage ${node.name}`}
            onClick={(e) => {
              e.stopPropagation();
              setQuickShowPath(false);
              setQuickCategoryId(node.id);
            }}
          >
            <MoreVertical size={16} />
          </button>
        </div>
        {hasChildren && isOpen ? <div className="phv2-children">{children.map((child) => renderNode(child, depth + 1, node.name))}</div> : null}
      </div>
    );
  };

  // ── Move a category under another parent (drag handle or "Move to…") ──
  const categoryById = useMemo(() => new Map((snapshot.categories || []).map((cat) => [String(cat.id), cat])), [snapshot.categories]);
  const categoryPathLabel = (id) => {
    const parts = [];
    const seen = new Set();
    let cursor = categoryById.get(String(id));
    while (cursor && !seen.has(String(cursor.id))) {
      seen.add(String(cursor.id));
      parts.unshift(cursor.name);
      cursor = cursor.parent_id ? categoryById.get(String(cursor.parent_id)) : null;
    }
    return parts.join(" › ");
  };
  const rootIdOf = (id) => {
    const seen = new Set();
    let cursor = categoryById.get(String(id));
    while (cursor && cursor.parent_id && !seen.has(String(cursor.id))) {
      seen.add(String(cursor.id));
      const parent = categoryById.get(String(cursor.parent_id));
      if (!parent) break;
      cursor = parent;
    }
    return cursor ? String(cursor.id) : "";
  };

  const moveCategory = async (id, newParentId) => {
    const cat = categoryById.get(String(id));
    if (!cat) return;
    if (!permissions.can_edit) {
      toast.error("You do not have edit access for products.", { autoClose: 3000 });
      return;
    }
    const targetId = newParentId == null || newParentId === "" ? null : String(newParentId);
    const currentParent = cat.parent_id == null ? null : String(cat.parent_id);
    if (currentParent === targetId) return;
    if (targetId && (targetId === String(id) || getDescendantIds(tree, id).includes(targetId))) {
      toast.error("A category can't be moved inside itself or its own sub-category.", { autoClose: 3500 });
      return;
    }
    const duplicate = (snapshot.categories || []).some(
      (c) =>
        String(c.id) !== String(id) &&
        (c.parent_id == null ? null : String(c.parent_id)) === targetId &&
        String(c.name).trim().toLowerCase() === String(cat.name).trim().toLowerCase(),
    );
    if (duplicate) {
      toast.error(`"${cat.name}" already exists there.`, { autoClose: 3500 });
      return;
    }
    const treeChanges = targetId ? rootIdOf(targetId) !== rootIdOf(id) : currentParent != null;
    setMoveConfirm({
      id: String(id),
      targetId,
      name: cat.name,
      targetName: targetId ? categoryPathLabel(targetId) : "",
      treeChanges,
    });
  };

  const confirmMove = async () => {
    if (!moveConfirm) return;
    const { id, targetId, name } = moveConfirm;
    const cat = categoryById.get(String(id));
    setBusy(true);
    try {
      const result = await api.updateCategory(id, { name: cat?.name || name, parentId: targetId || "" });
      if (!result?.ok) throw new Error(result?.message || "Failed to move category.");
      await reload();
      if (targetId) {
        const parentRow = categoryById.get(targetId);
        setExpanded((prev) => {
          const next = new Set(prev);
          next.add(parentRow ? parentRow.id : targetId);
          return next;
        });
      }
      setMoveConfirm(null);
      toast.success(`Moved "${name}".`, { autoClose: 2500 });
    } catch (e) {
      setMoveConfirm(null);
      toast.error(e.message || "Failed to move category.", { autoClose: 3500 });
    } finally {
      setBusy(false);
    }
  };

  const getScrollParent = (el) => {
    let node = el?.parentElement;
    while (node && node !== document.body) {
      const overflowY = getComputedStyle(node).overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight) return node;
      node = node.parentElement;
    }
    return null;
  };

  const startDrag = (e, node) => {
    if (!permissions.can_edit || busy || e.button > 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      id: String(node.id),
      blocked: new Set([String(node.id), ...getDescendantIds(tree, node.id)]),
      hasParent: Boolean(node.parent_id),
      scroller: getScrollParent(e.currentTarget),
    };
    dropRef.current = null;
    setDrag({ id: String(node.id), name: node.name, hasParent: Boolean(node.parent_id), x: e.clientX, y: e.clientY });
    setDropTarget(null);
  };

  const moveDrag = (e) => {
    const d = dragRef.current;
    if (!d) return;
    setDrag((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : prev));
    const el = document.elementFromPoint(e.clientX, e.clientY);
    let target = null;
    const row = el?.closest?.("[data-cat-id]");
    if (row) {
      const tid = row.getAttribute("data-cat-id");
      if (!d.blocked.has(tid)) target = tid;
    } else if (d.hasParent && el?.closest?.("[data-drop-root]")) {
      target = "root";
    }
    dropRef.current = target;
    setDropTarget(target);
    // Auto-scroll near the top / bottom edge while dragging.
    const bounds = d.scroller ? d.scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const step = e.clientY < bounds.top + 70 ? -14 : e.clientY > bounds.bottom - 70 ? 14 : 0;
    if (step) {
      if (d.scroller) d.scroller.scrollTop += step;
      else window.scrollBy(0, step);
    }
  };

  const endDrag = (cancelled) => {
    const d = dragRef.current;
    const target = dropRef.current;
    dragRef.current = null;
    dropRef.current = null;
    setDrag(null);
    setDropTarget(null);
    if (!d || cancelled || !target) return;
    moveCategory(d.id, target === "root" ? null : target);
  };

  const isDragging = drag !== null;
  useEffect(() => {
    if (!isDragging) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") endDrag(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isDragging]); // eslint-disable-line react-hooks/exhaustive-deps

  const quickCategory = useMemo(
    () => (snapshot.categories || []).find((cat) => String(cat.id) === String(quickCategoryId)) || null,
    [snapshot.categories, quickCategoryId],
  );

  const handleQuickStatus = async () => {
    if (!quickCategory) return;
    const nextStatus = String(quickCategory.status || "active").toLowerCase() === "active" ? "inactive" : "active";
    setBusy(true);
    try {
      const result = await api.updateCategoryStatus(quickCategory.id, nextStatus);
      if (!result?.ok) throw new Error(result?.message || "Failed to update category status.");
      await reload();
    } catch (e) {
      toast.error(e.message || "Failed to update category status.", { autoClose: 3000 });
    } finally {
      setBusy(false);
    }
  };

  const handleQuickRemove = async () => {
    if (!quickCategory) return;
    if (!window.confirm(`Delete "${quickCategory.name}" and all its sub-categories?`)) return;
    setBusy(true);
    try {
      const result = await api.deleteCategory(quickCategory.id);
      if (!result?.ok) throw new Error(result?.message || "Failed to delete category.");
      setQuickCategoryId(null);
      await reload();
    } catch (e) {
      toast.error(e.message || "Failed to delete category.", { autoClose: 3000 });
    } finally {
      setBusy(false);
    }
  };

  const handleAddAttribute = async () => {
    if (!selectedCategoryId || !newAttributeName.trim()) return;
    setBusy(true);
    setActionError("");
    try {
      const result = await api.createAttribute(selectedCategoryId, newAttributeName.trim(), newAttributeType);
      if (!result?.ok) throw new Error(result?.message || "Failed to add attribute.");
      setNewAttributeName("");
      setNewAttributeType("display");
      await reload();
    } catch (e) {
      setActionError(e.message || "Failed to add attribute.");
    } finally {
      setBusy(false);
    }
  };

  const openAttributeModal = (attr) => {
    setAttributeModal({ ...attr, attribute_type: attr.attribute_type || "display" });
    setShowAttributeModal(true);
  };

  const handleSaveAttribute = async () => {
    if (!attributeModal?.id || !attributeModal?.attribute_name?.trim()) return;
    setBusy(true);
    setActionError("");
    try {
      const result = await api.updateAttribute(
        attributeModal.id,
        attributeModal.attribute_name.trim(),
        attributeModal.attribute_type,
      );
      if (!result?.ok) throw new Error(result?.message || "Failed to update attribute.");
      setShowAttributeModal(false);
      setAttributeModal(null);
      await reload();
    } catch (e) {
      setActionError(e.message || "Failed to update attribute.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAttribute = async (attrId) => {
    const confirmRemove = window.confirm("Remove this attribute?");
    if (!confirmRemove) return;
    setBusy(true);
    setActionError("");
    try {
      const result = await api.deleteAttribute(attrId);
      if (!result?.ok) throw new Error(result?.message || "Failed to remove attribute.");
      await reload();
    } catch (e) {
      setActionError(e.message || "Failed to remove attribute.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDisplay = async () => {
    if (!selectedCategoryId) return;
    if (!displayType) {
      setAlertMessage("Select a display type first.");
      return;
    }
    if (displayOrderValue === "") {
      setAlertMessage("Order is required.");
      return;
    }
    if (!isSelectedCategoryActive) {
      setAlertMessage("Activate the category first before assigning display settings.");
      return;
    }
    setBusy(true);
    setActionError("");
    try {
      if (currentDisplayEntry) {
        const result = await api.updateAppDisplayItem(currentDisplayEntry.id, {
          order: displayOrderValue,
          display_name: displayName,
        });
        const updated = result?.item;
        if (updated) {
          setDisplayOrders((prev) => prev.map((row) => (String(row.id) === String(updated.id) ? updated : row)));
        }
        toast.success("Display order updated successfully.", { autoClose: 3000 });
      } else {
        const result = await api.createAppDisplayItem({
          category_id: selectedCategoryId,
          display_type: displayType,
          order: displayOrderValue,
          display_name: displayName,
        });
        const created = result?.item;
        if (created) {
          setDisplayOrders((prev) => [...prev, created]);
        }
      }
    } catch (e) {
      setActionError(e.message || "Failed to save display settings.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveDisplay = async () => {
    if (!currentDisplayEntry) return;
    const label = displayType === "slider" ? "Slider" : "Cards";
    const confirmRemove = window.confirm(`Remove "${selectedCategory?.name || "this category"}" from ${label}?`);
    if (!confirmRemove) return;
    setBusy(true);
    setActionError("");
    try {
      await api.deleteAppDisplayItem(currentDisplayEntry.id);
      setDisplayOrders((prev) => prev.filter((row) => String(row.id) !== String(currentDisplayEntry.id)));
    } catch (e) {
      setActionError(e.message || "Failed to remove from display.");
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCategory = async () => {
    if (!selectedCategoryId || !editName.trim()) return;
    setBusy(true);
    setActionError("");
    try {
      const payload = { name: editName.trim(), parentId: editParentId || "" };
      const result = await api.updateCategory(selectedCategoryId, payload);
      if (!result?.ok) throw new Error(result?.message || "Failed to update category.");

      const statusResult = await api.updateCategoryStatus(selectedCategoryId, editStatus);
      if (!statusResult?.ok) throw new Error(statusResult?.message || "Failed to update category status.");

      if (uploadFile) {
        const uploadResult = await api.updateCategoryImage(selectedCategoryId, uploadFile);
        if (!uploadResult?.ok) throw new Error(uploadResult?.message || "Failed to upload category image.");
      }
      setUploadFile(null);
      setUploadPreviewUrl("");
      setCategoryDrafts((prev) => {
        const next = { ...prev };
        delete next[selectedCategoryId];
        return next;
      });
      await reload();
    } catch (e) {
      setActionError(e.message || "Failed to save category.");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCategory = async () => {
    if (!selectedCategoryId) return;
    const confirmDelete = window.confirm("Delete this category and all its subcategories?");
    if (!confirmDelete) return;
    setBusy(true);
    setActionError("");
    try {
      const result = await api.deleteCategory(selectedCategoryId);
      if (!result?.ok) throw new Error(result?.message || "Failed to delete category.");
      await reload();
      setSelectedCategoryId(null);
      if (isMobileLayout) setMobileView("list");
    } catch (e) {
      setActionError(e.message || "Failed to delete category.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveImage = async () => {
    if (!selectedCategoryId) return;
    setBusy(true);
    setActionError("");
    try {
      const result = await api.removeCategoryImage(selectedCategoryId);
      if (!result?.ok) throw new Error(result?.message || "Failed to remove image.");
      setUploadFile(null);
      setUploadPreviewUrl("");
      toast.success("Category image removed successfully.", { autoClose: 3000, toastId: "category-image-remove-success" });
      setCategoryDrafts((prev) => {
        const next = { ...prev };
        if (next[selectedCategoryId]) {
          next[selectedCategoryId] = {
            ...next[selectedCategoryId],
            uploadFile: null,
            uploadPreviewUrl: "",
          };
        }
        return next;
      });
      await reload();
    } catch (e) {
      setActionError(e.message || "Failed to remove image.");
    } finally {
      setBusy(false);
      setShowRemoveImageConfirm(false);
    }
  };

  const uploadCategoryImageFile = async (file) => {
    if (!selectedCategoryId || !file) return;
    if (file.size > MAX_CATEGORY_IMAGE_UPLOAD_BYTES) {
      const message = "Image is too large. Maximum allowed size is 5 MB.";
      setActionError(message);
      toast.error(message, { autoClose: 3000, toastId: "category-image-too-large" });
      return;
    }
    setUploadFile(file);
    setUploadPreviewUrl(URL.createObjectURL(file));
    setBusy(true);
    setActionError("");
    try {
      const hadExistingImage = Boolean(selectedCategory?.image_url);
      const uploadResult = await api.updateCategoryImage(selectedCategoryId, file);
      if (!uploadResult?.ok) throw new Error(uploadResult?.message || "Failed to upload category image.");
      await reload();
      toast.success(
        hadExistingImage ? "Category image replaced successfully." : "Category image uploaded successfully.",
        { autoClose: 3000, toastId: "category-image-upload-success" },
      );
      setUploadFile(null);
      setUploadPreviewUrl("");
      setCategoryDrafts((prev) => {
        const next = { ...prev };
        delete next[selectedCategoryId];
        return next;
      });
    } catch (e) {
      const message = e.message || "Failed to upload category image.";
      setUploadFile(null);
      setUploadPreviewUrl("");
      setActionError(message);
      toast.error(message, { autoClose: 3000, toastId: "category-image-upload-error" });
    } finally {
      setBusy(false);
    }
  };

  const handleSelectCategoryImage = async (file) => {
    if (!selectedCategoryId || !file) return;
    if (!file.type.startsWith("image/")) {
      const message = "Only image files are allowed.";
      setActionError(message);
      toast.error(message, { autoClose: 3000, toastId: "category-image-invalid-type" });
      return;
    }
    if (file.size > MAX_CATEGORY_IMAGE_UPLOAD_BYTES) {
      const message = "Image is too large. Maximum allowed size is 5 MB.";
      setActionError(message);
      toast.error(message, { autoClose: 3000, toastId: "category-image-too-large" });
      return;
    }
    setActionError("");
    setCropFile(file);
  };

  const confirmCategoryCrop = async (croppedFile) => {
    setCropFile(null);
    await uploadCategoryImageFile(croppedFile);
  };

  useEffect(() => {
    if (selectedCategory) {
      setEditName(selectedDraft?.editName ?? (selectedCategory.name || ""));
      setEditParentId(selectedDraft?.editParentId ?? selectedCategory.parent_id ?? "");
      setEditStatus(selectedDraft?.editStatus ?? String(selectedCategory.status || "active").toLowerCase());
      setNewAttributeName("");
      setUploadFile(selectedDraft?.uploadFile ?? null);
      setUploadPreviewUrl(selectedDraft?.uploadPreviewUrl ?? "");
      setActionError("");
      setShowEditModal(false);
      setExpandedProductGroups(new Set());
      setDisplayType("");
    }
  }, [selectedCategory, selectedDraft]);

  useEffect(() => {
    setDisplayName(currentDisplayEntry?.display_name || "");
    setDisplayOrderValue(currentDisplayEntry ? String(currentDisplayEntry.order ?? "") : "");
  }, [currentDisplayEntry]);

  useEffect(() => {
    if (!selectedCategoryId || typeof window === "undefined") return undefined;
    const isMobile = window.matchMedia("(max-width: 720px)").matches;
    if (!isMobile) return undefined;
    const timer = window.setTimeout(() => {
      detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [selectedCategoryId]);

  return (
    <PageShell showAppSwitcher
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back to app display"
            onClick={() => goBack(navigate, "/products/app-display")}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>Manage Categories</h2>
            <p>Explore the full parent-child category structure</p>
          </div>
          <button type="button" className="products-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell">
        <ToastContainer position="top-center" />
        {quickCategory
          ? (() => {
              const quickActive = String(quickCategory.status || "active").toLowerCase() === "active";
              const pathParts = [];
              const seen = new Set();
              let cursor = quickCategory;
              while (cursor && !seen.has(String(cursor.id))) {
                seen.add(String(cursor.id));
                pathParts.unshift(cursor.name);
                const parentId = cursor.parent_id;
                cursor = parentId ? (snapshot.categories || []).find((cat) => String(cat.id) === String(parentId)) : null;
              }
              const quickThemeColor = getLoaderColor();
              const quickThemeStyle = quickThemeColor ? { "--ta": quickThemeColor, "--ta-text": readableTextOn(quickThemeColor) } : undefined;
              return (
                <div className="products-modal-overlay" onClick={() => setQuickCategoryId(null)}>
                  <div className="products-modal sd3-modal" style={quickThemeStyle} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                    <div className="sd3-head">
                      <span className="sd3-head-icon" aria-hidden="true">
                        <LayoutGrid size={22} />
                      </span>
                      <div className="sd3-head-copy">
                        <div className="sd3-title-row">
                          <h3>{quickCategory.name}</h3>
                        </div>
                        <p className="sd3-path">
                          {quickShowPath ? <strong>{pathParts.join(" › ")}</strong> : null}
                          {quickShowPath ? " " : null}
                          <button type="button" className="sd3-path-link" onClick={() => setQuickShowPath((prev) => !prev)}>
                            {quickShowPath ? "Hide path" : "View path"}
                          </button>
                        </p>
                      </div>
                      <button type="button" className="sd3-close" onClick={() => setQuickCategoryId(null)} aria-label="Close">
                        <X size={18} />
                      </button>
                    </div>

                    <div className={quickActive ? "sd3-status on" : "sd3-status"}>
                      <div>
                        <strong>{quickActive ? "Active" : "Hidden"}</strong>
                        <span>{quickActive ? "Members can see this category in the shop" : "Hidden from members in the shop"}</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={quickActive}
                        aria-label="Category status"
                        className={quickActive ? "sd3-switch on" : "sd3-switch"}
                        disabled={busy || !permissions.can_edit}
                        title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                        onClick={handleQuickStatus}
                      >
                        <span />
                      </button>
                    </div>

                    <div className="sd3-actions">
                      <button
                        type="button"
                        className="sd3-action"
                        disabled={!permissions.can_add}
                        onClick={() =>
                          navigate("/products/category-create", {
                            state: { parentId: quickCategory.id, returnTo: "/products/category-hierarchy" },
                          })
                        }
                      >
                        <span className="sd3-action-icon amber">
                          <CornerDownRight size={18} />
                        </span>
                        Add sub-category
                      </button>
                      <button
                        type="button"
                        className="sd3-action"
                        disabled={!permissions.can_add}
                        onClick={() =>
                          navigate("/products/create", {
                            state: { initialCategoryId: quickCategory.id, returnTo: "/products/category-hierarchy", productMode: "product" },
                          })
                        }
                      >
                        <span className="sd3-action-icon teal">
                          <Package size={18} />
                        </span>
                        Add product
                      </button>
                      <button
                        type="button"
                        className="sd3-action"
                        disabled={!permissions.can_edit}
                        onClick={() => {
                          setMoveSearch("");
                          setMoveCategoryId(quickCategory.id);
                          setQuickCategoryId(null);
                        }}
                      >
                        <span className="sd3-action-icon amber">
                          <FolderTree size={18} />
                        </span>
                        Move to…
                      </button>
                    </div>

                    <button
                      type="button"
                      className="sd3-remove"
                      onClick={handleQuickRemove}
                      disabled={busy || !permissions.can_delete}
                      title={!permissions.can_delete ? "You do not have delete access for products" : ""}
                    >
                      <Trash2 size={16} />
                      Remove category
                    </button>
                  </div>
                </div>
              );
            })()
          : null}
        {moveCategoryId != null
          ? (() => {
              const moving = categoryById.get(String(moveCategoryId));
              if (!moving) return null;
              const blocked = new Set([String(moving.id), ...getDescendantIds(tree, moving.id)]);
              const currentParent = moving.parent_id == null ? null : String(moving.parent_id);
              const q = moveSearch.trim().toLowerCase();
              const options = (snapshot.categories || [])
                .filter((c) => !blocked.has(String(c.id)) && String(c.id) !== currentParent)
                .map((c) => ({ id: String(c.id), label: categoryPathLabel(c.id) }))
                .filter((o) => !q || o.label.toLowerCase().includes(q))
                .sort((a, b) => a.label.localeCompare(b.label));
              const closeMove = () => {
                setMoveCategoryId(null);
                setMoveSearch("");
              };
              const pick = (target) => {
                closeMove();
                moveCategory(moving.id, target);
              };
              return (
                <div className="products-modal-overlay" onClick={closeMove}>
                  <div className="products-modal phv2-move" role="dialog" aria-modal="true" aria-label="Move category" onClick={(e) => e.stopPropagation()}>
                    <div className="phv2-move-head">
                      <div>
                        <h3>Move “{moving.name}”</h3>
                        <p>Choose where it should go.</p>
                      </div>
                      <button type="button" className="sd3-close" onClick={closeMove} aria-label="Close">
                        <X size={18} />
                      </button>
                    </div>
                    <label className="phv2-search">
                      <Search size={16} aria-hidden="true" />
                      <input placeholder="Search categories" value={moveSearch} onChange={(e) => setMoveSearch(e.target.value)} autoFocus />
                    </label>
                    <div className="phv2-move-list">
                      {currentParent != null && !q ? (
                        <button type="button" className="phv2-move-opt" onClick={() => pick(null)}>
                          <FolderTree size={16} aria-hidden="true" />
                          <span>Main category</span>
                        </button>
                      ) : null}
                      {options.map((o) => (
                        <button type="button" key={o.id} className="phv2-move-opt" onClick={() => pick(o.id)}>
                          <CornerDownRight size={16} aria-hidden="true" />
                          <span>{o.label}</span>
                        </button>
                      ))}
                      {options.length === 0 && (q || currentParent == null) ? <p className="phv2-empty">No category found.</p> : null}
                    </div>
                  </div>
                </div>
              );
            })()
          : null}
        {moveConfirm ? (
          <div className="products-modal-overlay" onClick={() => !busy && setMoveConfirm(null)}>
            <div className="products-modal phv2-confirm" role="alertdialog" aria-modal="true" aria-labelledby="phv2-confirm-title" onClick={(e) => e.stopPropagation()}>
              <span className="phv2-confirm-icon" aria-hidden="true">
                <FolderTree size={22} />
              </span>
              <h3 id="phv2-confirm-title">Move category?</h3>
              <p className="phv2-confirm-text">
                Move <strong>{moveConfirm.name}</strong>{" "}
                {moveConfirm.targetId ? (
                  <>
                    inside <strong>{moveConfirm.targetName}</strong>
                  </>
                ) : (
                  <>
                    to <strong>Main category</strong>
                  </>
                )}
                ?
              </p>
              {moveConfirm.treeChanges ? (
                <div className="phv2-confirm-note">
                  <AlertCircle size={16} aria-hidden="true" />
                  <span>Specifications are shared across a whole category tree, so this category's specifications may change.</span>
                </div>
              ) : null}
              <div className="phv2-confirm-actions">
                <button type="button" className="phv2-confirm-btn" onClick={() => setMoveConfirm(null)} disabled={busy}>
                  Cancel
                </button>
                <button type="button" className="phv2-confirm-btn primary" onClick={confirmMove} disabled={busy} autoFocus>
                  {busy ? "Moving…" : "Move"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {drag ? (
          <div className="phv2-drag-ghost" style={{ left: drag.x + 14, top: drag.y + 14 }}>
            <GripVertical size={14} aria-hidden="true" /> {drag.name}
          </div>
        ) : null}
        <div className="phv2-header">
          <span className="phv2-header-icon" aria-hidden="true">
            <LayoutGrid size={22} />
          </span>
          <div className="phv2-header-copy">
            <strong>
              {snapshot.categories?.length || 0} {(snapshot.categories?.length || 0) === 1 ? "category" : "categories"}
            </strong>
            <span>
              {roots.length} main · {Math.max((snapshot.categories?.length || 0) - roots.length, 0)} sub-categories · {formatSizeKb(totalImageSizeKb)} images
            </span>
          </div>
          <button
            type="button"
            className="phv2-add"
            onClick={() => navigate("/products/category-create", { state: { parentId: selectedCategoryId } })}
            disabled={!permissions.can_add}
            title={!permissions.can_add ? "You do not have add access for products" : ""}
          >
            <Plus size={16} />
            Add
          </button>
        </div>

        {loading ? (
          <BoxLoader title="Loading categories" steps={["Fetching categories…", "Building hierarchy…", "Arranging categories…"]} style={getLoaderColor() ? { "--ta": getLoaderColor() } : undefined} />
        ) : null}
        {!loading && error ? <div className="products-error">{error}</div> : null}
        {!loading && !error && roots.length === 0 ? <div className="products-empty">No categories yet.</div> : null}

        {!loading && !error && roots.length > 0 ? (
          <div className={`product-hierarchy-split ${isMobileLayout ? `mobile-view-${mobileView}` : ""}`}>
            {(!isMobileLayout || mobileView === "list") ? (
              <div className="phv2-panel">
                <label className="phv2-search">
                  <Search size={16} aria-hidden="true" />
                  <input
                    placeholder="Search categories"
                    value={categorySearch}
                    onChange={(e) => setCategorySearch(e.target.value)}
                  />
                </label>
                {drag?.hasParent ? (
                  <div className={`phv2-root-drop${dropTarget === "root" ? " active" : ""}`} data-drop-root>
                    Drop here to make it a Main category
                  </div>
                ) : null}
                <div className="phv2-list">
                  {roots.map((node) => renderNode(node))}
                  {visibleIds && visibleIds.size === 0 ? <p className="phv2-empty">No categories match.</p> : null}
                </div>
                <p className="phv2-hint">Tap a category to rename, hide, add products or remove it. Drag the ⋮⋮ handle to move it inside another category.</p>
              </div>
            ) : null}

            {SHOW_INLINE_DETAIL && (!isMobileLayout || mobileView === "detail") ? (
            <div className="product-category-detail" ref={detailRef}>
              {isMobileLayout ? (
                <button
                  type="button"
                  className="product-mobile-back-btn"
                  onClick={() => setMobileView("list")}
                >
                  <ArrowLeft size={16} />
                  Back to hierarchy
                </button>
              ) : null}
              {!selectedCategory ? (
                <div className="product-category-empty">
                  Select a category from the left to manage its attributes and image.
                </div>
              ) : (
                <>
                  <div className="product-category-detail-head">
                    <div>
                      <h2>{selectedCategory.name}</h2>
                      <p>{selectedCategory.parent_id ? "Sub-category" : "Root category"}</p>
                    </div>
                    <div className="product-category-actions">
                      <button
                        type="button"
                        className="products-mini-btn"
                        onClick={() => setShowEditModal(true)}
                        disabled={!permissions.can_edit}
                        title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                      <div className={`products-mini-btn status-chip ${isSelectedCategoryActive ? "success" : "danger"}`}>
                        <FolderTree size={14} />
                        <select
                          value={selectedCategoryStatus}
                          disabled={!permissions.can_edit}
                          onChange={async (e) => {
                            const nextStatus = e.target.value;
                            setBusy(true);
                            setActionError("");
                            try {
                              const result = await api.updateCategoryStatus(selectedCategory.id, nextStatus);
                              if (!result?.ok) throw new Error(result?.message || "Failed to update category status.");
                              await reload();
                            } catch (err) {
                              setActionError(err.message || "Failed to update category status.");
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="product-detail-block">
                    <h3>IMAGE</h3>
                    <div className="product-image-row">
                      <div className="product-image-preview">
                        {uploadPreviewUrl ? (
                          <img src={uploadPreviewUrl} alt={selectedCategory.name} />
                        ) : selectedCategory.image_url ? (
                          <img src={selectedCategory.image_url} alt={selectedCategory.name} />
                        ) : (
                          <span><ImageIcon size={20} /></span>
                        )}
                      </div>
                      <div className="product-image-actions">
                        <button
                          type="button"
                          className="products-mini-btn"
                          onClick={() => setShowRemoveImageConfirm(true)}
                          disabled={!permissions.can_edit}
                          title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                        >
                          Remove Image
                        </button>
                        <label className="products-file-btn">
                          {selectedCategory.image_url ? "Replace Image" : "Choose Image"}
                          <input
                            type="file"
                            accept="image/*"
                            disabled={!permissions.can_edit}
                            onChange={(e) => {
                              handleSelectCategoryImage(e.target.files?.[0] || null);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        <span className="product-file-name">
                          {uploadFile?.name
                            ? `${uploadFile.name}${uploadFile.size ? ` — ${formatSizeKb(uploadFile.size / 1024)}` : ""}`
                            : selectedCategory.image_url
                              ? `Choose a new file to replace${selectedCategory.imageSizeKb ? ` (current: ${formatSizeKb(selectedCategory.imageSizeKb)})` : ""}`
                              : "No file chosen"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="product-detail-block">
                    <h3>APP DISPLAY</h3>
                    <div className="product-add-row">
                      <select className="setu-input" value={displayType} onChange={(e) => setDisplayType(e.target.value)}>
                        <option value="">-- Select display type --</option>
                        <option value="slider">Slider</option>
                        <option value="cards">Cards</option>
                      </select>
                      <input
                        className="setu-input products-display-name-input"
                        type="text"
                        placeholder="Display name (optional)"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                      />
                      <input
                        className="setu-input products-display-order-input"
                        type="number"
                        min="0"
                        placeholder="Display order"
                        value={displayOrderValue}
                        onChange={(e) => setDisplayOrderValue(e.target.value)}
                      />
                      <button
                        type="button"
                        className="products-action-btn small"
                        disabled={busy || (currentDisplayEntry ? !permissions.can_edit : !permissions.can_add)}
                        onClick={handleSaveDisplay}
                      >
                        {currentDisplayEntry ? "Update" : "Save"}
                      </button>
                      {currentDisplayEntry ? (
                        <button
                          type="button"
                          className="products-mini-btn danger"
                          disabled={busy || !permissions.can_delete}
                          onClick={handleRemoveDisplay}
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                    <p className="product-empty-line">
                      {!displayType
                        ? "Select a display type to see its current status."
                        : currentDisplayEntry
                          ? `Currently shown in ${displayType === "slider" ? "Slider" : "Cards"} at position ${currentDisplayEntry.order}.`
                          : `Not currently shown in ${displayType === "slider" ? "Slider" : "Cards"}.`}
                    </p>
                  </div>

                  <div className="product-detail-block">
                    <h3>ATTRIBUTES</h3>
                    <div className="product-attributes-list">
                      {selectedAttributes.length === 0 ? (
                        <div className="product-empty-line">No attributes yet.</div>
                      ) : (
                        selectedAttributes.map((attr) => (
                          <div key={attr.id} className="product-attribute-row">
                            <span>
                              {attr.attribute_name}
                              <small className="product-attribute-type-tag">{attr.attribute_type || "display"}</small>
                            </span>
                            <div className="product-attribute-actions">
                              <button
                                type="button"
                                className="products-mini-btn"
                                onClick={() => openAttributeModal(attr)}
                                disabled={!permissions.can_edit}
                                title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                              >
                                <SquarePen size={14} />
                                Edit
                              </button>
                              <button
                                type="button"
                                className="products-mini-btn danger"
                                onClick={() => handleDeleteAttribute(attr.id)}
                                disabled={!permissions.can_delete}
                                title={!permissions.can_delete ? "You do not have delete access for products" : ""}
                              >
                                <Trash2 size={14} />
                                Remove
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="product-add-row">
                      <input
                        className="setu-input"
                        placeholder="New attribute name"
                        value={newAttributeName}
                        onChange={(e) => setNewAttributeName(e.target.value)}
                      />
                      <select
                        className="setu-input"
                        value={newAttributeType}
                        onChange={(e) => setNewAttributeType(e.target.value)}
                      >
                        {ATTRIBUTE_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="products-action-btn small"
                        disabled={busy || !permissions.can_add}
                        onClick={handleAddAttribute}
                      >
                        + Add
                      </button>
                    </div>
                  </div>

                  <div className="product-detail-block footer-actions centered">
                    <button
                      type="button"
                      className="products-action-btn center"
                      onClick={() =>
                        navigate("/products/create", {
                          state: {
                            initialCategoryId: selectedCategoryId,
                            returnTo: "/products/category-hierarchy",
                            productMode: "product",
                          },
                        })
                      }
                      disabled={!permissions.can_add}
                      title={!permissions.can_add ? "You do not have add access for products" : ""}
                    >
                      + Create Product
                    </button>
                    <button
                      type="button"
                      className="products-action-btn center secondary"
                      onClick={() =>
                        navigate("/products/create", {
                          state: {
                            initialCategoryId: selectedCategoryId,
                            returnTo: "/products/category-hierarchy",
                            productMode: "subscription",
                          },
                        })
                      }
                      disabled={!permissions.can_add}
                      title={!permissions.can_add ? "You do not have add access for products" : ""}
                    >
                      + Add Subscription
                    </button>
                  </div>
                </>
              )}

              {selectedCategory ? (
                <div className="product-linked-products">
                  <h3>PRODUCTS IN THIS CATEGORY</h3>
                  {selectedProducts.length === 0 ? (
                    <div className="product-empty-line">No products found for this category.</div>
                  ) : productGroups.length > 1 ? (
                    productGroups.map((group) => {
                      const isOpen = expandedProductGroups.has(group.categoryId);
                      return (
                        <div key={group.categoryId} className="product-group">
                          <button
                            type="button"
                            className="product-group-toggle"
                            onClick={() => toggleProductGroup(group.categoryId)}
                          >
                            {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            <span>{group.categoryName}</span>
                            <span className="product-group-count">{group.products.length}</span>
                          </button>
                          {isOpen ? (
                            <div className="product-group-list">
                              {group.products.map((product) => (
                                <div key={product.id} className="product-linked-row">
                                  <div>
                                    <strong>{product.name}</strong>
                                    <p>{product.aliasName || product.productCode || "No code"}</p>
                                  </div>
                                  <span className="product-linked-row-status">{product.status || "draft"}</span>
                                  <button
                                    type="button"
                                    className="products-mini-btn"
                                    onClick={() => openEditProduct(product)}
                                    disabled={!permissions.can_edit}
                                    title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                                  >
                                    <Pencil size={14} />
                                    Edit
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      );
                    })
                  ) : (
                    selectedProducts.map((product) => (
                      <div key={product.id} className="product-linked-row">
                        <div>
                          <strong>{product.name}</strong>
                          <p>{product.aliasName || product.productCode || "No code"}</p>
                        </div>
                        <span className="product-linked-row-status">{product.status || "draft"}</span>
                        <button
                          type="button"
                          className="products-mini-btn"
                          onClick={() => openEditProduct(product)}
                        >
                          <Pencil size={14} />
                          Edit
                        </button>
                      </div>
                    ))
                  )}
                </div>
              ) : null}

              {actionError ? <div className="products-error">{actionError}</div> : null}
              {busy ? <div className="products-empty">Saving...</div> : null}
            </div>
            ) : null}
          </div>
        ) : null}
      </section>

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
            </div>
          </div>
        </div>
      ) : null}

      {showEditModal && selectedCategory ? (
        <div className="products-modal-overlay" onClick={() => setShowEditModal(false)}>
          <div className="products-modal" onClick={(e) => e.stopPropagation()}>
            <div className="products-modal-head">
              <h3>Edit Category</h3>
              <button type="button" className="products-modal-close" onClick={() => setShowEditModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="products-modal-body">
              <label className="products-field">
                <span>Category Name</span>
                <input className="setu-input" value={editName} onChange={(e) => setEditName(e.target.value)} />
              </label>

              <label className="products-field">
                <span>Parent Category</span>
                <select
                  className="setu-input"
                  value={editParentId}
                  onChange={(e) => setEditParentId(e.target.value)}
                >
                  <option value="">No parent</option>
                  {categoryOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="products-field">
                <span>Status</span>
                <select className="setu-input" value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </label>
            </div>

            <div className="products-modal-actions">
              <button type="button" className="products-mini-btn" onClick={() => setShowEditModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="products-action-btn small"
                onClick={handleSaveCategory}
                disabled={busy || !permissions.can_edit}
                title={!permissions.can_edit ? "You do not have edit access for products" : ""}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showAttributeModal && attributeModal ? (
        <div className="products-modal-overlay" onClick={() => setShowAttributeModal(false)}>
          <div className="products-modal" onClick={(e) => e.stopPropagation()}>
            <div className="products-modal-head">
              <h3>Edit Attribute</h3>
              <button type="button" className="products-modal-close" onClick={() => setShowAttributeModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="products-modal-body">
              <label className="products-field">
                <span>Attribute Name</span>
                <input
                  className="setu-input"
                  value={attributeModal.attribute_name}
                  onChange={(e) => setAttributeModal((prev) => ({ ...prev, attribute_name: e.target.value }))}
                />
              </label>
              <label className="products-field">
                <span>Attribute Type</span>
                <select
                  className="setu-input"
                  value={attributeModal.attribute_type || "display"}
                  onChange={(e) => setAttributeModal((prev) => ({ ...prev, attribute_type: e.target.value }))}
                >
                  {ATTRIBUTE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="products-modal-actions">
              <button type="button" className="products-mini-btn" onClick={() => setShowAttributeModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="products-action-btn small"
                onClick={handleSaveAttribute}
                disabled={busy || !permissions.can_edit}
                title={!permissions.can_edit ? "You do not have edit access for products" : ""}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {cropFile ? (
        <CategoryPhotoCropModal
          file={cropFile}
          onConfirm={confirmCategoryCrop}
          onCancel={() => setCropFile(null)}
          onError={(message) => {
            setActionError(message);
            toast.error(message, { autoClose: 3000, toastId: "category-image-crop-error" });
          }}
        />
      ) : null}

      {showRemoveImageConfirm ? (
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
              <p style={{ fontSize: "17px", fontWeight: 700, color: "#2a1a12", margin: "0 0 8px" }}>
                Remove category image?
              </p>
              <p style={{ fontSize: "14px", color: "#6b5744", lineHeight: 1.5, margin: 0 }}>
                This will remove the current image for "{selectedCategory?.name}".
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
                onClick={handleRemoveImage}
                disabled={busy}
              >
                {busy ? "Removing..." : "Yes"}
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
                onClick={() => setShowRemoveImageConfirm(false)}
                disabled={busy}
              >
                No
              </button>
            </div>
          </div>
        </div>
      ) : null}

    </PageShell>
  );
}

export default ProductCategoryHierarchyPage;
