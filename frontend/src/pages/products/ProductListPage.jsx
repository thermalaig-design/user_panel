import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Boxes, ChevronLeft, ChevronRight, Edit2, Menu, Info, List, Package, Plus, Power, RotateCcw, Ruler, Receipt, RefreshCw, ShoppingBag, SlidersHorizontal, Tag, Upload, X, ArrowUpDown, Search, Image as ImageIcon } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import FilterSelect from "../../components/common/FilterSelect";
import BoxLoader from "../../components/common/BoxLoader";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot, invalidateSnapshotCache } from "../../lib/catalogSnapshotCache";
import { usePermissions } from "../../context/PermissionsContext";
import "react-toastify/dist/ReactToastify.css";
import "./ProductsPage.css";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";

// Warm the edit page's chunk so Edit opens without the route loader.
const preloadCreatePage = () => import("./ProductCreatePage");

// One entry per attribute, with all of its values (size: M, L, XL), in first-seen order.
function groupSpecsByAttribute(specs) {
  const groups = new Map();
  for (const spec of specs || []) {
    const value = String(spec.value ?? "").trim();
    if (!value) continue;
    const key = String(spec.attribute_id);
    if (!groups.has(key)) groups.set(key, { attributeId: spec.attribute_id, values: [] });
    const { values } = groups.get(key);
    if (!values.some((existing) => existing.toLowerCase() === value.toLowerCase())) values.push(value);
  }
  return [...groups.values()];
}

const DEFAULT_PERMISSIONS ={ can_view: true, can_add: true, can_edit: true, can_delete: true };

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

const STATUS_TOAST_OPTIONS = {
  position: "top-center",
  autoClose: 3000,
  hideProgressBar: false,
  closeOnClick: true,
  pauseOnHover: true,
  draggable: true,
  theme: "light",
};

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All Status" },
  { value: "active", label: "Active" },
  { value: "draft", label: "Draft" },
  { value: "inactive", label: "Inactive" },
];

const TYPE_FILTER_OPTIONS = [
  { value: "all", label: "All Types" },
  { value: "product", label: "Products" },
  { value: "subscription", label: "Subscriptions" },
];

const PRODUCT_LOADER_STEPS = ["Fetching catalog…", "Loading product images…", "Arranging display order…"];
const STATUS_SELECT_OPTIONS = STATUS_FILTER_OPTIONS;
const TYPE_SELECT_OPTIONS = TYPE_FILTER_OPTIONS;
const SORT_SELECT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "name_asc", label: "Name A-Z" },
  { value: "name_desc", label: "Name Z-A" },
];
const MOBILE_SORT_SELECT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "name_asc", label: "A-Z" },
  { value: "name_desc", label: "Z-A" },
];

// Builds a truncated page list like [1, "ellipsis-left", 4, 5, 6, "ellipsis-right", 12]
// so the pagination bar stays compact regardless of how many pages there are.
function buildPageList(current, total) {
  const siblingCount = 1;
  const totalNumbersToShow = siblingCount * 2 + 5;

  if (total <= totalNumbersToShow) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }

  const leftSibling = Math.max(current - siblingCount, 1);
  const rightSibling = Math.min(current + siblingCount, total);
  const showLeftEllipsis = leftSibling > 2;
  const showRightEllipsis = rightSibling < total - 1;

  if (!showLeftEllipsis && showRightEllipsis) {
    const leftRange = Array.from({ length: 3 + siblingCount * 2 }, (_, i) => i + 1);
    return [...leftRange, "ellipsis-right", total];
  }

  if (showLeftEllipsis && !showRightEllipsis) {
    const rightCount = 3 + siblingCount * 2;
    const rightRange = Array.from({ length: rightCount }, (_, i) => total - rightCount + i + 1);
    return [1, "ellipsis-left", ...rightRange];
  }

  const middleRange = Array.from({ length: rightSibling - leftSibling + 1 }, (_, i) => leftSibling + i);
  return [1, "ellipsis-left", ...middleRange, "ellipsis-right", total];
}

function formatSubscriptionDuration(sub) {
  if (!sub) return "-";
  const unit = String(sub.duration_unit || "").toLowerCase();
  if (unit === "lifetime") return "Lifetime";
  if (unit === "custom" && sub.custom_duration_days) return `${sub.custom_duration_days} day(s)`;
  if (sub.duration && unit) return `${sub.duration} ${unit.replace(/_/g, " ")}`;
  return "-";
}

