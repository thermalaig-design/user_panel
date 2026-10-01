import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Boxes, ChevronDown, ChevronRight, FolderTree, Menu, Package, Plus, Pencil, ShoppingBag, Tag, Trash2, Image as ImageIcon, SquarePen, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot } from "../../lib/catalogSnapshotCache";
import { usePermissions } from "../../context/PermissionsContext";
import "./ProductsPage.css";

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const MAX_CATEGORY_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024;
const CATEGORY_IMAGE_WIDTH = 900;
const CATEGORY_IMAGE_HEIGHT = 1200;
const CATEGORY_IMAGE_MAX_OUTPUT_BYTES = 500 * 1024;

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

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image could not be loaded."));
    img.src = src;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function createCroppedCategoryImage({ file, previewUrl, focusX, focusY, zoom }) {
  const sourceImage = await loadImageElement(previewUrl);
  const sourceWidth = sourceImage.naturalWidth || sourceImage.width;
  const sourceHeight = sourceImage.naturalHeight || sourceImage.height;
  const coverScale = Math.max(CATEGORY_IMAGE_WIDTH / sourceWidth, CATEGORY_IMAGE_HEIGHT / sourceHeight) * zoom;
  const cropWidth = CATEGORY_IMAGE_WIDTH / coverScale;
  const cropHeight = CATEGORY_IMAGE_HEIGHT / coverScale;
  const centerX = (focusX / 100) * sourceWidth;
  const centerY = (focusY / 100) * sourceHeight;
  const sourceX = clamp(centerX - cropWidth / 2, 0, Math.max(0, sourceWidth - cropWidth));
  const sourceY = clamp(centerY - cropHeight / 2, 0, Math.max(0, sourceHeight - cropHeight));

  const canvas = document.createElement("canvas");
  canvas.width = CATEGORY_IMAGE_WIDTH;
  canvas.height = CATEGORY_IMAGE_HEIGHT;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(sourceImage, sourceX, sourceY, cropWidth, cropHeight, 0, 0, CATEGORY_IMAGE_WIDTH, CATEGORY_IMAGE_HEIGHT);

  let blob = null;
  for (const quality of [0.9, 0.82, 0.74, 0.66]) {
    blob = await canvasToBlob(canvas, "image/jpeg", quality);
    if (blob && blob.size <= CATEGORY_IMAGE_MAX_OUTPUT_BYTES) break;
  }
  if (!blob) throw new Error("Cropped image could not be created.");

  const baseName = file.name.replace(/\.[^.]+$/, "") || "category-image";
  return new File([blob], `${baseName}-900x1200.jpg`, { type: "image/jpeg" });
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
  const [cropDraft, setCropDraft] = useState(null);
  const [cropSaving, setCropSaving] = useState(false);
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

  const renderNode = (node, depth = 0) => {
    const children = tree.get(String(node.id)) || [];
    const hasChildren = children.length > 0;
    const isOpen = expanded.has(node.id);
    const isSelected = String(selectedCategoryId) === String(node.id);
    const descendantCount = countDescendants(node.id);
    const directProductCount = productCountByCategoryId.get(String(node.id)) || 0;
    const tierClass = depth === 0 ? "root" : hasChildren ? "branch" : "leaf";

    return (
      <div key={node.id} className="product-hierarchy-node">
        <div
          className={`product-hierarchy-row ${tierClass} ${isSelected ? "selected" : ""}`}
          style={{ marginLeft: `${depth * 22}px` }}
          onClick={() => {
            setSelectedCategoryId(node.id);
            if (isMobileLayout) setMobileView("detail");
            if (hasChildren) toggle(node.id);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              setSelectedCategoryId(node.id);
              if (isMobileLayout) setMobileView("detail");
              if (hasChildren) toggle(node.id);
            }
          }}
        >
          <span className="product-hierarchy-dot" />
          <button
            type="button"
            className="product-hierarchy-toggle"
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggle(node.id);
            }}
            disabled={!hasChildren}
          >
            {hasChildren ? (isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />) : <span />}
          </button>
          <div className="product-hierarchy-copy">
            <strong>{node.name}</strong>
            <span>
              {hasChildren ? `${children.length} child${children.length === 1 ? "" : "s"}` : "leaf category"}
              {descendantCount > children.length ? ` • ${descendantCount} nested` : ""}
            </span>
          </div>
          <span className="product-hierarchy-count">
            {directProductCount} product{directProductCount === 1 ? "" : "s"}
          </span>
        </div>
        {hasChildren && isOpen ? children.map((child) => renderNode(child, depth + 1)) : null}
      </div>
    );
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
    setCropDraft({
      file,
      previewUrl: URL.createObjectURL(file),
      focusX: 50,
      focusY: 50,
      zoom: 1,
    });
  };

  const cancelCategoryCrop = () => {
    if (cropDraft?.previewUrl) URL.revokeObjectURL(cropDraft.previewUrl);
    setCropDraft(null);
    setCropSaving(false);
  };

  const confirmCategoryCrop = async () => {
    if (!cropDraft || cropSaving) return;
    setCropSaving(true);
    try {
      const croppedFile = await createCroppedCategoryImage(cropDraft);
      URL.revokeObjectURL(cropDraft.previewUrl);
      setCropDraft(null);
      setCropSaving(false);
      await uploadCategoryImageFile(croppedFile);
    } catch (error) {
      const message = error.message || "Could not crop image. Please try another photo.";
      setActionError(message);
      toast.error(message, { autoClose: 3000, toastId: "category-image-crop-error" });
      setCropSaving(false);
    }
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
        <div className="products-view-toolbar">
          <div className="products-stat">
            <strong>{snapshot.categories?.length || 0}</strong>
            <span>Total Categories</span>
          </div>
          <div className="products-stat">
            <strong>{roots.length}</strong>
            <span>Root Categories</span>
          </div>
          <div className="products-stat">
            <strong>{Math.max((snapshot.categories?.length || 0) - roots.length, 0)}</strong>
            <span>Sub-categories</span>
          </div>
          <div className="products-stat">
            <strong>{formatSizeKb(totalImageSizeKb)}</strong>
            <span>Total Image Size</span>
          </div>
          <button
            type="button"
            className="products-action-btn"
            onClick={() => navigate("/products/category-create", { state: { parentId: selectedCategoryId } })}
            disabled={!permissions.can_add}
            title={!permissions.can_add ? "You do not have add access for products" : ""}
          >
            <Plus size={16} />
            Add Category
          </button>
        </div>

        {loading ? (
          <div className="products-loading-card">
            <div className="products-icon-loader">
              <Package className="products-icon-loader-item" style={{ animationDelay: "0s" }} />
              <ShoppingBag className="products-icon-loader-item" style={{ animationDelay: "1s" }} />
              <Tag className="products-icon-loader-item" style={{ animationDelay: "2s" }} />
              <Boxes className="products-icon-loader-item" style={{ animationDelay: "3s" }} />
            </div>
            <span>Loading hierarchy...</span>
          </div>
        ) : null}
        {!loading && error ? <div className="products-error">{error}</div> : null}
        {!loading && !error && roots.length === 0 ? <div className="products-empty">No categories yet.</div> : null}

        {!loading && !error && roots.length > 0 ? (
          <div className={`product-hierarchy-split ${isMobileLayout ? `mobile-view-${mobileView}` : ""}`}>
            {(!isMobileLayout || mobileView === "list") ? (
              <div className="product-hierarchy-panel">
                {roots.map((node) => renderNode(node))}
              </div>
            ) : null}

            {(!isMobileLayout || mobileView === "detail") ? (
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

      {cropDraft ? (
        <div className="products-modal-overlay">
          <div className="products-modal category-crop-modal">
            <div className="products-modal-head">
              <div>
                <h3>Crop Category Image</h3>
                <p className="category-crop-subtitle">Set the 3:4 category image before upload.</p>
              </div>
              <button className="products-modal-close" type="button" onClick={cancelCategoryCrop} disabled={cropSaving}>
                <X size={18} />
              </button>
            </div>
            <div className="category-crop-modal-body">
              <div className="category-crop-editor">
                <div className="category-crop-frame">
                  <img
                    src={cropDraft.previewUrl}
                    alt="Selected category crop"
                    style={{
                      objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transform: `scale(${cropDraft.zoom})`,
                    }}
                  />
                  <div className="category-crop-shade" />
                  <span className="category-crop-ratio-label">3:4 category</span>
                </div>
                <div className="category-crop-controls">
                  <label>
                    Horizontal focus
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={cropDraft.focusX}
                      onChange={(e) => setCropDraft((prev) => ({ ...prev, focusX: Number(e.target.value) }))}
                    />
                  </label>
                  <label>
                    Vertical focus
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={cropDraft.focusY}
                      onChange={(e) => setCropDraft((prev) => ({ ...prev, focusY: Number(e.target.value) }))}
                    />
                  </label>
                  <label>
                    Zoom
                    <input
                      type="range"
                      min="1"
                      max="2.2"
                      step="0.05"
                      value={cropDraft.zoom}
                      onChange={(e) => setCropDraft((prev) => ({ ...prev, zoom: Number(e.target.value) }))}
                    />
                  </label>
                </div>
              </div>
              <div className="category-crop-guidance">
                <strong>Category image standard</strong>
                <span>Aspect ratio: 3:4</span>
                <span>Recommended: 900 x 1200 px</span>
                <span>Minimum safe size: 600 x 800 px</span>
                <span>File type: WebP/JPG</span>
                <span>Target size: under 300-500 KB</span>
              </div>
            </div>
            <div className="products-modal-actions">
              <button type="button" className="products-mini-btn" onClick={cancelCategoryCrop} disabled={cropSaving}>
                Cancel
              </button>
              <button type="button" className="products-action-btn small" onClick={confirmCategoryCrop} disabled={cropSaving}>
                {cropSaving ? "Preparing..." : "Use This Crop"}
              </button>
            </div>
          </div>
        </div>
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
