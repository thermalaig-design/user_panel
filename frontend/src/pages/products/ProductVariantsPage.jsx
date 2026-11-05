import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Image as ImageIcon, Menu, Plus, Save, SlidersHorizontal, Trash2 } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import BoxLoader from "../../components/common/BoxLoader";
import FilterSelect from "../../components/common/FilterSelect";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot } from "../../lib/catalogSnapshotCache";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import VariantsMobile from "./VariantsMobile";
import { appendNewFiles, dropNewFile, getRowImages, newImageOrders, useFileUrls } from "./variantRowImages";
import "./ProductsPage.css";
import "./ProductVariantsPage.css";

const GST_OPTIONS = ["0", "5", "12", "18", "28"].map((value) => ({ value, label: `${value}%` }));
// Name, Image, Price and GST are always shown (plus Product code when the base
// product has one); every other column comes from the parent product's specifications.
const BASE_FIXED_COLUMNS = ["Name", "Image", "Price", "GST"];
const CODE_COLUMN = "Product code";
const AUTOSAVE_DELAY_MS = 500;

function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

function readDraft(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeDraft(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function calcPayable({ mrp, gst, discountPct, transportFee }) {
  const price = parseFloat(mrp) || 0;
  const disc = parseFloat(discountPct) || 0;
  const transport = parseFloat(transportFee) || 0;
  const gstPct = parseFloat(gst) || 0;
  const afterDisc = Math.round((price - (price * disc) / 100) * 100) / 100;
  const gstAmt = Math.round((((afterDisc + transport) * gstPct) / 100) * 100) / 100;
  return { mrp: price, gstAmt, total: Math.round((afterDisc + transport + gstAmt) * 100) / 100 };
}

function formatMoney(value) {
  return Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatAgo(savedAt, now) {
  if (!savedAt) return "Draft not saved yet";
  const seconds = Math.max(0, Math.round((now - savedAt) / 1000));
  if (seconds < 10) return "Draft auto-saved · just now";
  if (seconds < 60) return `Draft auto-saved · ${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Draft auto-saved · ${minutes}m ago`;
  return `Draft auto-saved · ${Math.round(minutes / 60)}h ago`;
}

function newKey() {
  return `temp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // same per-file limit the product image upload enforces
const text = (value) => (value == null ? "" : String(value));
const rowKeyOf = (row) => row.variant_id || row.tempId;

function emptyPricing(parentPricing) {
  return {
    id: null,
    mrp: text(parentPricing?.mrp),
    discount_pct: text(parentPricing?.discount_pct) || "0",
    transport_fee: text(parentPricing?.transport_fee) || "0",
    gst_pct: text(parentPricing?.gst_pct) || "18",
    member_price: text(parentPricing?.member_price) || "0",
    billing_type: parentPricing?.billing_type || "one_time",
    status: "active",
    platform_fee: null,
  };
}

// Builds a table row from a saved variant (GET /products/:id/variants, or an
// entry of the bulk-save response). Accepts the alternate key names the RPC may use.
function rowFromServer(variant) {
  const specs = {};
  const specIds = {};
  for (const spec of variant.specs ?? variant.attribute_values ?? []) {
    const attrId = String(spec.attribute_id);
    specs[attrId] = specs[attrId] ? `${specs[attrId]}, ${text(spec.value)}` : text(spec.value);
    if (!specIds[attrId]) specIds[attrId] = spec.id ?? null;
  }
  const price = variant.pricing ?? variant.price ?? variant.prices?.[0] ?? null;
  const variantId = variant.variant_id ?? variant.id;
  return {
    key: String(variantId),
    variant_id: variantId,
    tempId: null,
    product_name: text(variant.product_name),
    product_code: text(variant.product_code),
    status: variant.status || "active",
    sort_order: variant.sort_order ?? 0,
    specs,
    specIds,
    pricing: {
      id: price?.id ?? null,
      mrp: text(price?.mrp),
      discount_pct: text(price?.discount_pct) || "0",
      transport_fee: text(price?.transport_fee) || "0",
      gst_pct: text(price?.gst_pct) || "18",
      member_price: text(price?.member_price) || "0",
      billing_type: price?.billing_type || "one_time",
      status: price?.status || "active",
      platform_fee: price?.platform_fee ?? null,
    },
    existingImages: (variant.images ?? [])
      .filter((image) => image?.status !== "inactive")
      .map((image) => ({
        id: image.id,
        image_url: image.image_url,
        sort_order: image.sort_order ?? 0,
        size: image.size ?? null,
        status: "active",
      })),
    inheritedImages: [],
    newImageFiles: [],
    newImageOrders: [],
    removedImageIds: [],
    dirty: false,
  };
}

// Drafts written before variants were saved to the server used flat fields.
function normalizeDraftRow(draft, parentPricing) {
  if (!draft || typeof draft !== "object") return null;
  const legacy = draft.product_name === undefined;
  const tempId = draft.tempId || (draft.variant_id ? null : draft.key || newKey());
  return {
    existingImages: [],
    inheritedImages: [],
    removedImageIds: [],
    specIds: {},
    status: "active",
    sort_order: 0,
    variant_id: null,
    ...draft,
    key: draft.variant_id ? String(draft.variant_id) : tempId,
    tempId,
    product_name: legacy ? text(draft.name) : draft.product_name,
    product_code: legacy ? text(draft.sku) : draft.product_code,
    specs: draft.specs || {},
    pricing: legacy ? { ...emptyPricing(parentPricing), mrp: text(draft.mrp), gst_pct: text(draft.gst) || "18" } : draft.pricing,
    newImageFiles: [],
    newImageOrders: [],
    dirty: true,
  };
}

function parseMoney(value) {
  if (text(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

// Returns { [rowKey]: message } for the dirty rows. Duplicate checks run
// against every row so an edited row can't collide with an untouched one.
function validateRows(rows, specColumns) {
  const errors = {};
  const codeOwner = new Map();
  const comboOwner = new Map();
  const label = (row) => `Variant ${rows.indexOf(row) + 1}`;
  for (const row of rows) {
    const key = rowKeyOf(row);
    const code = text(row.product_code).trim().toLowerCase();
    if (code) {
      if (codeOwner.has(code)) {
        errors[key] ||= `${label(row)}: product code "${row.product_code}" is used by another variant.`;
        errors[codeOwner.get(code)] ||= errors[key];
      } else codeOwner.set(code, key);
    }
    const combo = specColumns
      .map((col) => `${col.id}=${text(row.specs?.[col.id]).trim().toLowerCase()}`)
      .join("|");
    if (specColumns.length > 0) {
      if (comboOwner.has(combo)) {
        errors[key] ||= `${label(row)}: the same specification combination is used by another variant.`;
        errors[comboOwner.get(combo)] ||= errors[key];
      } else comboOwner.set(combo, key);
    }
  }
  for (const row of rows.filter((item) => item.dirty)) {
    const key = rowKeyOf(row);
    if (errors[key]) continue;
    const pricing = row.pricing || {};
    const mrp = parseMoney(pricing.mrp);
    const gst = parseMoney(pricing.gst_pct);
    const member = parseMoney(pricing.member_price);
    if (!text(row.product_name).trim()) errors[key] = `${label(row)}: name is required.`;
    else if (!text(row.product_code).trim()) errors[key] = `${label(row)}: product code is required.`;
    else if (specColumns.some((col) => !text(row.specs?.[col.id]).trim())) {
      const missing = specColumns.find((col) => !text(row.specs?.[col.id]).trim());
      errors[key] = `${label(row)}: ${missing.label} is required.`;
    } else if (mrp === null || Number.isNaN(mrp) || mrp < 0) errors[key] = `${label(row)}: enter a valid price (0 or more).`;
    else if (gst === null || Number.isNaN(gst) || gst < 0) errors[key] = `${label(row)}: enter a valid GST rate.`;
    else if (Number.isNaN(member) || (member !== null && member < 0)) errors[key] = `${label(row)}: member price is not valid.`;
  }
  return errors;
}

function toPayloadRow(row, specColumns) {
  return {
    variant_id: row.variant_id || null,
    tempId: row.tempId,
    product_name: row.product_name,
    product_code: row.product_code,
    status: row.status || "active",
    sort_order: row.sort_order ?? 0,
    specs: specColumns.map((col) => ({
      id: row.specIds?.[col.id] ?? null,
      attribute_id: col.id,
      value: text(row.specs?.[col.id]),
      status: "active",
    })),
    pricing: row.pricing,
    existingImages: row.existingImages,
    inheritedImages: (row.inheritedImages || []).map((image) => ({ source_image_id: image.source_image_id, sort_order: image.sort_order })),
    newImageOrders: newImageOrders(row),
    removedImageIds: row.removedImageIds,
    newImageFiles: row.newImageFiles,
  };
}

function RowThumb({ row }) {
  const images = getRowImages(row);
  const first = images[0];
  const urls = useFileUrls(first?.kind === "new" ? [first.file] : []);
  const extra = images.length - 1;
  const src = first?.kind === "new" ? urls[0] : first?.url;
  return (
    <span className="pv-img">
      {src ? <img src={src} alt="" /> : <ImageIcon size={18} aria-hidden="true" />}
      {extra > 0 ? <span className="pv-img-count">+{extra}</span> : null}
    </span>
  );
}

function ImageManager({ row, onChange, onClose }) {
  const [message, setMessage] = useState("");
  const inputRef = useRef(null);
  const newUrls = useFileUrls(row.newImageFiles);

  const addFiles = (event) => {
    const picked = [...(event.target.files || [])];
    event.target.value = "";
    const accepted = [];
    const rejected = [];
    for (const file of picked) {
      if (!file.type.startsWith("image/")) rejected.push(`${file.name}: not an image`);
      else if (file.size > MAX_IMAGE_BYTES) rejected.push(`${file.name}: larger than 5MB`);
      else accepted.push(file);
    }
    setMessage(rejected.length ? `Skipped ${rejected.join("; ")}.` : "");
    if (accepted.length) onChange(appendNewFiles(row, accepted));
  };
  const removeExisting = (image) =>
    onChange({
      existingImages: row.existingImages.filter((item) => item.id !== image.id),
      removedImageIds: [...row.removedImageIds, image.id],
    });
  const removeInherited = (image) =>
    onChange({ inheritedImages: row.inheritedImages.filter((item) => item.source_image_id !== image.source_image_id) });
  const removeNew = (index) => onChange(dropNewFile(row, index));

  return (
    <div className="pv-modal-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="pv-modal" role="dialog" aria-modal="true" aria-label="Variant images">
        <div className="pv-modal-head">
          <h3>Images · {row.product_name || "New variant"}</h3>
          <button type="button" className="pv-btn" onClick={onClose}>
            Done
          </button>
        </div>
        <div className="pv-modal-grid">
          {row.existingImages.map((image) => (
            <div key={image.id} className="pv-modal-item">
              <img src={image.image_url} alt="" />
              <button type="button" className="pv-trash" onClick={() => removeExisting(image)} aria-label="Remove image">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {(row.inheritedImages || []).map((image) => (
            <div key={image.source_image_id} className="pv-modal-item">
              <img src={image.image_url} alt="" />
              <span className="pv-modal-badge">From base</span>
              <button type="button" className="pv-trash" onClick={() => removeInherited(image)} aria-label="Remove image">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {row.newImageFiles.map((file, index) => (
            <div key={`${file.name}-${index}`} className="pv-modal-item new">
              <img src={newUrls[index]} alt="" />
              <span className="pv-modal-badge">New</span>
              <button type="button" className="pv-trash" onClick={() => removeNew(index)} aria-label="Remove image">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <button type="button" className="pv-modal-add" onClick={() => inputRef.current?.click()}>
            <Plus size={16} aria-hidden="true" />
            Add images
          </button>
        </div>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={addFiles} />
        {message ? <p className="pv-modal-note">{message}</p> : null}
        <p className="pv-modal-note">Image changes are applied when you press Save.</p>
      </div>
    </div>
  );
}

function ProductVariantsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { parentId } = useParams();
  const productId = parentId || location.state?.productId || null;
  const backTo = location.state?.returnTo || "/products/list";
  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--ta": themeColor, "--ta-text": readableTextOn(themeColor) } : undefined;

  const trustId = useMemo(() => getTrustId(readSelectedTrust()), []);
  const draftKey = `productVariantsDraft:${trustId}:${productId}`;

  const [product, setProduct] = useState(null);
  const [attributes, setAttributes] = useState(() => getCachedSnapshot(trustId)?.attributes || []);
  const [loading, setLoading] = useState(Boolean(productId));
  const [error, setError] = useState(productId ? "" : "No product selected. Go back and choose a product.");

  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [rowErrors, setRowErrors] = useState({});
  const [imageRowKey, setImageRowKey] = useState(null);
  const [savedCount, setSavedCount] = useState(0);
  const [savedAt, setSavedAt] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [hiddenCols, setHiddenCols] = useState(() => new Set());
  const [colsOpen, setColsOpen] = useState(false);
  const loadedRef = useRef(false);
  const colsRef = useRef(null);

  useEffect(() => {
    if (!productId) return undefined;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const result = await api.getProductVariants(productId);
        if (!active) return;
        if (!result?.ok) throw new Error(result?.message || "Failed to load product.");
        setProduct(result.parent);
        if (Array.isArray(result.attributes) && result.attributes.length > 0) setAttributes(result.attributes);

        // Saved variants come from the server; unsaved edits / new rows come back from the local draft.
        const serverRows = (result.variants || []).map(rowFromServer);
        const draft = readDraft(draftKey);
        const merged = [...serverRows];
        for (const draftRow of Array.isArray(draft?.rows) ? draft.rows : []) {
          const row = normalizeDraftRow(draftRow, result.parent?.pricing);
          if (!row) continue;
          const at = row.variant_id ? merged.findIndex((item) => String(item.variant_id) === String(row.variant_id)) : -1;
          if (at >= 0) merged[at] = { ...row, existingImages: merged[at].existingImages, removedImageIds: [] };
          else if (!row.variant_id) merged.push(row);
        }
        setRows(merged);
        setSavedAt(draft?.savedAt || null);
        setHiddenCols(new Set(Array.isArray(draft?.hiddenCols) ? draft.hiddenCols : []));
        loadedRef.current = true;
      } catch (e) {
        if (active) setError(e.message || "Failed to load product.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [productId, trustId, draftKey]);

  // Unsaved (dirty) rows are mirrored to a local draft; picked image files can't
  // be serialised, so they have to be re-added after a reload.
  useEffect(() => {
    if (!loadedRef.current) return undefined;
    const timer = setTimeout(() => {
      const stamp = Date.now();
      const draftRows = rows.filter((row) => row.dirty).map(({ newImageFiles, ...row }) => row);
      if (writeDraft(draftKey, { rows: draftRows, hiddenCols: [...hiddenCols], savedAt: stamp })) setSavedAt(stamp);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [rows, hiddenCols, draftKey]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!colsOpen) return undefined;
    const onPointerDown = (event) => {
      if (colsRef.current && !colsRef.current.contains(event.target)) setColsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [colsOpen]);

  const attributeNameById = useMemo(() => {
    const map = new Map();
    for (const attr of attributes) map.set(String(attr.id), attr.attribute_name);
    return map;
  }, [attributes]);

  // One column per attribute on the parent product; a multi-value attribute is joined into one cell.
  const specColumns = useMemo(() => {
    const byAttr = new Map();
    for (const spec of product?.specs || []) {
      const id = String(spec.attribute_id);
      if (!byAttr.has(id)) byAttr.set(id, []);
      if (spec.value != null && String(spec.value).trim() !== "") byAttr.get(id).push(String(spec.value));
    }
    return [...byAttr.entries()].map(([id, values]) => ({
      id,
      label: attributeNameById.get(id) || "Attribute",
      value: values.join(", "),
    }));
  }, [product, attributeNameById]);

  // Every saved variant needs its own product code, so the column is always shown.
  const fixedColumns = [...BASE_FIXED_COLUMNS, CODE_COLUMN];
  const visibleSpecColumns = specColumns.filter((col) => !hiddenCols.has(col.id));
  const totalColumns = fixedColumns.length + specColumns.length;
  const shownColumns = fixedColumns.length + visibleSpecColumns.length;

  const pricing = product?.pricing || {};
  const cover = (product?.images || []).find((img) => img?.image_url && img.status !== "inactive");
  const baseSpecs = useMemo(() => Object.fromEntries(specColumns.map((col) => [col.id, col.value])), [specColumns]);
  const basePay = calcPayable({
    mrp: pricing.mrp,
    gst: pricing.gst_pct,
    discountPct: pricing.discount_pct,
    transportFee: pricing.transport_fee,
  });
  const isActive = String(product?.status || "").toLowerCase() === "active";

  // Cancel leaves without saving; unsaved edits stay in the local draft.
  const handleCancel = () => goBack(navigate, backTo);

  // Back returns to the product's "Add details" (Specifications) step.
  const handleBack = () => {
    if (!productId) {
      goBack(navigate, backTo);
      return;
    }
    navigate("/products/create", {
      replace: true,
      state: { editProductId: productId, initialProduct: product, initialStep: 3, returnTo: backTo },
    });
  };

  // New rows start from the base product's name, price and specs. The product code
  // stays blank: it must be unique per variant.
  // The base product's active images are copied onto every new variant; the user can drop any of them.
  const baseImages = (product?.images || [])
    .filter((img) => img?.image_url && img.status !== "inactive")
    .map((img) => ({ source_image_id: img.id, image_url: img.image_url, sort_order: img.sort_order ?? 0 }));

  const addRow = () => {
    const tempId = newKey();
    setRows((prev) => [
      ...prev,
      {
        key: tempId,
        tempId,
        variant_id: null,
        product_name: product?.product_name || "",
        product_code: "",
        status: "active",
        sort_order: prev.length,
        specs: { ...baseSpecs },
        specIds: {},
        pricing: emptyPricing(product?.pricing),
        existingImages: [],
        inheritedImages: baseImages,
        newImageFiles: [],
        newImageOrders: [],
        removedImageIds: [],
        dirty: true,
      },
    ]);
  };
  const updateRow = (key, patch) =>
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch, dirty: true } : row)));
  const updateRowSpec = (key, attrId, value) =>
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, specs: { ...row.specs, [attrId]: value }, dirty: true } : row)),
    );
  const updateRowPricing = (key, patch) =>
    setRows((prev) => prev.map((row) => (row.key === key ? { ...row, pricing: { ...row.pricing, ...patch }, dirty: true } : row)));
  const removeRow = (key) => setRows((prev) => prev.filter((row) => row.key !== key));

  const dirtyCount = rows.filter((row) => row.dirty).length;
  const imageRow = rows.find((row) => row.key === imageRowKey) || null;

  const handleSave = async () => {
    if (saving) return;
    const dirtyRows = rows.filter((row) => row.dirty);
    if (dirtyRows.length === 0) {
      toast.info("No variant changes to save.", { toastId: "variants-nothing", position: "top-center", autoClose: 2000, theme: "light" });
      return;
    }
    const errors = validateRows(rows, specColumns);
    const invalid = dirtyRows.filter((row) => errors[rowKeyOf(row)]);
    setRowErrors(errors);
    if (invalid.length > 0) {
      setSaveError(errors[rowKeyOf(invalid[0])]);
      return;
    }

    setSaving(true);
    setSaveError("");
    try {
      const result = await api.saveProductVariantsBulk(
        productId,
        dirtyRows.map((row) => toPayloadRow(row, specColumns)),
      );
      if (!result?.ok) throw new Error(result?.message || "Failed to save variants.");

      // Prefer the variants returned by the save; fall back to re-reading them if the
      // response can't be matched to every saved row.
      let savedRows = (Array.isArray(result.variants) ? result.variants : []).map(rowFromServer);
      const matchFor = (row) =>
        savedRows.find((saved) => row.variant_id && String(saved.variant_id) === String(row.variant_id)) ||
        savedRows.find((saved) => saved.product_code.trim().toLowerCase() === row.product_code.trim().toLowerCase());
      if (!dirtyRows.every(matchFor)) {
        const fresh = await api.getProductVariants(productId);
        if (!fresh?.ok) throw new Error("Variants were saved but could not be reloaded. Please refresh the page.");
        savedRows = (fresh.variants || []).map(rowFromServer);
      }
      const dirtyKeys = new Set(dirtyRows.map(rowKeyOf));
      setRows((prev) =>
        prev.map((row) => {
          if (!dirtyKeys.has(rowKeyOf(row))) return row;
          return matchFor(row) || row;
        }),
      );
      setRowErrors({});
      setSavedCount(dirtyRows.length);
    } catch (e) {
      // Rows, picked files and dirty flags stay as they are so the user can retry.
      setSaveError(e.message || "Failed to save variants.");
    } finally {
      setSaving(false);
    }
  };
  const toggleColumn = (id) =>
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const thumb = cover ? <img src={cover.image_url} alt="" /> : <ImageIcon size={18} aria-hidden="true" />;

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={({ openMobileSidebar }) => (
        <div className="module-page-header">
          <button type="button" className="module-page-back products-back-btn" aria-label="Back" onClick={handleBack}>
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>Product variants</h2>
            <p className="pv-header-desc">Add variants of this product. Each one starts with the base product's details.</p>
          </div>
          <button type="button" className="products-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="products-shell pv-shell" style={themeStyle}>
        {loading ? (
          <div className="pd-loading">
            <BoxLoader title="Loading variants" steps={["Fetching product details…", "Reading specifications…", "Preparing variants…"]} style={themeStyle} />
          </div>
        ) : null}
        {!loading && error ? <div className="products-error">{error}</div> : null}

        {!loading && !error && product ? (
          <>
            <div className="pv-card pv-head pv-desktop-only">
              <span className="pv-head-img">{thumb}</span>
              <div className="pv-head-info">
                <div className="pv-head-title">
                  <h3>Product: {product.product_name}</h3>
                  <span className={isActive ? "pv-status on" : "pv-status"}>{isActive ? "Active" : product.status || "Inactive"}</span>
                </div>
                <p>
                  {product.product_type ? String(product.product_type).charAt(0).toUpperCase() + String(product.product_type).slice(1) : "Product"}
                </p>
                <p>
                  Code: <strong>{product.code || "Not set"}</strong> · Variants: <strong>{rows.length}{dirtyCount > 0 ? ` (${dirtyCount} unsaved)` : ""}</strong>
                </p>
              </div>
              <div className="pv-head-pay">
                <span>Customer pays (parent)</span>
                <strong>Rs {formatMoney(basePay.total)}</strong>
              </div>
            </div>

            <div className="pv-card pv-desktop-only">
              <div className="pv-toolbar">
                <div>
                  <h3>Product variants</h3>
                  <p>Name, Image, Price, GST and Product code are fixed. All other columns are generated from the parent product's specifications.</p>
                </div>
                <div className="pv-toolbar-actions">
                  <span className="pv-draft">{formatAgo(savedAt, now)}</span>
                  <div className="pv-cols" ref={colsRef}>
                    <button type="button" className="pv-btn" aria-expanded={colsOpen} onClick={() => setColsOpen((open) => !open)}>
                      <SlidersHorizontal size={14} aria-hidden="true" />
                      Columns ({shownColumns} of {totalColumns})
                    </button>
                    {colsOpen ? (
                      <div className="pv-cols-menu" role="menu">
                        {fixedColumns.map((label) => (
                          <label key={label} className="pv-cols-item fixed">
                            <input type="checkbox" checked disabled />
                            {label}
                          </label>
                        ))}
                        {specColumns.map((col) => (
                          <label key={col.id} className="pv-cols-item">
                            <input type="checkbox" checked={!hiddenCols.has(col.id)} onChange={() => toggleColumn(col.id)} />
                            {col.label}
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <button type="button" className="pv-btn" onClick={handleCancel} disabled={saving}>
                    Cancel
                  </button>
                  <button type="button" className="pv-btn primary" onClick={handleSave} disabled={saving} aria-busy={saving}>
                    <Save size={14} aria-hidden="true" />
                    {saving ? "Saving…" : "Save"}
                  </button>
                </div>
              </div>

              {saveError ? <div className="products-error pv-save-error">{saveError}</div> : null}

              <div className="pv-table-wrap">
                <table className="pv-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Image</th>
                      <th>Price</th>
                      <th>GST</th>
                      <th>{CODE_COLUMN}</th>
                      {visibleSpecColumns.map((col) => (
                        <th key={col.id}>{col.label}</th>
                      ))}
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="pv-base">
                      <td>
                        <strong>{product.product_name}</strong>
                        <span className="pv-chip">Base product</span>
                      </td>
                      <td>
                        <span className="pv-img">{thumb}</span>
                      </td>
                      <td>
                        <span className="pv-price-line">
                          MRP <strong>Rs {formatMoney(basePay.mrp)}</strong>
                        </span>
                        <span className="pv-pays">Rs {formatMoney(basePay.total)}</span>
                      </td>
                      <td>
                        <strong>{pricing.gst_pct != null ? `${pricing.gst_pct}%` : "-"}</strong>
                        <span className="pv-sub">+ Rs {formatMoney(basePay.gstAmt)}</span>
                      </td>
                      <td>{product.code || <span className="pv-muted">-</span>}</td>
                      {visibleSpecColumns.map((col) => (
                        <td key={col.id}>{col.value || <span className="pv-muted">-</span>}</td>
                      ))}
                      <td />
                    </tr>

                    {rows.map((row) => {
                      const pay = calcPayable({
                        mrp: row.pricing.mrp,
                        gst: row.pricing.gst_pct,
                        discountPct: row.pricing.discount_pct,
                        transportFee: row.pricing.transport_fee,
                      });
                      const rowError = rowErrors[rowKeyOf(row)];
                      return (
                        <tr key={row.key} className={rowError ? "pv-row-error" : undefined} title={rowError || undefined}>
                          <td>
                            <input className="pv-input" value={row.product_name} onChange={(e) => updateRow(row.key, { product_name: e.target.value })} aria-label="Variant name" />
                          </td>
                          <td>
                            <button type="button" className="pv-img-btn" onClick={() => setImageRowKey(row.key)} aria-label="Manage variant images">
                              <RowThumb row={row} />
                            </button>
                          </td>
                          <td>
                            <input
                              className="pv-input"
                              type="number"
                              min="0"
                              inputMode="decimal"
                              value={row.pricing.mrp}
                              onChange={(e) => updateRowPricing(row.key, { mrp: e.target.value })}
                              aria-label="Variant price"
                            />
                            <span className="pv-sub">
                              Pays <strong className="pv-pays-inline">Rs {formatMoney(pay.total)}</strong>
                            </span>
                          </td>
                          <td>
                            <FilterSelect value={row.pricing.gst_pct} options={GST_OPTIONS} onChange={(value) => updateRowPricing(row.key, { gst_pct: value })} ariaLabel="GST rate" />
                          </td>
                          <td>
                            <input className="pv-input" value={row.product_code} onChange={(e) => updateRow(row.key, { product_code: e.target.value })} aria-label={CODE_COLUMN} />
                          </td>
                          {visibleSpecColumns.map((col) => (
                            <td key={col.id}>
                              <input
                                className="pv-input"
                                value={row.specs?.[col.id] ?? ""}
                                onChange={(e) => updateRowSpec(row.key, col.id, e.target.value)}
                                aria-label={col.label}
                              />
                            </td>
                          ))}
                          <td>
                            {row.variant_id ? null : (
                              <button type="button" className="pv-trash" onClick={() => removeRow(row.key)} aria-label="Remove variant">
                                <Trash2 size={15} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <button type="button" className="pv-add" onClick={addRow}>
                  <Plus size={14} aria-hidden="true" />
                  Add More
                </button>
              </div>
            </div>
            <VariantsMobile
              product={product}
              rows={rows}
              specColumns={specColumns}
              pricing={pricing}
              basePay={basePay}
              baseCoverUrl={cover?.image_url}
              draftLabel={formatAgo(savedAt, now)}
              dirtyCount={dirtyCount}
              saving={saving}
              saveError={saveError}
              rowErrors={rowErrors}
              gstOptions={GST_OPTIONS}
              maxImageBytes={MAX_IMAGE_BYTES}
              calcPayable={calcPayable}
              formatMoney={formatMoney}
              themeStyle={themeStyle}
              onCancel={handleCancel}
              onAddRow={addRow}
              onRemoveRow={removeRow}
              onUpdateRow={updateRow}
              onSave={handleSave}
            />
            {imageRow ? (
              <ImageManager row={imageRow} onChange={(patch) => updateRow(imageRow.key, patch)} onClose={() => setImageRowKey(null)} />
            ) : null}
            {savedCount > 0 ? (
              <div className="pv-modal-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setSavedCount(0)}>
                <div className="pv-modal pv-success" role="alertdialog" aria-modal="true" aria-labelledby="pv-success-title">
                  <span className="pv-success-icon" aria-hidden="true">
                    <Check size={28} />
                  </span>
                  <h3 id="pv-success-title">Your variants are saved successfully</h3>
                  <p>
                    {savedCount} variant{savedCount === 1 ? "" : "s"} saved.
                  </p>
                  <button type="button" className="pv-success-btn" autoFocus onClick={() => setSavedCount(0)}>
                    OK
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </PageShell>
  );
}

export default ProductVariantsPage;
