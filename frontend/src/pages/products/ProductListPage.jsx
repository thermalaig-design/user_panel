import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Boxes, ChevronLeft, ChevronRight, Edit2, Menu, Info, List, Package, Plus, Power, RotateCcw, Ruler, Receipt, RefreshCw, ShoppingBag, SlidersHorizontal, Tag, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot, invalidateSnapshotCache } from "../../lib/catalogSnapshotCache";
import { usePermissions } from "../../context/PermissionsContext";
import "react-toastify/dist/ReactToastify.css";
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
  const navigate = useNavigate();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [snapshot, setSnapshot] = useState({ categories: [], attributes: [], products: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [previewProduct, setPreviewProduct] = useState(null);
  const [previewDetails, setPreviewDetails] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [heroIndex, setHeroIndex] = useState(0);
  const [zoomIndex, setZoomIndex] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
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
    () => (snapshot.products || []).map((product) => ({
      ...product,
      categoryName: categoryPathById.get(String(product.categoryId)) || "Unassigned category",
      isActive: String(product.status || "").toLowerCase() === "active",
    })),
    [snapshot.products, categoryPathById],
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
    setPreviewProduct(product);
    setPreviewDetails(null);
    setPreviewError("");
    setHeroIndex(0);
    setZoomIndex(null);
    setPreviewLoading(true);
    try {
      const result = await api.getProduct(product.id);
      if (!result?.ok) throw new Error(result?.message || "Failed to load product details.");
      setPreviewDetails(result.product);
    } catch (e) {
      setPreviewError(e.message || "Failed to load product details.");
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    if (modalHistoryPushedRef.current) {
      modalHistoryPushedRef.current = false;
      window.history.back();
    }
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
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back to app display"
            onClick={() => navigate("/products/app-display")}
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
            <div className="products-view-toolbar products-view-toolbar-list">
              <div className="products-search-panel">
                <div className="products-search-field">
                  <input
                    id="product-search"
                    className="products-search-input"
                    type="search"
                    aria-label="Search products"
                    placeholder="Search by product name, category, or code"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <div className="products-mobile-filter-actions">
                  <button
                    type="button"
                    className={mobileFiltersOpen ? "products-mobile-tool active" : "products-mobile-tool"}
                    onClick={() => setMobileFiltersOpen((open) => !open)}
                  >
                    <SlidersHorizontal size={15} />
                    Filter
                  </button>
                  <label className="products-mobile-sort" htmlFor="product-sort-filter-mobile">
                    <span>Sort</span>
                    <select id="product-sort-filter-mobile" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                      <option value="newest">Newest</option>
                      <option value="oldest">Oldest</option>
                      <option value="name_asc">A-Z</option>
                      <option value="name_desc">Z-A</option>
                    </select>
                  </label>
                  <button type="button" className="products-mobile-icon-btn" onClick={refreshProducts} title="Refresh products" aria-label="Refresh products">
                    <RefreshCw size={16} />
                  </button>
                </div>
                <div className="products-filter-row">
                  <label className="products-filter-field" htmlFor="product-status-filter">
                    <span>Status</span>
                    <select id="product-status-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                      <option value="all">All Status</option>
                      <option value="active">Active</option>
                      <option value="draft">Draft</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </label>
                  <label className="products-filter-field" htmlFor="product-type-filter">
                    <span>Type</span>
                    <select id="product-type-filter" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                      <option value="all">All Types</option>
                      <option value="product">Products</option>
                      <option value="subscription">Subscriptions</option>
                    </select>
                  </label>
                  <label className="products-filter-field products-filter-field-category" htmlFor="product-category-filter">
                    <span>Category</span>
                    <select id="product-category-filter" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                      <option value="all">All Categories</option>
                      {categoryFilterOptions.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="products-filter-field products-filter-sort-field" htmlFor="product-sort-filter">
                    <span>Sort</span>
                    <select id="product-sort-filter" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                      <option value="newest">Newest</option>
                      <option value="oldest">Oldest</option>
                      <option value="name_asc">Name A-Z</option>
                      <option value="name_desc">Name Z-A</option>
                    </select>
                  </label>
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
                <div className="products-mobile-filter-panel" role="dialog" aria-modal="true" aria-labelledby="products-mobile-filter-title">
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
                    <label className="products-filter-field" htmlFor="product-category-filter-mobile">
                      <span>Category</span>
                      <select id="product-category-filter-mobile" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                        <option value="all">All Categories</option>
                        {categoryFilterOptions.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="products-mobile-filter-footer">
                    <button type="button" className="products-action-btn" onClick={() => setMobileFiltersOpen(false)}>
                      Apply filters
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {loading ? (
              <div className="products-loading-card">
                <div className="products-icon-loader">
                  <Package className="products-icon-loader-item" style={{ animationDelay: "0s" }} />
                  <ShoppingBag className="products-icon-loader-item" style={{ animationDelay: "1s" }} />
                  <Tag className="products-icon-loader-item" style={{ animationDelay: "2s" }} />
                  <Boxes className="products-icon-loader-item" style={{ animationDelay: "3s" }} />
                </div>
                <span>Loading products...</span>
              </div>
            ) : null}
            {!loading && error ? <div className="products-error">{error}</div> : null}
            {!loading && !error && (snapshot.products || []).length === 0 ? (
              <div className="products-list-grid">
                <button
                  type="button"
                  className="products-list-card products-list-card-add"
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
                          className="products-list-card products-list-card-add"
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
                    <div className="products-pagination">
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
          <div className="products-preview-card products-preview-card-full" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="products-preview-close" onClick={closePreview}>
              ×
            </button>

            <div className="products-preview-scroll">
            {previewLoading ? <div className="products-empty">Loading details...</div> : null}
            {previewError ? <div className="products-error">{previewError}</div> : null}

            {!previewLoading && !previewError ? (
              <div className="products-preview-body">
                <div className="products-preview-gallery">
                  {galleryImages.length ? (
                    <>
                      <button
                        type="button"
                        className="products-preview-hero"
                        onClick={() => openZoom(activeHeroIndex)}
                      >
                        <img
                          src={galleryImages[activeHeroIndex].image_url}
                          alt={previewDetails?.product_name || previewProduct.name}
                        />
                      </button>
                      {galleryImages.length > 1 ? (
                        <div className="products-preview-thumbs">
                          {galleryImages.map((img, index) => (
                            <button
                              key={img.id}
                              type="button"
                              className={
                                index === activeHeroIndex
                                  ? "products-preview-thumb is-active"
                                  : "products-preview-thumb"
                              }
                              onClick={() => setHeroIndex(index)}
                            >
                              <img src={img.image_url} alt="" />
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="products-list-banner-fallback">No Image</div>
                  )}
                </div>

                <div className="products-preview-meta">
                  <div className="products-preview-meta-head">
                    <h3>{previewDetails?.product_name || previewProduct.name}</h3>
                    <span className={previewProduct.isActive ? "products-status-pill is-active" : "products-status-pill is-inactive"}>
                      {previewDetails?.status || previewProduct.status || "-"}
                    </span>
                  </div>
                  <p>{previewProduct.categoryName}</p>
                </div>

                <div className="products-preview-section">
                  <h4><Info size={14} /> Basic Info</h4>
                  <div className="products-preview-grid">
                    <div><span>Alias Name</span><strong>{previewDetails?.alias_name || "-"}</strong></div>
                    <div><span>Code</span><strong>{previewDetails?.code || "-"}</strong></div>
                    <div><span>Product Type</span><strong>{previewDetails?.product_type || "-"}</strong></div>
                    <div><span>Sort Order</span><strong>{previewDetails?.sort_order ?? "-"}</strong></div>
                  </div>
                </div>

                {previewDetails?.specs?.length ? (
                  <div className="products-preview-section">
                    <h4><Ruler size={14} /> Specification</h4>
                    <div className="products-preview-grid">
                      {previewDetails.specs.map((spec) => (
                        <div key={spec.attribute_id}>
                          <span>{attributeNameById.get(String(spec.attribute_id)) || "Attribute"}</span>
                          <strong>{spec.value}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {previewDetails?.pricing ? (
                  <div className="products-preview-section">
                    <h4><Receipt size={14} /> Price Breakdown</h4>
                    {(() => {
                      const b = calcPriceBreakdown(previewDetails.pricing);
                      return (
                        <div className="products-preview-receipt">
                          <div className="products-preview-receipt-row">
                            <span>Total MRP</span>
                            <strong>Rs {b.mrp.toFixed(2)}</strong>
                          </div>
                          {b.discAmt > 0 ? (
                            <div className="products-preview-receipt-row is-deduction">
                              <span>Discount ({previewDetails.pricing.discount_pct}%)</span>
                              <strong>− Rs {b.discAmt.toFixed(2)}</strong>
                            </div>
                          ) : null}
                          {b.transport > 0 ? (
                            <div className="products-preview-receipt-row">
                              <span>Transport Fee</span>
                              <strong>+ Rs {b.transport.toFixed(2)}</strong>
                            </div>
                          ) : null}
                          <div className="products-preview-receipt-row">
                            <span>GST ({previewDetails.pricing.gst_pct}%)</span>
                            <strong>+ Rs {b.gstAmt.toFixed(2)}</strong>
                          </div>
                          <div className="products-preview-receipt-row is-total">
                            <span>Total Payable</span>
                            <strong>Rs {b.total.toFixed(2)}</strong>
                          </div>
                          {previewDetails.pricing.member_price ? (
                            <div className="products-preview-receipt-row is-member">
                              <span><Tag size={12} /> Member Price</span>
                              <strong>Rs {parseFloat(previewDetails.pricing.member_price).toFixed(2)}</strong>
                            </div>
                          ) : null}
                        </div>
                      );
                    })()}
                  </div>
                ) : null}

                {previewDetails?.subscription ? (
                  <div className="products-preview-section">
                    <h4><RefreshCw size={14} /> Subscription</h4>
                    <div className="products-preview-grid">
                      <div><span>Duration</span><strong>{formatSubscriptionDuration(previewDetails.subscription)}</strong></div>
                      <div><span>Auto Renewal</span><strong>{previewDetails.subscription.auto_renewal ? "Yes" : "No"}</strong></div>
                      {previewDetails.subscription.max_renewal_count ? (
                        <div><span>Max Renewals</span><strong>{previewDetails.subscription.max_renewal_count}</strong></div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            </div>

            {!previewLoading && !previewError && previewProduct ? (
              <div className="products-preview-footer">
                <button
                  type="button"
                  className="products-mini-btn"
                  onClick={() =>
                    navigate("/products/create", {
                      state: { editProductId: previewProduct.id, returnTo: "/products/list" },
                    })
                  }
                  disabled={!permissions.can_edit}
                  title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                >
                  <Edit2 size={14} />
                  Edit
                </button>
                <button
                  type="button"
                  className={previewProduct.isActive ? "products-mini-btn danger" : "products-mini-btn"}
                  onClick={() => handleToggleStatus(previewProduct)}
                  disabled={busyId === String(previewProduct.id) || !permissions.can_edit}
                  title={!permissions.can_edit ? "You do not have edit access for products" : ""}
                >
                  <Power size={14} />
                  {busyId === String(previewProduct.id) ? "Saving..." : previewProduct.isActive ? "Deactivate" : "Activate"}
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