function calcPriceBreakdown(p) {
  const mrp = parseFloat(p.mrp) || 0;
  const disc = parseFloat(p.discount_pct) || 0;
  const transport = parseFloat(p.transport_fee) || 0;
  const gst = parseFloat(p.gst_pct) || 0;
  const discAmt = Math.round(((mrp * disc) / 100) * 100) / 100;
  const afterDisc = Math.round((mrp - discAmt) * 100) / 100;
  const gstAmt = Math.round((((afterDisc + transport) * gst) / 100) * 100) / 100;
  const total = Math.round((afterDisc + transport + gstAmt) * 100) / 100;
  return { mrp, discAmt, afterDisc, transport, gstAmt, total };
}

function readCreatedAtTime(product) {
  const timestamp = Date.parse(product?.created_at || product?.createdAt || "");
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function compareProductIds(left, right) {
  return String(left?.id ?? "").localeCompare(String(right?.id ?? ""));
}

function ProductListPage() {
  const filterThemeColor = getLoaderColor();
  const filterThemeStyle = filterThemeColor ? { "--ta": filterThemeColor, "--ta-text": readableTextOn(filterThemeColor) } : undefined;
  const navigate = useNavigate();
  const location = useLocation();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [snapshot, setSnapshot] = useState({ categories: [], attributes: [], products: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [previewProduct, setPreviewProduct] = useState(null);

  useEffect(() => {
    if (previewProduct) preloadCreatePage();
  }, [previewProduct]);
  const [previewDetails, setPreviewDetails] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  // Details already fetched this visit, so reopening a card shows them at once
  // while a fresh copy loads in the background.
  const previewCacheRef = useRef(new Map());
  const previewIdRef = useRef(null);
  const [previewError, setPreviewError] = useState("");
  const [heroIndex, setHeroIndex] = useState(0);
  const [zoomIndex, setZoomIndex] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  // "View all" in the App Display modal opens this page pre-filtered to one category.
  const [categoryFilter, setCategoryFilter] = useState(() => {
    const initialId = location.state?.categoryId;
    return initialId != null && initialId !== "" ? String(initialId) : "all";
  });
  const [sortBy, setSortBy] = useState("newest");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 12;
  const modalHistoryPushedRef = useRef(false);

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  const loadSnapshot = async (signal, { force = false } = {}) => {
    if (!trustId) {
      if (!signal?.aborted) {
        setLoading(false);
        setError("No trust selected.");
      }
      return;
    }

    if (!force) {
      const cached = getCachedSnapshot(trustId);
      if (cached) {
        setSnapshot(cached);
        setError("");
        setLoading(false);
        return;
      }
    }

    setLoading(true);
    try {
      const data = await api.getCatalogSnapshot(trustId);
      if (signal?.aborted) return;
      const resolved = data || { categories: [], attributes: [], products: [] };
      setSnapshot(resolved);
      setCachedSnapshot(trustId, resolved);
      setError("");
    } catch (e) {
      if (signal?.aborted) return;
      setError(e.message || "Failed to load products.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadSnapshot(controller.signal);
    return () => {
      controller.abort();
    };
  }, [trustId]);

  const categoryPathById = useMemo(() => {
    const map = new Map();
    const byId = new Map((snapshot.categories || []).map((cat) => [String(cat.id), cat]));

    const buildPath = (id, visited = new Set()) => {
      const normalizedId = String(id);
      if (map.has(normalizedId)) return map.get(normalizedId);
      const node = byId.get(normalizedId);
      if (!node) return "";
      if (visited.has(normalizedId)) return node.name || "";
      visited.add(normalizedId);
      const parentPath = node.parent_id ? buildPath(node.parent_id, visited) : "";
      const path = parentPath ? `${parentPath} > ${node.name}` : node.name;
      map.set(normalizedId, path);
      return path;
    };

    for (const cat of snapshot.categories || []) buildPath(cat.id);
    return map;
  }, [snapshot.categories]);

  // Category name with only its immediate parent, e.g. "Textile App > Pro Plan".
  const categoryShortNameById = useMemo(() => {
    const map = new Map();
    const byId = new Map((snapshot.categories || []).map((cat) => [String(cat.id), cat]));
    for (const cat of snapshot.categories || []) {
      const parent = cat.parent_id ? byId.get(String(cat.parent_id)) : null;
      map.set(String(cat.id), parent ? `${parent.name} > ${cat.name}` : cat.name);
    }
    return map;
  }, [snapshot.categories]);

  const attributeNameById = useMemo(() => {
    const map = new Map();
    for (const attr of snapshot.attributes || []) map.set(String(attr.id), attr.attribute_name);
    return map;
  }, [snapshot.attributes]);

  const totalImageSizeKb = useMemo(
    () => (snapshot.products || []).reduce((sum, p) => sum + (Number(p.imageSizeKb) || 0), 0),
    [snapshot.products],
  );

  const productCards = useMemo(
    // Variants (rootProductId set) are shown as their own cards for now.
    // () => (snapshot.products || []).filter((product) => !product.rootProductId).map((product) => ({
    () => (snapshot.products || []).map((product) => ({
      ...product,
      categoryName: categoryShortNameById.get(String(product.categoryId)) || "Unassigned category",
      isActive: String(product.status || "").toLowerCase() === "active",
    })),
    [snapshot.products, categoryShortNameById],
  );

  const categoryFilterOptions = useMemo(() => {
    const categoryIdsWithProducts = new Set(productCards.map((product) => String(product.categoryId || "")));
    return (snapshot.categories || [])
      .filter((category) => categoryIdsWithProducts.has(String(category.id)))
      .map((category) => ({
        id: String(category.id),
        name: categoryPathById.get(String(category.id)) || category.name || "Unassigned category",
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [snapshot.categories, productCards, categoryPathById]);

  const statusCounts = useMemo(() => {
    const counts = { all: productCards.length, active: 0, inactive: 0, draft: 0 };
    for (const product of productCards) {
      const status = String(product.status || "").toLowerCase();
      if (status in counts) counts[status] += 1;
    }
    return counts;
  }, [productCards]);

  const categorySelectOptions = useMemo(
    () => [
      { value: "all", label: "All Categories" },
      ...categoryFilterOptions.map((category) => ({ value: category.id, label: category.name })),
    ],
    [categoryFilterOptions],
  );

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const products = productCards.filter((product) => {
      const name = String(product.name || "").toLowerCase();
      const category = String(product.categoryName || "").toLowerCase();
      const code = String(product.productCode || "").toLowerCase();
      const status = String(product.status || "").toLowerCase();
      const productType = String(product.productType || "").toLowerCase();

      if (query && !name.includes(query) && !category.includes(query) && !code.includes(query)) {
        return false;
      }
      if (statusFilter !== "all" && status !== statusFilter) {
        return false;
      }
      if (typeFilter !== "all" && productType !== typeFilter) {
        return false;
      }
      if (categoryFilter !== "all" && String(product.categoryId) !== categoryFilter) {
        return false;
      }

      return true;
    });

    return [...products].sort((left, right) => {
      if (sortBy === "oldest") return readCreatedAtTime(left) - readCreatedAtTime(right) || compareProductIds(left, right);
      if (sortBy === "name_asc") return String(left.name || "").localeCompare(String(right.name || ""));
      if (sortBy === "name_desc") return String(right.name || "").localeCompare(String(left.name || ""));
      return readCreatedAtTime(right) - readCreatedAtTime(left) || compareProductIds(right, left);
    });
  }, [categoryFilter, productCards, searchQuery, sortBy, statusFilter, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const rangeStart = filteredProducts.length ? (currentPage - 1) * pageSize + 1 : 0;
  const visibleProducts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [currentPage, filteredProducts]);
  const rangeEnd = rangeStart ? rangeStart + visibleProducts.length - 1 : 0;
  const pageItems = useMemo(() => buildPageList(currentPage, totalPages), [currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [categoryFilter, searchQuery, sortBy, statusFilter, trustId, typeFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const openPreview = async (product) => {
    if (!modalHistoryPushedRef.current) {
      window.history.pushState({ productPreview: true }, "");
      modalHistoryPushedRef.current = true;
    }
    const key = String(product.id);
    const cached = previewCacheRef.current.get(key) || null;
    previewIdRef.current = key;
    setPreviewProduct(product);
    setPreviewDetails(cached);
    setPreviewError("");
    setHeroIndex(0);
    setZoomIndex(null);
    setPreviewLoading(!cached);
    try {
      const result = await api.getProduct(product.id);
      if (!result?.ok) throw new Error(result?.message || "Failed to load product details.");
      previewCacheRef.current.set(key, result.product);
      if (previewIdRef.current === key) setPreviewDetails(result.product);
    } catch (e) {
      if (previewIdRef.current === key && !cached) setPreviewError(e.message || "Failed to load product details.");
    } finally {
      if (previewIdRef.current === key) setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    if (modalHistoryPushedRef.current) {
      modalHistoryPushedRef.current = false;
      window.history.back();
    }
    previewIdRef.current = null;
    setPreviewProduct(null);
    setPreviewDetails(null);
    setPreviewError("");
    setHeroIndex(0);
    setZoomIndex(null);
  };

  useEffect(() => {
    if (!previewProduct) return undefined;

    const onPopState = () => {
      modalHistoryPushedRef.current = false;
      previewIdRef.current = null;
      setPreviewProduct(null);
      setPreviewDetails(null);
      setPreviewError("");
      setHeroIndex(0);
      setZoomIndex(null);
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [previewProduct]);

  const galleryImages = useMemo(() => {
    if (previewDetails?.images?.length) return previewDetails.images;
    if (previewProduct?.imageUrl) return [{ id: "fallback", image_url: previewProduct.imageUrl }];
    return [];
  }, [previewDetails, previewProduct]);

  const activeHeroIndex = galleryImages.length ? Math.min(heroIndex, galleryImages.length - 1) : 0;

  const openZoom = (index) => setZoomIndex(index);
  const closeZoom = () => setZoomIndex(null);
  const showPrevImage = () =>
    setZoomIndex((i) => (i - 1 + galleryImages.length) % galleryImages.length);
  const showNextImage = () =>
    setZoomIndex((i) => (i + 1) % galleryImages.length);

  const handleToggleStatus = async (product) => {
    const nextStatus = product.isActive ? "inactive" : "active";
    setBusyId(String(product.id));
    try {
      const result = await api.updateProductStatus(product.id, nextStatus);
      const updatedStatus = result?.product?.status || nextStatus;
      const updatedIsActive = String(updatedStatus).toLowerCase() === "active";
      setSnapshot((prev) => ({
        ...prev,
        products: (prev.products || []).map((item) =>
          String(item.id) === String(product.id)
            ? { ...item, status: updatedStatus, isActive: updatedIsActive }
            : item,
        ),
      }));
      setPreviewProduct((prev) =>
        prev && String(prev.id) === String(product.id)
          ? { ...prev, status: updatedStatus, isActive: updatedIsActive }
          : prev,
      );
      setPreviewDetails((prev) =>
        prev && String(prev.id) === String(product.id) ? { ...prev, status: updatedStatus } : prev,
      );
      const cachedDetails = previewCacheRef.current.get(String(product.id));
      if (cachedDetails) previewCacheRef.current.set(String(product.id), { ...cachedDetails, status: updatedStatus });
      invalidateSnapshotCache(trustId);
      toast.success(updatedIsActive ? "Product activated successfully." : "Product deactivated successfully.", STATUS_TOAST_OPTIONS);
    } catch (e) {
      const message = e.message || "Failed to update product status.";
      toast.error(message, STATUS_TOAST_OPTIONS);
    } finally {
      setBusyId("");
    }
  };

  const resetFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setTypeFilter("all");
    setCategoryFilter("all");
    setSortBy("newest");
  };

  const refreshProducts = () => {
    const controller = new AbortController();
    loadSnapshot(controller.signal, { force: true });
  };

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
            <h2>Product List</h2>
            <p>View and manage created products</p>
          </div>
          <button type="button" className="products-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell">
        <div className="products-list-layout">
          <div className="products-list-main">
            <div className="plv2-stats">
              <div><span>Total Products</span><strong>{snapshot.products?.length || 0}</strong></div>
              <div><span>With Images</span><strong>{(snapshot.products || []).filter((p) => p.imageUrl).length}</strong></div>
              <div><span>Categories Mapped</span><strong>{new Set((snapshot.products || []).map((p) => p.categoryId)).size}</strong></div>
              <div><span>Total Image Size</span><strong>{formatSizeKb(totalImageSizeKb)}</strong></div>
            </div>
            <div className="products-view-toolbar products-view-toolbar-list">
              <div className="products-search-panel">
                <div className="products-search-field plv2-search">
                  <Search size={16} aria-hidden="true" />
                  <input
                    id="product-search"
                    className="products-search-input"
                    type="search"
                    aria-label="Search products"
                    placeholder="Search name, category or code"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <div className="plv2-controls" style={filterThemeStyle}>
                  <div className="plv2-chips" role="group" aria-label="Status">
                    {[
                      ["all", "All"],
                      ["active", "Active"],
                      ["inactive", "Inactive"]
                    ].map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className={statusFilter === value ? "plv2-chip active" : "plv2-chip"}
                        onClick={() => setStatusFilter(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="plv2-bulk"
                    onClick={() => navigate("/products/bulk-upload", { state: { returnTo: "/products/list" } })}
                    disabled={!permissions.can_add}
                    aria-label="Bulk Upload"
                    title={!permissions.can_add ? "You do not have add access for products" : "Bulk Upload"}
                    style={filterThemeStyle}
                  >
                    <Upload size={16} />
                  </button>
                  <div className="plv2-sort">
                    <FilterSelect
                      id="product-sort-filter-mobile"
                      ariaLabel="Sort products"
                      icon={<ArrowUpDown size={14} aria-hidden="true" />}
                      value={sortBy}
                      onChange={setSortBy}
                      options={MOBILE_SORT_SELECT_OPTIONS}
                    />
                  </div>
                  <button
                    type="button"
                    className={mobileFiltersOpen ? "plv2-filter active" : "plv2-filter"}
                    onClick={() => setMobileFiltersOpen((open) => !open)}
                    aria-label="Filters"
                    title="Filters"
                  >
                    <SlidersHorizontal size={16} />
                    {typeFilter !== "all" || categoryFilter !== "all" || statusFilter === "draft" ? <i className="plv2-filter-dot" aria-hidden="true" /> : null}
                  </button>
                </div>
                <div className="plv2-desktop-bar" style={filterThemeStyle}>
                  <div className="plv2-d-chips" role="group" aria-label="Status">
                    {[
                      ["all", "All", statusCounts.all],
                      ["active", "Active", statusCounts.active],
                      ["inactive", "Inactive", statusCounts.inactive],
                      ["draft", "Draft", statusCounts.draft],
                    ].map(([value, label, count]) => (
                      <button
                        key={value}
                        type="button"
                        className={statusFilter === value ? "plv2-d-chip active" : "plv2-d-chip"}
                        onClick={() => setStatusFilter(value)}
                      >
                        {label}
                        <span>{count}</span>
                      </button>
                    ))}
                  </div>
                  <span className="plv2-d-divider" aria-hidden="true" />
                  <FilterSelect className="plv2-d-select" ariaLabel="Type" value={typeFilter} onChange={setTypeFilter} options={TYPE_SELECT_OPTIONS} />
                  <FilterSelect className="plv2-d-select" ariaLabel="Category" searchable value={categoryFilter} onChange={setCategoryFilter} options={categorySelectOptions} />
                  <FilterSelect className="plv2-d-select" ariaLabel="Sort" value={sortBy} onChange={setSortBy} options={SORT_SELECT_OPTIONS} />
                  <button type="button" className="plv2-d-reset" onClick={resetFilters} title="Reset filters" aria-label="Reset filters">
                    <RotateCcw size={18} />
                  </button>
                  <button
                    type="button"
                    className="plv2-d-bulk"
                    onClick={() => navigate("/products/bulk-upload", { state: { returnTo: "/products/list" } })}
                    disabled={!permissions.can_add}
                    title={!permissions.can_add ? "You do not have add access for products" : "Bulk Upload"}
                  >
                    <Upload size={16} />
                    <span>Bulk Upload</span>
                  </button>
                </div>
                <div className="products-filter-row">
                  <div className="products-filter-field">
                    <span>Status</span>
                    <FilterSelect id="product-status-filter" ariaLabel="Status" value={statusFilter} onChange={setStatusFilter} options={STATUS_SELECT_OPTIONS} />
                  </div>
                  <div className="products-filter-field">
                    <span>Type</span>
                    <FilterSelect id="product-type-filter" ariaLabel="Type" value={typeFilter} onChange={setTypeFilter} options={TYPE_SELECT_OPTIONS} />
                  </div>
                  <div className="products-filter-field products-filter-field-category">
                    <span>Category</span>
                    <FilterSelect id="product-category-filter" ariaLabel="Category" searchable value={categoryFilter} onChange={setCategoryFilter} options={categorySelectOptions} />
                  </div>
                  <div className="products-filter-field products-filter-sort-field">
                    <span>Sort</span>
                    <FilterSelect id="product-sort-filter" ariaLabel="Sort" value={sortBy} onChange={setSortBy} options={SORT_SELECT_OPTIONS} />
                  </div>
                  <button type="button" className="products-filter-reset" onClick={resetFilters} title="Reset filters" aria-label="Reset filters">
                    <RotateCcw size={16} />
                  </button>
                </div>
              </div>
            </div>

            {mobileFiltersOpen ? (
              <div className="products-mobile-filter-sheet" role="presentation">
                <button
                  type="button"
                  className="products-mobile-filter-backdrop"
                  aria-label="Close filters"
                  onClick={() => setMobileFiltersOpen(false)}
                />
                <div className="products-mobile-filter-panel" style={filterThemeStyle} role="dialog" aria-modal="true" aria-labelledby="products-mobile-filter-title">
                  <div className="products-mobile-filter-head">
                    <div>
                      <h3 id="products-mobile-filter-title">Filters</h3>
                      <p>Status, type, and category</p>
                    </div>
                    <div className="products-mobile-filter-head-actions">
                      <button type="button" className="products-mobile-filter-clear" onClick={resetFilters}>
                        Clear
                      </button>
                      <button type="button" className="products-mobile-filter-close" onClick={() => setMobileFiltersOpen(false)} aria-label="Close filters">
                        <X size={18} />
                      </button>
                    </div>
                  </div>

                  <div className="products-mobile-filter-fields">
                    <div className="products-filter-field">
                      <span>Status</span>
                      <div className="products-filter-chip-group" role="group" aria-label="Status">
                        {STATUS_FILTER_OPTIONS.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            className={statusFilter === option.value ? "products-filter-chip active" : "products-filter-chip"}
                            onClick={() => setStatusFilter(option.value)}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="products-filter-field">
                      <span>Type</span>
                      <div className="products-filter-chip-group" role="group" aria-label="Type">
                        {TYPE_FILTER_OPTIONS.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            className={typeFilter === option.value ? "products-filter-chip active" : "products-filter-chip"}
                            onClick={() => setTypeFilter(option.value)}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="products-filter-field">
                      <span>Category</span>
                      <FilterSelect id="product-category-filter-mobile" ariaLabel="Category" searchable value={categoryFilter} onChange={setCategoryFilter} options={categorySelectOptions} />
                    </div>
                  </div>

                  <div className="products-mobile-filter-footer">
                    <button type="button" className="products-action-btn" onClick={() => setMobileFiltersOpen(false)}>
                      Apply filters
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {loading ? <BoxLoader title="Loading products" steps={PRODUCT_LOADER_STEPS} style={filterThemeStyle} /> : null}
            {!loading && error ? <div className="products-error">{error}</div> : null}
            {!loading && !error && (snapshot.products || []).length === 0 ? (
              <div className="products-list-grid">
                <button
                  type="button"
                  className="products-list-card products-list-card-add" style={filterThemeStyle}
                  onClick={() => navigate("/products/create", { state: { returnTo: "/products/list" } })}
                  disabled={!permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for products" : "Add Product"}
                >
                  <span className="products-list-add-icon">
                    <Plus size={28} />
                  </span>
                  <span className="products-list-add-label">Add Product</span>
                </button>
              </div>
            ) : null}

            {!loading && !error && snapshot.products?.length > 0 ? (
              <>
                <div className="products-results-bar">
                  <span>
                    Showing <strong>{rangeStart}-{rangeEnd}</strong> of <strong>{filteredProducts.length}</strong> products
                  </span>
                </div>
                {filteredProducts.length === 0 ? (
                  <div className="products-empty">No products match your search.</div>
                ) : (
                  <>
                    <div className="products-list-grid">
                      {currentPage === 1 ? (
                        <button
                          type="button"
                          className="products-list-card products-list-card-add" style={filterThemeStyle}
                          onClick={() => navigate("/products/create", { state: { returnTo: "/products/list" } })}
                          disabled={!permissions.can_add}
                          title={!permissions.can_add ? "You do not have add access for products" : "Add Product"}
                        >
                          <span className="products-list-add-icon">
                            <Plus size={28} />
                          </span>
                          <span className="products-list-add-label">Add Product</span>
                        </button>
                      ) : null}
                      {visibleProducts.map((product) => (
                        <article key={product.id} className="products-list-card">
                          <button
                            type="button"
                            className="products-list-preview-trigger"
                            onClick={() => openPreview(product)}
                          >
                            {product.imageUrl ? <img src={product.imageUrl} alt={product.name} /> : <div className="products-list-banner-fallback">No Image</div>}
                            <div className="products-list-banner-overlay">
                              <span>{product.categoryName}</span>
                            </div>
                            <span className={product.isActive ? "products-list-status-top is-active" : "products-list-status-top is-inactive"}>
                              {product.status || "-"}
                            </span>
                          </button>
                          <div className="products-list-card-head">
                            <div className="products-list-icon"><List size={16} /></div>
                            <div>
                              <h3>{product.name}</h3>
                            </div>
                          </div>
                          <div className="products-list-meta">
                            <span>Code: {product.productCode || "-"}</span>
                            <span>Type: {product.productType || "-"}</span>
                          </div>
                          <div className="products-list-price">
                            {product.totalPayable ? (
                              <strong>Rs {parseFloat(product.totalPayable).toFixed(2)}</strong>
                            ) : (
                              <strong>-</strong>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                    <div className="products-pagination" style={filterThemeStyle}>
                      <button
                        type="button"
                        className="products-pagination-btn"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage <= 1}
                      >
                        Prev
                      </button>
                      <div className="products-pagination-pages">
                        {pageItems.map((item) =>
                          typeof item === "number" ? (
                            <button
                              key={item}
                              type="button"
                              className={item === currentPage ? "products-pagination-btn active" : "products-pagination-btn"}
                              onClick={() => setCurrentPage(item)}
                            >
                              {item}
                            </button>
                          ) : (
                            <span key={item} className="products-pagination-ellipsis">
                              …
                            </span>
                          ),
                        )}
                      </div>
                      <button
                        type="button"
                        className="products-pagination-btn"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage >= totalPages}
                      >
                        Next
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : null}
          </div>

          <aside className="products-list-aside">
            <div className="products-snapshot-card">
              <div className="products-snapshot-head">
                <div className="products-snapshot-icon">#</div>
                <div>
                  <h3>Catalogs Snapshot</h3>
                  <p>Quick view of this trust's product collection.</p>
                </div>
              </div>
              <div className="products-snapshot-row"><span>Selected Trust</span><strong>{selectedTrust?.name || "Main Trust"}</strong></div>
              <div className="products-snapshot-row"><span>Total Products</span><strong>{snapshot.products?.length || 0}</strong></div>
              <div className="products-snapshot-row"><span>With Images</span><strong>{(snapshot.products || []).filter((p) => p.imageUrl).length}</strong></div>
              <div className="products-snapshot-row"><span>Categories Mapped</span><strong>{new Set((snapshot.products || []).map((p) => p.categoryId)).size}</strong></div>
              <div className="products-snapshot-row"><span>Total Image Size</span><strong>{formatSizeKb(totalImageSizeKb)}</strong></div>
            </div>
          </aside>
        </div>
      </section>
      {previewProduct ? (
        <div className="products-preview-modal" onClick={closePreview}>
          <div className="pm2" style={filterThemeStyle} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="pm2-head">
              {galleryImages.length ? (
                <button type="button" className="pm2-thumb" onClick={() => openZoom(activeHeroIndex)} aria-label="View photo">
                  <img src={galleryImages[activeHeroIndex].image_url} alt="" />
                </button>
              ) : (
                <span className="pm2-thumb empty" aria-hidden="true">
                  <ImageIcon size={26} />
                </span>
              )}
              <div className="pm2-title">
                <h3>{previewDetails?.product_name || previewProduct.name}</h3>
                <p>{previewProduct.categoryName}</p>
                <span className={previewProduct.isActive ? "pm2-status on" : "pm2-status"}>
                  <i aria-hidden="true" />
                  {previewProduct.isActive ? "Active" : previewDetails?.status || previewProduct.status || "Inactive"}
                </span>
              </div>
              <button type="button" className="pm2-close" onClick={closePreview} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div className="pm2-scroll">
              {previewLoading ? <div className="products-empty">Loading details...</div> : null}
              {previewError ? <div className="products-error">{previewError}</div> : null}

              {!previewLoading && !previewError ? (
                <>
                  {galleryImages.length > 1 ? (
                    <div className="pm2-thumbs">
                      {galleryImages.map((img, index) => (
                        <button
                          key={img.id}
                          type="button"
                          className={index === activeHeroIndex ? "pm2-mini active" : "pm2-mini"}
                          onClick={() => setHeroIndex(index)}
                          aria-label={`Photo ${index + 1}`}
                        >
                          <img src={img.image_url} alt="" />
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {previewDetails?.pricing
                    ? (() => {
                        const b = calcPriceBreakdown(previewDetails.pricing);
                        const memberPrice = previewDetails.pricing.member_price ? parseFloat(previewDetails.pricing.member_price) : null;
                        const pay = memberPrice && Number.isFinite(memberPrice) ? memberPrice : b.total;
                        return (
                          <div className="pm2-price">
                            <div className="pm2-price-row">
                              <span>MRP</span>
                              <strong>Rs {b.mrp.toFixed(2)}</strong>
                            </div>
                            {b.discAmt > 0 ? (
                              <div className="pm2-price-row deduction">
                                <span>Discount ({previewDetails.pricing.discount_pct}%)</span>
                                <strong>− Rs {b.discAmt.toFixed(2)}</strong>
                              </div>
                            ) : null}
                            {b.transport > 0 ? (
                              <div className="pm2-price-row">
                                <span>Transport</span>
                                <strong>+ Rs {b.transport.toFixed(2)}</strong>
                              </div>
                            ) : null}
                            <div className="pm2-price-row">
                              <span>GST ({previewDetails.pricing.gst_pct}%)</span>
                              <strong>+ Rs {b.gstAmt.toFixed(2)}</strong>
                            </div>
                            <div className="pm2-price-total">
                              <span>Customer pays</span>
                              <strong>Rs {pay.toFixed(2)}</strong>
                            </div>
                          </div>
                        );
                      })()
                    : null}

                  <div className="pm2-grid">
                    {groupSpecsByAttribute(previewDetails?.specs).map((group) => (
                      <div key={group.attributeId}>
                        <span>{attributeNameById.get(String(group.attributeId)) || "Attribute"}</span>
                        <strong>{group.values.join(", ")}</strong>
                      </div>
                    ))}
                    {previewDetails?.subscription ? (
                      <>
                        <div>
                          <span>Duration</span>
                          <strong>{formatSubscriptionDuration(previewDetails.subscription)}</strong>
                        </div>
                        <div>
                          <span>Auto renewal</span>
                          <strong>{previewDetails.subscription.auto_renewal ? "Yes" : "No"}</strong>
                        </div>
                        {previewDetails.subscription.max_renewal_count ? (
                          <div>
                            <span>Max renewals</span>
                            <strong>{previewDetails.subscription.max_renewal_count}</strong>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>

            {!previewLoading && !previewError ? (
              <div className="pm2-actions">
                <button
                  type="button"
                  className={previewProduct.isActive ? "pm2-btn danger" : "pm2-btn"}
                  onClick={() => handleToggleStatus(previewProduct)}
                  disabled={busyId === String(previewProduct.id) || !permissions.can_edit}
                  title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                >
                  <Power size={15} />
                  {busyId === String(previewProduct.id) ? "Saving..." : previewProduct.isActive ? "Deactivate" : "Activate"}
                </button>
                <button
                  type="button"
                  className="pm2-btn primary"
                  onClick={() =>
                    navigate("/products/create", {
                      state: { editProductId: previewProduct.id, returnTo: "/products/list" },
                    })
                  }
                  onMouseEnter={preloadCreatePage}
                  onFocus={preloadCreatePage}
                  disabled={!permissions.can_edit}
                  title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                >
                  <Edit2 size={15} />
                  Edit product
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {zoomIndex !== null && galleryImages[zoomIndex] ? (
        <div className="products-zoom-overlay" onClick={closeZoom}>
          <button type="button" className="products-zoom-close" onClick={closeZoom}>
            <X size={20} />
          </button>

          {galleryImages.length > 1 ? (
            <button
              type="button"
              className="products-zoom-nav products-zoom-nav-prev"
              onClick={(e) => {
                e.stopPropagation();
                showPrevImage();
              }}
            >
              <ChevronLeft size={22} />
            </button>
          ) : null}

          <img
            className="products-zoom-image"
            src={galleryImages[zoomIndex].image_url}
            alt={previewDetails?.product_name || previewProduct?.name || "Product image"}
            onClick={(e) => e.stopPropagation()}
          />

          {galleryImages.length > 1 ? (
            <button
              type="button"
              className="products-zoom-nav products-zoom-nav-next"
              onClick={(e) => {
                e.stopPropagation();
                showNextImage();
              }}
            >
              <ChevronRight size={22} />
            </button>
          ) : null}

          {galleryImages.length > 1 ? (
            <div className="products-zoom-counter">
              {zoomIndex + 1} / {galleryImages.length}
            </div>
          ) : null}
        </div>
      ) : null}
      <ToastContainer />
    </PageShell>
  );
}

export default ProductListPage;
