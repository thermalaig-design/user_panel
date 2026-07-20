import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Edit2, List, Plus, Power } from "lucide-react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import "./ProductsPage.css";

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

function ProductListPage() {
  const navigate = useNavigate();
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [snapshot, setSnapshot] = useState({ categories: [], attributes: [], products: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [previewProduct, setPreviewProduct] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchField, setSearchField] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  const loadSnapshot = async (signal) => {
    if (!trustId) {
      if (!signal?.aborted) {
        setLoading(false);
        setError("No trust selected.");
      }
      return;
    }

    setLoading(true);
    try {
      const data = await api.getCatalogSnapshot(trustId);
      if (signal?.aborted) return;
      setSnapshot(data || { categories: [], attributes: [], products: [] });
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

  useEffect(() => {
    const refresh = () => {
      const controller = new AbortController();
      loadSnapshot(controller.signal);
      return () => controller.abort();
    };

    const onFocus = () => refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [trustId]);

  const categoryPathById = useMemo(() => {
    const map = new Map();
    const byId = new Map((snapshot.categories || []).map((cat) => [cat.id, cat]));

    const buildPath = (id, visited = new Set()) => {
      if (map.has(id)) return map.get(id);
      const node = byId.get(id);
      if (!node) return "";
      if (visited.has(id)) return node.name || "";
      visited.add(id);
      const parentPath = node.parent_id ? buildPath(node.parent_id, visited) : "";
      const path = parentPath ? `${parentPath} > ${node.name}` : node.name;
      map.set(id, path);
      return path;
    };

    for (const cat of snapshot.categories || []) buildPath(cat.id);
    return map;
  }, [snapshot.categories]);

  const productCards = useMemo(
    () => (snapshot.products || []).map((product) => ({
      ...product,
      categoryName: categoryPathById.get(product.categoryId) || "Unassigned category",
      isActive: String(product.status || "").toLowerCase() === "active",
    })),
    [snapshot.products, categoryPathById],
  );

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return productCards;

    return productCards.filter((product) => {
      const name = String(product.name || "").toLowerCase();
      const category = String(product.categoryName || "").toLowerCase();
      const code = String(product.productCode || "").toLowerCase();

      if (searchField === "name") return name.includes(query);
      if (searchField === "category") return category.includes(query);
      if (searchField === "code") return code.includes(query);

      return name.includes(query) || category.includes(query) || code.includes(query);
    });
  }, [productCards, searchField, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const visibleProducts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [currentPage, filteredProducts]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, searchField, trustId]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const handleToggleStatus = async (product) => {
    const nextStatus = product.isActive ? "inactive" : "active";
    setBusyId(String(product.id));
    try {
      const result = await api.updateProductStatus(product.id, nextStatus);
      setSnapshot((prev) => ({
        ...prev,
        products: (prev.products || []).map((item) =>
          String(item.id) === String(product.id)
            ? { ...item, status: result?.product?.status || nextStatus }
            : item,
        ),
      }));
    } catch (e) {
      setError(e.message || "Failed to update product status.");
    } finally {
      setBusyId("");
    }
  };

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={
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
            <h2>Product List</h2>
            <p>View and manage created products</p>
          </div>
        </div>
      }
    >
      <section className="products-shell">
        <div className="products-list-layout">
          <div className="products-list-main">
            <div className="products-view-toolbar products-view-toolbar-list">
              <div className="products-stat">
                <strong>{snapshot.products?.length || 0}</strong>
                <span>Total Products</span>
              </div>
              <div className="products-search-filter">
                <label htmlFor="product-search-mode">Search in</label>
                <select
                  id="product-search-mode"
                  className="products-search-select"
                  value={searchField}
                  onChange={(e) => setSearchField(e.target.value)}
                >
                  <option value="all">All fields</option>
                  <option value="name">Product name</option>
                  <option value="category">Category</option>
                  <option value="code">Product code</option>
                </select>
              </div>
              <div className="products-search-panel">
                <div className="products-search-field">
                  <label htmlFor="product-search">Search products</label>
                  <input
                    id="product-search"
                    className="products-search-input"
                    type="search"
                    placeholder="Search by product name, category, or code"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>
              <div className="products-toolbar-actions">
                <button
                  type="button"
                  className="products-action-btn"
                  onClick={() => navigate("/products/create", { state: { returnTo: "/products/list" } })}
                >
                  <Plus size={16} />
                  Create Product
                </button>
                <button
                  type="button"
                  className="products-action-btn products-action-btn-secondary"
                  onClick={() => navigate("/products/category-create")}
                >
                  <Plus size={16} />
                  Create Category
                </button>
              </div>
            </div>

            {loading ? <div className="products-empty">Loading products...</div> : null}
            {!loading && error ? <div className="products-error">{error}</div> : null}
            {!loading && !error && (snapshot.products || []).length === 0 ? (
              <div className="products-empty">No products yet.</div>
            ) : null}

            {!loading && !error && snapshot.products?.length > 0 ? (
              <>
                <div className="products-results-bar">
                  <span>
                    Showing <strong>{visibleProducts.length}</strong> of <strong>{filteredProducts.length}</strong> products
                  </span>
                  <button
                    type="button"
                    className="products-results-clear"
                    onClick={() => {
                      setSearchQuery("");
                      setSearchField("all");
                    }}
                    disabled={!searchQuery && searchField === "all"}
                  >
                    Clear filters
                  </button>
                </div>
                {filteredProducts.length === 0 ? (
                  <div className="products-empty">No products match your search.</div>
                ) : (
                  <>
                    <div className="products-list-grid">
                      {visibleProducts.map((product) => (
                        <article key={product.id} className="products-list-card">
                          <button
                            type="button"
                            className="products-list-preview-trigger"
                            onClick={() => setPreviewProduct(product)}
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
                          <div className="products-list-actions">
                            <button
                              type="button"
                              className="products-mini-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate("/products/create", {
                                  state: { editProductId: product.id, returnTo: "/products/list" },
                                });
                              }}
                            >
                              <Edit2 size={14} />
                              Edit
                            </button>
                            <button
                              type="button"
                              className={product.isActive ? "products-mini-btn danger" : "products-mini-btn"}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleStatus(product);
                              }}
                              disabled={busyId === String(product.id)}
                            >
                              <Power size={14} />
                              {busyId === String(product.id) ? "Saving..." : product.isActive ? "Deactivate" : "Activate"}
                            </button>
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
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                          <button
                            key={page}
                            type="button"
                            className={page === currentPage ? "products-pagination-btn active" : "products-pagination-btn"}
                            onClick={() => setCurrentPage(page)}
                        >
                          {page}
                        </button>
                      ))}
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
            </div>
          </aside>
        </div>
      </section>
      {previewProduct ? (
        <div className="products-preview-modal" onClick={() => setPreviewProduct(null)}>
          <div className="products-preview-card" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="products-preview-close" onClick={() => setPreviewProduct(null)}>
              ×
            </button>
            <div className="products-preview-image">
              {previewProduct.imageUrl ? <img src={previewProduct.imageUrl} alt={previewProduct.name} /> : <div>No Image</div>}
            </div>
            <div className="products-preview-meta">
              <h3>{previewProduct.name}</h3>
              <p>{previewProduct.categoryName}</p>
              <span className={previewProduct.isActive ? "products-status-pill is-active" : "products-status-pill is-inactive"}>
                {previewProduct.status || "-"}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </PageShell>
  );
}

export default ProductListPage;
