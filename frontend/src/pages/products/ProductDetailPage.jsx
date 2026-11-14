import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Edit2, Image as ImageIcon, Menu } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import BoxLoader from "../../components/common/BoxLoader";

// Warm the edit page's chunk so Edit opens without the route loader.
const preloadCreatePage = () => import("./ProductCreatePage");
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, setCachedSnapshot } from "../../lib/catalogSnapshotCache";
import { usePermissions } from "../../context/PermissionsContext";
import "./ProductsPage.css";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";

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

function ProductDetailPage() {
  const { productId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--ta": themeColor, "--ta-text": readableTextOn(themeColor) } : undefined;

  const trustId = useMemo(() => getTrustId(readSelectedTrust()), []);
  const backTo = location.state?.returnTo || "/products/app-display";

  const [product, setProduct] = useState(null);
  const [snapshot, setSnapshot] = useState(() => (trustId ? getCachedSnapshot(trustId) : null) || { categories: [], attributes: [], products: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [heroIndex, setHeroIndex] = useState(0);
  const heroRef = useRef(null);
  const heroDrag = useRef(null);
  const [heroDragging, setHeroDragging] = useState(false);

  useEffect(() => {
    preloadCreatePage();
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const [result, freshSnapshot] = await Promise.all([
          api.getProduct(productId),
          getCachedSnapshot(trustId) || (trustId ? api.getCatalogSnapshot(trustId) : Promise.resolve(null)),
        ]);
        if (!active) return;
        if (!result?.ok) throw new Error(result?.message || "Failed to load product details.");
        setProduct(result.product);
        if (freshSnapshot) {
          setSnapshot(freshSnapshot);
          setCachedSnapshot(trustId, freshSnapshot);
        }
      } catch (e) {
        if (active) setError(e.message || "Failed to load product details.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [productId, trustId]);

  const attributeNameById = useMemo(() => {
    const map = new Map();
    for (const attr of snapshot.attributes || []) map.set(String(attr.id), attr.attribute_name);
    return map;
  }, [snapshot.attributes]);

  const categoryPath = useMemo(() => {
    const categoryId = product?.category_id ?? product?.categoryId;
    const byId = new Map((snapshot.categories || []).map((cat) => [String(cat.id), cat]));
    const listed = (snapshot.products || []).find((item) => String(item.id) === String(productId));
    const startId = categoryId ?? listed?.categoryId;
    const parts = [];
    const seen = new Set();
    let current = startId == null ? null : byId.get(String(startId));
    while (current && !seen.has(String(current.id))) {
      seen.add(String(current.id));
      parts.unshift(current.name);
      current = current.parent_id == null ? null : byId.get(String(current.parent_id));
    }
    return parts.join(" › ");
  }, [product, snapshot, productId]);

  const images = useMemo(() => (product?.images || []).filter((img) => img?.image_url && img.status !== "inactive"), [product]);
  const activeIndex = images.length ? Math.min(heroIndex, images.length - 1) : 0;

  // Swipeable hero: native scroll-snap for touch/trackpad, pointer drag for the mouse.
  const goToSlide = (index, behavior = "smooth") => {
    const el = heroRef.current;
    if (!el || !images.length) return;
    const next = Math.max(0, Math.min(index, images.length - 1));
    setHeroIndex(next);
    el.scrollTo({ left: next * el.clientWidth, behavior });
  };
  const handleHeroScroll = () => {
    const el = heroRef.current;
    if (!el || !el.clientWidth) return;
    const index = Math.round(el.scrollLeft / el.clientWidth);
    if (index !== heroIndex && index >= 0 && index < images.length) setHeroIndex(index);
  };
  const handleHeroPointerDown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || images.length < 2) return;
    heroDrag.current = { x: e.clientX, left: heroRef.current.scrollLeft, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const handleHeroPointerMove = (e) => {
    const d = heroDrag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 4) {
      d.moved = true;
      setHeroDragging(true);
    }
    if (d.moved) heroRef.current.scrollLeft = d.left - dx;
  };
  const handleHeroPointerEnd = (e) => {
    const d = heroDrag.current;
    heroDrag.current = null;
    if (!d?.moved) return;
    const el = heroRef.current;
    const dx = e.clientX - d.x;
    const base = Math.round(d.left / el.clientWidth);
    // A decent flick moves one slide; otherwise snap to the nearest one.
    const target = Math.abs(dx) > el.clientWidth * 0.15 ? base + (dx < 0 ? 1 : -1) : Math.round(el.scrollLeft / el.clientWidth);
    setHeroDragging(false);
    requestAnimationFrame(() => goToSlide(target));
  };
  const isActive = String(product?.status || "").toLowerCase() === "active";
  const isVariantProduct = Boolean((snapshot.products || []).find((item) => String(item.id) === String(productId))?.rootProductId);
  const variantCount = (snapshot.products || []).filter((item) => String(item.rootProductId ?? "") === String(productId)).length;
  const pricing = product?.pricing;
  const breakdown = pricing ? calcPriceBreakdown(pricing) : null;
  const memberPrice = pricing?.member_price ? parseFloat(pricing.member_price) : null;
  const payable = breakdown ? (memberPrice && Number.isFinite(memberPrice) ? memberPrice : breakdown.total) : null;

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back"
            onClick={() => goBack(navigate, backTo)}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>Product details</h2>
            <p>Photos, price and details of this product.</p>
          </div>
          <button type="button" className="products-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell" style={themeStyle}>
        {loading ? (
          <div className="pd-loading">
            <BoxLoader title="Loading product" steps={["Fetching product details…", "Loading product images…", "Preparing details…"]} style={themeStyle} />
          </div>
        ) : null}
        {!loading && error ? <div className="products-error">{error}</div> : null}

        {!loading && !error && product ? (
          <div className="pd-page">
            <div className="pd-gallery">
              {images.length ? (
                <div
                  className={`pd-hero pd-hero--slider${heroDragging ? " dragging" : ""}`}
                  ref={heroRef}
                  tabIndex={0}
                  aria-label="Product photos. Swipe or use arrow keys to browse."
                  onScroll={handleHeroScroll}
                  onPointerDown={handleHeroPointerDown}
                  onPointerMove={handleHeroPointerMove}
                  onPointerUp={handleHeroPointerEnd}
                  onPointerCancel={handleHeroPointerEnd}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft") goToSlide(activeIndex - 1);
                    else if (e.key === "ArrowRight") goToSlide(activeIndex + 1);
                  }}
                >
                  {images.map((img, index) => (
                    <div className="pd-slide" key={img.id}>
                      <img src={img.image_url} alt={`${product.product_name || "Product"} photo ${index + 1}`} draggable={false} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="pd-hero">
                  <ImageIcon size={48} />
                </div>
              )}
              {images.length > 1 ? (
                <div className="pm2-thumbs">
                  {images.map((img, index) => (
                    <button
                      key={img.id}
                      type="button"
                      className={index === activeIndex ? "pm2-mini active" : "pm2-mini"}
                      onClick={() => goToSlide(index)}
                      aria-label={`Photo ${index + 1}`}
                    >
                      <img src={img.image_url} alt="" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="pd-info">
              <div className="pd-title">
                <div className="pd-title-row">
                  <h3>{product.product_name}</h3>
                  <button
                    type="button"
                    className="pm2-btn primary pd-edit"
                    onClick={() =>
                      navigate("/products/create", {
                        state: { editProductId: product.id ?? productId, initialProduct: product, returnTo: location.pathname },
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
                {categoryPath ? <p>{categoryPath}</p> : null}
                {!isVariantProduct ? (
                  <p className="pd-variants-line">
                    Variants ({variantCount}){" "}
                    <button
                      type="button"
                      className="pd-variants-link"
                      onClick={() => navigate(`/products/${encodeURIComponent(product.id ?? productId)}/variants`, { state: { productId: product.id ?? productId, returnTo: location.pathname } })}
                      disabled={!permissions.can_edit}
                    >
                      Manage variants
                    </button>
                  </p>
                ) : null}
                <span className={isActive ? "pm2-status on" : "pm2-status"}>
                  <i aria-hidden="true" />
                  {isActive ? "Active" : product.status || "Inactive"}
                </span>
              </div>

              {breakdown ? (
                <div className="pm2-price">
                  <div className="pm2-price-row">
                    <span>MRP</span>
                    <strong>Rs {breakdown.mrp.toFixed(2)}</strong>
                  </div>
                  {breakdown.discAmt > 0 ? (
                    <div className="pm2-price-row deduction">
                      <span>Discount ({pricing.discount_pct}%)</span>
                      <strong>− Rs {breakdown.discAmt.toFixed(2)}</strong>
                    </div>
                  ) : null}
                  {breakdown.transport > 0 ? (
                    <div className="pm2-price-row">
                      <span>Transport</span>
                      <strong>+ Rs {breakdown.transport.toFixed(2)}</strong>
                    </div>
                  ) : null}
                  <div className="pm2-price-row">
                    <span>GST ({pricing.gst_pct}%)</span>
                    <strong>+ Rs {breakdown.gstAmt.toFixed(2)}</strong>
                  </div>
                  <div className="pm2-price-total">
                    <span>Customer pays</span>
                    <strong>Rs {payable.toFixed(2)}</strong>
                  </div>
                </div>
              ) : null}

              <div className="pm2-grid">
                <div>
                  <span>Type</span>
                  <strong>
                    {product.product_type ? String(product.product_type).charAt(0).toUpperCase() + String(product.product_type).slice(1) : "Not set"}
                  </strong>
                </div>
                <div>
                  <span>Code</span>
                  <strong className={product.code ? "" : "muted"}>{product.code || "Not set"}</strong>
                </div>
                <div>
                  <span>Alias name</span>
                  <strong className={product.alias_name ? "" : "muted"}>{product.alias_name || "Not set"}</strong>
                </div>
                <div>
                  <span>Sort order</span>
                  <strong>{product.sort_order ?? "Not set"}</strong>
                </div>
                {(product.specs || []).map((spec) => (
                  <div key={spec.attribute_id}>
                    <span>{attributeNameById.get(String(spec.attribute_id)) || "Attribute"}</span>
                    <strong>{spec.value}</strong>
                  </div>
                ))}
                {product.subscription ? (
                  <>
                    <div>
                      <span>Duration</span>
                      <strong>{formatSubscriptionDuration(product.subscription)}</strong>
                    </div>
                    <div>
                      <span>Auto renewal</span>
                      <strong>{product.subscription.auto_renewal ? "Yes" : "No"}</strong>
                    </div>
                    {product.subscription.max_renewal_count ? (
                      <div>
                        <span>Max renewals</span>
                        <strong>{product.subscription.max_renewal_count}</strong>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </PageShell>
  );
}

export default ProductDetailPage;
