import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, ArrowLeft, Check, FolderOpen, Image as ImageIcon, Menu, Minus, Plus, Replace, Save, SlidersHorizontal, Star, Trash2, Upload } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import BoxLoader from "../../components/common/BoxLoader";
import FilterSelect from "../../components/common/FilterSelect";
import { api } from "../../lib/apiClient";
import { getCachedSnapshot, invalidateSnapshotCache, setCachedSnapshot } from "../../lib/catalogSnapshotCache";
import { goBack } from "../../utils/navigation";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import BulkProductUploadMobile from "./BulkProductUploadMobile";
import { REQUIRED_COLUMNS } from "./bulkUploadColumns";
import { clearDraftFiles, loadDraftFiles, saveDraftFiles } from "./bulkDraftFiles";
import { appendNewFiles, applyImageItems, getRowImages } from "./variantRowImages";
import {
  GST_OPTIONS,
  MAX_IMAGE_BYTES,
  calcPayable,
  clearDraft,
  fileSignature,
  formatAgo,
  formatMoney,
  getTrustId,
  newTempId,
  parseMoney,
  readDraft,
  readSelectedTrust,
  text,
  validateImageFiles,
  writeDraft,
} from "./productFormUtils";
import "./ProductsPage.css";
import "./ProductBulkUploadPage.css";

const AUTOSAVE_DELAY_MS = 500;
const MOBILE_QUERY = "(max-width: 767px)";
const ADD_CATEGORY = "__add_category__";
const MAX_BULK_PRODUCTS = 5;
const isAllCategory = (label) => String(label).trim().toLowerCase() === "all";
const isWaitingForImage = (row) => row.imagesPending && row.newImageFiles.length === 0;
const GST_VALUES = new Set(GST_OPTIONS.map((option) => option.value));

// Optional columns map only to fields the Product Create wizard already saves.
const FIELD_COLUMNS = [
  { id: "product_code", label: "Product Code", kind: "text" },
  { id: "alias_name", label: "Alias name", kind: "text" },
  { id: "discount_pct", label: "Discount %", kind: "number", defaultValue: "0" },
  { id: "transport_fee", label: "Transport fee", kind: "number", defaultValue: "0" },
  { id: "member_price", label: "Member price", kind: "number", defaultValue: "" },
];

const PRICING_FIELDS = new Set(["mrp", "gst_pct", "discount_pct", "transport_fee", "member_price"]);
const ATTR_PREFIX = "attr:";
const isAttrCol = (id) => id.startsWith(ATTR_PREFIX);

function getValue(row, id) {
  if (isAttrCol(id)) return text(row.specs?.[id.slice(ATTR_PREFIX.length)]);
  if (PRICING_FIELDS.has(id)) return text(row.pricing?.[id]);
  return text(row[id]);
}

function setValue(row, id, value) {
  if (isAttrCol(id)) return { ...row, specs: { ...row.specs, [id.slice(ATTR_PREFIX.length)]: value }, dirty: true };
  if (PRICING_FIELDS.has(id)) return { ...row, pricing: { ...row.pricing, [id]: value }, dirty: true };
  return { ...row, [id]: value, dirty: true };
}

function createRow(file, defaultCategoryId) {
  const tempId = newTempId();
  return {
    key: tempId,
    tempId,
    product_name: "",
    category_id: defaultCategoryId,
    product_code: "",
    alias_name: "",
    pricing: { mrp: "", gst_pct: "18", discount_pct: "0", transport_fee: "0", member_price: "" },
    specs: {},
    // The three image lists mirror the variants row shape so variantRowImages.js can be reused as is.
    existingImages: [],
    inheritedImages: [],
    newImageFiles: file ? [file] : [],
    newImageOrders: file ? [0] : [],
    removedImageIds: [],
    imagesPending: false,
    dirty: true,
  };
}

// Files can't live in localStorage, so a restored row starts without images.
function rowFromDraft(draft, defaultCategoryId) {
  const base = createRow(null, defaultCategoryId);
  const tempId = draft.tempId || base.tempId;
  return {
    ...base,
    key: tempId,
    tempId,
    product_name: text(draft.product_name),
    category_id: text(draft.category_id) || defaultCategoryId,
    product_code: text(draft.product_code),
    alias_name: text(draft.alias_name),
    pricing: { ...base.pricing, ...(draft.pricing || {}) },
    specs: draft.specs && typeof draft.specs === "object" ? draft.specs : {},
    imagesPending: true,
  };
}

function serializeRow(row) {
  return {
    tempId: row.tempId,
    product_name: row.product_name,
    category_id: row.category_id,
    product_code: row.product_code,
    alias_name: row.alias_name,
    pricing: row.pricing,
    specs: row.specs,
  };
}

// Object URLs are created inside the effect (not useMemo) so a StrictMode remount can't hand out a revoked URL.
function useFileUrl(file) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) {
      setUrl("");
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url;
}

function useIsMobile() {
  const [mobile, setMobile] = useState(() => (typeof window !== "undefined" ? window.matchMedia(MOBILE_QUERY).matches : false));
  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const onChange = (event) => setMobile(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

function FileImg({ file, className }) {
  const url = useFileUrl(file);
  return url ? <img className={className} src={url} alt="" /> : <ImageIcon size={18} aria-hidden="true" />;
}

function RowThumb({ row }) {
  const images = getRowImages(row);
  const extra = images.length - 1;
  return (
    <span className="bpu-img">
      {images[0] ? <FileImg file={images[0].file} /> : <ImageIcon size={18} aria-hidden="true" />}
      {extra > 0 ? <span className="bpu-img-count">+{extra}</span> : null}
    </span>
  );
}

// Desktop image cell: cover thumbnail (opens the manager), a "+" tile that adds more images
// to this same product, and the total image count underneath.
function RowImageCell({ row, onChange, onManage, compact = false }) {
  const inputRef = useRef(null);
  const [note, setNote] = useState("");
  const items = getRowImages(row);

  const addFiles = (event) => {
    const picked = [...(event.target.files || [])];
    event.target.value = "";
    const { accepted, rejected } = validateImageFiles(picked);
    const seen = new Set(items.filter((item) => item.kind === "new").map((item) => fileSignature(item.file)));
    const fresh = accepted.filter((file) => !seen.has(fileSignature(file)));
    const dupes = accepted.length - fresh.length;
    const notes = [];
    if (rejected.length) notes.push(`Skipped ${rejected.join("; ")}.`);
    if (dupes) notes.push(`${dupes} duplicate image${dupes === 1 ? "" : "s"} ignored.`);
    setNote(notes.join(" "));
    if (fresh.length) onChange({ ...appendNewFiles(row, fresh), imagesPending: false });
  };

  return (
    <div className="bpu-imgcell">
      <div className="bpu-imgcell-tiles">
        <button type="button" className="bpu-img-btn" onClick={onManage} aria-label="Manage product images">
          <span className="bpu-img">
            {items[0] ? <FileImg file={items[0].file} /> : <ImageIcon size={18} aria-hidden="true" />}
          </span>
        </button>
        <button type="button" className="bpu-img-add" onClick={() => inputRef.current?.click()} aria-label="Add more images" title="Add more images">
          <Plus size={18} aria-hidden="true" />
        </button>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={addFiles} />
      </div>
      <button type="button" className="bpu-imgcell-count" onClick={onManage}>
        {items.length} {compact ? "photo" : "image"}{items.length === 1 ? "" : "s"}
      </button>
      {note ? <small className="bpu-err">{note}</small> : null}
    </div>
  );
}

function ImageManager({ row, onChange, onClose }) {
  const [message, setMessage] = useState("");
  const addRef = useRef(null);
  const replaceRef = useRef(null);
  const [replaceUid, setReplaceUid] = useState(null);
  const items = getRowImages(row);

  const store = (nextItems) => onChange({ ...applyImageItems(row, nextItems), imagesPending: false });

  const addFiles = (event) => {
    const picked = [...(event.target.files || [])];
    event.target.value = "";
    const { accepted, rejected } = validateImageFiles(picked);
    const seen = new Set(items.filter((item) => item.kind === "new").map((item) => fileSignature(item.file)));
    const fresh = accepted.filter((file) => !seen.has(fileSignature(file)));
    const dupes = accepted.length - fresh.length;
    const notes = [];
    if (rejected.length) notes.push(`Skipped ${rejected.join("; ")}.`);
    if (dupes) notes.push(`${dupes} duplicate image${dupes === 1 ? "" : "s"} ignored.`);
    setMessage(notes.join(" "));
    if (fresh.length) onChange({ ...appendNewFiles(row, fresh), imagesPending: false });
  };

  const replaceFile = (event) => {
    const [file] = [...(event.target.files || [])];
    event.target.value = "";
    const uid = replaceUid;
    setReplaceUid(null);
    if (!file || !uid) return;
    const { accepted, rejected } = validateImageFiles([file]);
    if (!accepted.length) {
      setMessage(`Skipped ${rejected.join("; ")}.`);
      return;
    }
    setMessage("");
    store(items.map((item) => (item.uid === uid ? { kind: "new", uid: `n-${Date.now()}`, file: accepted[0] } : item)));
  };

  const makeCover = (uid) => {
    const picked = items.find((item) => item.uid === uid);
    if (picked && items[0]?.uid !== uid) store([picked, ...items.filter((item) => item.uid !== uid)]);
  };

  return createPortal(
    <div className="bpu-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="bpu-modal" role="dialog" aria-modal="true" aria-label="Product images">
        <div className="bpu-modal-head">
          <h3>Images · {row.product_name || "New product"}</h3>
          <button type="button" className="bpu-btn" onClick={onClose}>
            Done
          </button>
        </div>
        <div className="bpu-modal-grid">
          {items.map((item, position) => (
            <div key={item.uid} className="bpu-modal-item">
              <FileImg file={item.file} />
              {position === 0 ? <span className="bpu-modal-badge">Primary</span> : null}
              <div className="bpu-modal-tools">
                {position !== 0 ? (
                  <button type="button" onClick={() => makeCover(item.uid)} aria-label="Make primary image" title="Make primary">
                    <Star size={14} />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setReplaceUid(item.uid);
                    replaceRef.current?.click();
                  }}
                  aria-label="Replace image"
                  title="Replace"
                >
                  <Replace size={14} />
                </button>
                <button type="button" onClick={() => store(items.filter((entry) => entry.uid !== item.uid))} aria-label="Remove image" title="Remove">
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          <button type="button" className="bpu-modal-add" onClick={() => addRef.current?.click()}>
            <Plus size={16} aria-hidden="true" />
            Add images
          </button>
        </div>
        <input ref={addRef} type="file" accept="image/*" multiple hidden onChange={addFiles} />
        <input ref={replaceRef} type="file" accept="image/*" hidden onChange={replaceFile} />
        {message ? <p className="bpu-note">{message}</p> : null}
        <p className="bpu-note">The first image is the product's primary image. Images are uploaded when you press Save Products.</p>
      </div>
    </div>,
    document.body,
  );
}

function DiscardModal({ onConfirm, onClose }) {
  return createPortal(
    <div className="bpu-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="bpu-modal bpu-confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="bpu-discard-title">
        <h3 id="bpu-discard-title">Discard all products?</h3>
        <p>All products and the saved draft will be removed. This cannot be undone.</p>
        <div className="bpu-confirm-actions">
          <button type="button" className="bpu-btn" onClick={onClose} autoFocus>
            Cancel
          </button>
          <button type="button" className="bpu-btn danger" onClick={onConfirm}>
            <Trash2 size={14} aria-hidden="true" />
            Discard
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function CategoryModal({ options, existing, onCreate, onClose }) {
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a category name.");
      return;
    }
    const duplicate = existing.some(
      (cat) => (cat.parent_id == null ? "" : String(cat.parent_id)) === parentId && String(cat.name).trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      setError("This category already exists under the selected parent.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onCreate(trimmed, parentId || null);
    } catch (e) {
      setError(e.message || "Failed to add category.");
      setBusy(false);
    }
  };

  return createPortal(
    <div className="bpu-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <form className="bpu-modal bpu-cat-modal" role="dialog" aria-modal="true" aria-label="Add category" onSubmit={submit}>
        <div className="bpu-modal-head">
          <h3>Add category</h3>
        </div>
        <label className="bpu-mfield">
          <span>Category name *</span>
          <input className="bpu-input" value={name} autoFocus maxLength={100} onChange={(event) => setName(event.target.value)} aria-invalid={error ? "true" : undefined} />
        </label>
        <div className="bpu-mfield">
          <span>Parent category</span>
          <FilterSelect
            value={parentId}
            options={[{ value: "", label: "None (top-level)" }, ...options.filter((option) => option.value && option.value !== ADD_CATEGORY)]}
            searchable
            ariaLabel="Parent category"
            onChange={setParentId}
          />
        </div>
        {error ? <small className="bpu-err">{error}</small> : null}
        <div className="bpu-success-actions">
          <button type="button" className="bpu-btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="bpu-btn primary" disabled={busy} aria-busy={busy}>
            {busy ? "Creating…" : "Create category"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

// Returns { [tempId]: { [fieldId | "image"]: message } } for rows that fail validation.
function validateRows(rows, { optionalIds, attrById, isRelevant }) {
  const errors = {};
  const codeOwners = new Map();
  const numberCheck = (value, { max } = {}) => {
    const number = parseMoney(value);
    if (number === null) return "";
    if (Number.isNaN(number) || number < 0) return "Enter a valid number (0 or more)";
    if (max != null && number > max) return `Must be ${max} or less`;
    return "";
  };
  const useCode = optionalIds.includes("product_code");

  rows.forEach((row) => {
    const e = {};
    if (!text(row.product_name).trim()) e.product_name = "Product name is required";
    if (!row.category_id) e.category_id = "Select a category";

    const mrp = parseMoney(row.pricing.mrp);
    if (mrp === null) e.mrp = "MRP is required";
    else if (Number.isNaN(mrp) || mrp < 0) e.mrp = "Enter a valid MRP (0 or more)";

    const gst = parseMoney(row.pricing.gst_pct);
    if (gst === null) e.gst_pct = "GST is required";
    else if (!GST_VALUES.has(String(gst))) e.gst_pct = "Select a valid GST rate";

    if (optionalIds.includes("discount_pct")) {
      const message = numberCheck(row.pricing.discount_pct, { max: 100 });
      if (message) e.discount_pct = message;
    }
    if (optionalIds.includes("transport_fee")) {
      const message = numberCheck(row.pricing.transport_fee);
      if (message) e.transport_fee = message;
    }
    if (optionalIds.includes("member_price")) {
      const message = numberCheck(row.pricing.member_price);
      if (message) e.member_price = message;
    }

    const images = getRowImages(row);
    if (images.length === 0) e.image = row.imagesPending ? "Re-select this product's image" : "Add at least one image";
    else if (images.some((item) => !item.file.type.startsWith("image/"))) e.image = "Unsupported image type";
    else if (images.some((item) => item.file.size > MAX_IMAGE_BYTES)) e.image = "Image is larger than 5MB";

    if (useCode) {
      const code = text(row.product_code).trim().toLowerCase();
      if (code) {
        if (codeOwners.has(code)) {
          const owner = codeOwners.get(code);
          e.product_code = "Product code is used by another product in this batch";
          errors[owner] = { ...(errors[owner] || {}), product_code: e.product_code };
        } else codeOwners.set(code, row.tempId);
      }
    }

    for (const id of optionalIds.filter(isAttrCol)) {
      const attr = attrById.get(id.slice(ATTR_PREFIX.length));
      if (attr && isRelevant(attr, row) && text(row.specs?.[attr.id]).length > 255) e[id] = "Value is too long";
    }

    if (Object.keys(e).length) errors[row.tempId] = { ...(errors[row.tempId] || {}), ...e };
  });
  return errors;
}

function ProductBulkUploadPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = location.state?.returnTo || "/products/list";
  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--ta": themeColor, "--ta-text": readableTextOn(themeColor) } : undefined;
  const isMobile = useIsMobile();

  const trustId = useMemo(() => getTrustId(readSelectedTrust()), []);
  const draftKey = `bulkProductUploadDraft:${trustId}`;

  const [snapshot, setSnapshot] = useState(() => getCachedSnapshot(trustId));
  const [loading, setLoading] = useState(() => Boolean(trustId) && !getCachedSnapshot(trustId));
  const [loadError, setLoadError] = useState(trustId ? "" : "No trust selected. Go back and select a trust.");

  const [rows, setRows] = useState([]);
  const [optionalIds, setOptionalIds] = useState([]);
  const [pendingDraft, setPendingDraft] = useState(() => {
    const draft = readDraft(draftKey);
    return draft && draft.trustId === trustId && Array.isArray(draft.rows) && draft.rows.length > 0 ? draft : null;
  });
  const [restoredNote, setRestoredNote] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [pickNote, setPickNote] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [serverRowErrors, setServerRowErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const [imageRowId, setImageRowId] = useState(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const [apply, setApply] = useState({ field: "gst_pct", value: "18", confirm: null });

  const [categoryModal, setCategoryModal] = useState(null); // { rowId } | { applyAll: true }
  const allPromiseRef = useRef(null);
  const savingRef = useRef(false);
  const savedFilesSigRef = useRef("");
  const draftEnabledRef = useRef(true);
  const filesRef = useRef(null);
  const folderRef = useRef(null);
  const colsRef = useRef(null);
  const canPickFolder = useMemo(() => typeof document !== "undefined" && "webkitdirectory" in document.createElement("input"), []);

  useEffect(() => {
    if (!trustId || getCachedSnapshot(trustId)) return undefined;
    let active = true;
    api
      .getCatalogSnapshot(trustId)
      .then((result) => {
        if (!active) return;
        setCachedSnapshot(trustId, result);
        setSnapshot(result);
      })
      .catch((e) => active && setLoadError(e.message || "Failed to load categories."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [trustId]);

  // ---- catalog metadata -------------------------------------------------
  const categories = useMemo(() => (snapshot?.categories || []).filter((cat) => String(cat.status || "active").toLowerCase() !== "inactive"), [snapshot]);
  const categoryById = useMemo(() => new Map((snapshot?.categories || []).map((cat) => [String(cat.id), cat])), [snapshot]);
  const categoryPath = useMemo(() => {
    const cache = new Map();
    const build = (id, seen = new Set()) => {
      const key = String(id);
      if (cache.has(key)) return cache.get(key);
      const node = categoryById.get(key);
      if (!node || seen.has(key)) return "";
      seen.add(key);
      const parent = node.parent_id ? build(node.parent_id, seen) : "";
      const path = parent ? `${parent} › ${node.name}` : node.name;
      cache.set(key, path);
      return path;
    };
    categoryById.forEach((_, id) => build(id));
    return cache;
  }, [categoryById]);
  const rootOf = useCallback(
    (id) => {
      let key = String(id);
      const seen = new Set();
      while (categoryById.get(key)?.parent_id && !seen.has(key)) {
        seen.add(key);
        key = String(categoryById.get(key).parent_id);
      }
      return key;
    },
    [categoryById],
  );
  const categoryOptions = useMemo(
    () => [
      { value: ADD_CATEGORY, label: "+ Add category", className: "bpu-add-option" },
      ...categories
        .map((cat) => {
          const label = categoryPath.get(String(cat.id)) || cat.name;
          // The top-level "All" category is the default every product starts with.
          const isDefault = !cat.parent_id && isAllCategory(label);
          return { value: String(cat.id), label: isDefault ? `${label} (default)` : label, isDefault };
        })
        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.label.localeCompare(b.label)),
    ],
    [categories, categoryPath],
  );
  // The wizard falls back to the trust's top-level "All" category; use it as the starting value when it exists.
  const defaultCategoryId = useMemo(() => {
    const all = categories.find((cat) => !cat.parent_id && String(cat.name).trim().toLowerCase() === "all");
    return all ? String(all.id) : "";
  }, [categories]);

  const attributes = useMemo(() => (snapshot?.attributes || []).filter((attr) => String(attr.status || "active").toLowerCase() !== "inactive"), [snapshot]);
  const attrById = useMemo(() => new Map(attributes.map((attr) => [String(attr.id), { ...attr, id: String(attr.id) }])), [attributes]);
  // An attribute belongs to a category tree; a product can use it when its category is in that tree.
  const isRelevant = useCallback((attr, row) => Boolean(row.category_id) && rootOf(attr.category_id) === rootOf(row.category_id), [rootOf]);

  // Attributes of the categories currently picked in the batch, same-name rows within one tree collapsed.
  const attributeCandidates = useMemo(() => {
    const pickedIds = new Set(rows.map((row) => String(row.category_id)).filter(Boolean));
    const pickedRoots = new Set([...pickedIds].map(rootOf));
    const byKey = new Map();
    for (const attr of attrById.values()) {
      const root = rootOf(attr.category_id);
      if (!pickedRoots.has(root)) continue;
      const key = `${root}|${text(attr.attribute_name).trim().toLowerCase()}`;
      const existing = byKey.get(key);
      if (!existing || (pickedIds.has(String(attr.category_id)) && !pickedIds.has(String(existing.category_id)))) byKey.set(key, attr);
    }
    const list = [...byKey.values()];
    const nameCount = new Map();
    list.forEach((attr) => nameCount.set(attr.attribute_name, (nameCount.get(attr.attribute_name) || 0) + 1));
    return list
      .map((attr) => ({
        id: `${ATTR_PREFIX}${attr.id}`,
        label: nameCount.get(attr.attribute_name) > 1 ? `${attr.attribute_name} (${categoryById.get(rootOf(attr.category_id))?.name || "category"})` : attr.attribute_name,
        kind: "text",
        isAttr: true,
        direct: pickedIds.has(String(attr.category_id)),
      }))
      .sort((a, b) => Number(b.direct) - Number(a.direct) || a.label.localeCompare(b.label));
  }, [rows, attrById, rootOf, categoryById]);

  const optionalColumns = useMemo(
    () =>
      optionalIds
        .map((id) => {
          if (isAttrCol(id)) {
            const attr = attrById.get(id.slice(ATTR_PREFIX.length));
            return attr ? { id, label: attr.attribute_name, kind: "text", isAttr: true } : null;
          }
          return FIELD_COLUMNS.find((col) => col.id === id) || null;
        })
        .filter(Boolean),
    [optionalIds, attrById],
  );
  const optionalColumnIds = useMemo(() => optionalColumns.map((col) => col.id), [optionalColumns]);
  const columns = useMemo(() => [...REQUIRED_COLUMNS, ...optionalColumns], [optionalColumns]);

  // ---- validation ----------------------------------------------------------
  const errors = useMemo(
    () => (showErrors ? validateRows(rows, { optionalIds: optionalColumnIds, attrById, isRelevant }) : {}),
    [showErrors, rows, optionalColumnIds, attrById, isRelevant],
  );
  const invalidCount = Object.keys(errors).length;

  // ---- draft ----------------------------------------------------------------
  const discardDraftStorage = useCallback(() => {
    clearDraft(draftKey);
    clearDraftFiles(draftKey);
    savedFilesSigRef.current = "";
  }, [draftKey]);

  const buildDraft = useCallback(
    () => ({ trustId, rows: rows.map(serializeRow), optionalIds, savedAt: Date.now() }),
    [trustId, rows, optionalIds],
  );

  useEffect(() => {
    if (!draftEnabledRef.current || pendingDraft || !trustId) return undefined;
    // Removing the last product leaves nothing worth resuming.
    if (rows.length === 0) {
      discardDraftStorage();
      return undefined;
    }
    const timer = setTimeout(() => {
      if (!draftEnabledRef.current) return;
      const draft = buildDraft();
      if (writeDraft(draftKey, draft)) setSavedAt(draft.savedAt);
      // Image files go to IndexedDB, and only when the set of files actually changed.
      const filesByTempId = {};
      for (const row of rows) filesByTempId[row.tempId] = getRowImages(row).map((item) => item.file);
      const signature = rows.map((row) => `${row.tempId}:${filesByTempId[row.tempId].map(fileSignature).join(",")}`).join("|");
      if (signature !== savedFilesSigRef.current) {
        savedFilesSigRef.current = signature;
        saveDraftFiles(draftKey, filesByTempId).then((ok) => {
          if (!ok && savedFilesSigRef.current === signature) savedFilesSigRef.current = "";
        });
      }
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [rows, optionalIds, pendingDraft, draftKey, trustId, buildDraft, discardDraftStorage]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!colsOpen) return undefined;
    const onPointerDown = (event) => {
      const inside = (colsRef.current && colsRef.current.contains(event.target)) || event.target.closest?.("[data-cols-zone]");
      if (!inside) setColsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [colsOpen]);

  const resumeDraft = async () => {
    if (!pendingDraft) return;
    const storedFiles = await loadDraftFiles(draftKey);
    const startCategoryId = await ensureAllCategory();
    const restored = pendingDraft.rows.map((draftRow) => {
      const row = rowFromDraft(draftRow, startCategoryId);
      const files = Array.isArray(storedFiles[row.tempId]) ? storedFiles[row.tempId].filter((file) => file instanceof Blob) : [];
      // Only rows whose image couldn't be recovered keep waiting for one.
      return files.length ? { ...row, ...appendNewFiles(row, files), imagesPending: false } : row;
    });
    setRows(restored);
    setOptionalIds(Array.isArray(pendingDraft.optionalIds) ? pendingDraft.optionalIds : []);
    setSavedAt(pendingDraft.savedAt || null);
    setRestoredNote(true);
    setPendingDraft(null);
  };
  const startFresh = () => {
    discardDraftStorage();
    setPendingDraft(null);
    setSavedAt(null);
  };

  // Attribute columns restored from a draft that no longer exist in the catalog are dropped.
  useEffect(() => {
    if (!snapshot) return;
    setOptionalIds((prev) => {
      const next = prev.filter((id) => !isAttrCol(id) || attrById.has(id.slice(ATTR_PREFIX.length)));
      return next.length === prev.length ? prev : next;
    });
  }, [snapshot, attrById]);

  // "Select category" is only listed for a product that has no category yet.
  const categoryOptionsFor = (value) => (value ? categoryOptions : [{ value: "", label: "Select category" }, ...categoryOptions]);

  // Same calls the Product Create wizard makes: a root category also gets its slider + cards display entries.
  const createCategory = async (name, parentId) => {
    const result = await api.createCategory({ name, parentId, trustId, imageFile: null });
    if (!result?.ok) throw new Error(result?.message || "Failed to add category.");
    if (!parentId) {
      try {
        for (const type of ["slider", "cards"]) {
          const display = await api.createAppDisplayItem({ category_id: result.id, display_type: type, order: 1, display_name: name });
          if (!display?.ok && !display?.item) throw new Error(display?.message || "Display setting failed to save.");
        }
      } catch {
        setPickNote(`Category "${name}" was created, but its app display setting failed to save.`);
      }
    }
    invalidateSnapshotCache(trustId);
    setSnapshot((prev) => ({ ...(prev || {}), categories: [...(prev?.categories || []), { id: result.id, name, parent_id: parentId, status: "active" }] }));
    return String(result.id);
  };
  // Every product starts under the root "All" category; create it once if this trust doesn't have one yet.
  const ensureAllCategory = () => {
    if (defaultCategoryId) return Promise.resolve(defaultCategoryId);
    if (!allPromiseRef.current) {
      allPromiseRef.current = createCategory("All", null).catch((e) => {
        allPromiseRef.current = null;
        setPickNote(`Could not create the default "All" category: ${e.message}. Pick a category for each product.`);
        return "";
      });
    }
    return allPromiseRef.current;
  };
  const handleCategoryChange = (target, value) => {
    if (value === ADD_CATEGORY) setCategoryModal(target);
    else if (target.applyAll) setApply((prev) => ({ ...prev, value, confirm: null }));
    else changeField(target.rowId, "category_id", value);
  };
  const handleCategoryCreated = async (name, parentId) => {
    const id = await createCategory(name, parentId);
    if (categoryModal?.applyAll) setApply((prev) => ({ ...prev, value: id, confirm: null }));
    else if (categoryModal?.rowId) changeField(categoryModal.rowId, "category_id", id);
    setCategoryModal(null);
  };

  // ---- row actions -----------------------------------------------------------
  const patchRow = useCallback((tempId, patch) => {
    setRows((prev) => prev.map((row) => (row.tempId === tempId ? { ...row, ...(typeof patch === "function" ? patch(row) : patch), dirty: true } : row)));
    setServerRowErrors((prev) => (prev[tempId] ? { ...prev, [tempId]: undefined } : prev));
  }, []);
  const changeField = useCallback(
    (tempId, id, value) => {
      setRows((prev) => prev.map((row) => (row.tempId === tempId ? setValue(row, id, value) : row)));
      setServerRowErrors((prev) => (prev[tempId] ? { ...prev, [tempId]: undefined } : prev));
    },
    [],
  );
  const removeRow = (tempId) => setRows((prev) => prev.filter((row) => row.tempId !== tempId));

  const ingestFiles = async (picked, fromFolder) => {
    if (picked.length === 0) return;
    // A folder pick includes non-image files by nature; ignore those quietly instead of listing each one.
    const candidates = fromFolder ? picked.filter((file) => file.type.startsWith("image/")) : picked;
    const { accepted, rejected } = validateImageFiles(candidates);
    const seen = new Set(rows.flatMap((row) => row.newImageFiles.map(fileSignature)));
    const fresh = [];
    let dupes = 0;
    for (const file of accepted) {
      const signature = fileSignature(file);
      if (seen.has(signature)) dupes += 1;
      else {
        seen.add(signature);
        fresh.push(file);
      }
    }
    // Rows restored from a draft that are waiting for an image don't add to the product count.
    const capacity = Math.max(0, MAX_BULK_PRODUCTS - rows.length + rows.filter(isWaitingForImage).length);
    const overLimit = Math.max(0, fresh.length - capacity);
    fresh.length = Math.min(fresh.length, capacity);
    const notes = [];
    if (rejected.length) notes.push(`Skipped ${rejected.join("; ")}.`);
    if (dupes) notes.push(`${dupes} duplicate image${dupes === 1 ? "" : "s"} ignored.`);
    if (fromFolder && candidates.length === 0) notes.push("No images found in that folder.");
    if (overLimit) notes.push(`You can upload at most ${MAX_BULK_PRODUCTS} products at a time - ${overLimit} image${overLimit === 1 ? " was" : "s were"} not added.`);
    setPickNote(notes.join(" "));
    if (fresh.length === 0) return;
    const startCategoryId = await ensureAllCategory();

    setRows((prev) => {
      // Rows restored from a draft are waiting for their image; hand them the first images, in order.
      const next = [...prev];
      let used = 0;
      for (let i = 0; i < next.length && used < fresh.length; i += 1) {
        if (next[i].imagesPending && next[i].newImageFiles.length === 0) {
          next[i] = { ...next[i], ...appendNewFiles(next[i], [fresh[used]]), imagesPending: false, dirty: true };
          used += 1;
        }
      }
      const room = Math.max(0, MAX_BULK_PRODUCTS - next.length);
      return [...next, ...fresh.slice(used, used + room).map((file) => createRow(file, startCategoryId))];
    });
  };
  const onFilesPicked = (fromFolder) => (event) => {
    const picked = [...(event.target.files || [])];
    event.target.value = "";
    ingestFiles(picked, fromFolder);
  };
  const isFull = rows.length >= MAX_BULK_PRODUCTS && !rows.some(isWaitingForImage);
  const guardFull = (open) => () => {
    if (!isFull) open();
  };
  const openImagePicker = guardFull(() => filesRef.current?.click());
  const openFolderPicker = guardFull(() => folderRef.current?.click());
  // A blank row: the user fills it in and adds its image(s) with the "+" tile.
  const addBlankRow = guardFull(() => {
    setPickNote("");
    setRows((prev) => (prev.length >= MAX_BULK_PRODUCTS ? prev : [...prev, createRow(null, defaultCategoryId)]));
  });

  // ---- apply to all -----------------------------------------------------------
  const applyFields = useMemo(
    () => [
      { id: "gst_pct", label: "GST", kind: "gst", defaultValue: "18" },
      { id: "category_id", label: "Category", kind: "category", defaultValue: defaultCategoryId },
      ...FIELD_COLUMNS.filter((col) => col.kind === "number" && col.id !== "member_price"),
      ...attributeCandidates,
      ...optionalColumns.filter((col) => col.isAttr && !attributeCandidates.some((cand) => cand.id === col.id)),
    ],
    [optionalColumns, attributeCandidates, defaultCategoryId],
  );
  const applyField = applyFields.find((field) => field.id === apply.field) || applyFields[0];
  // If the chosen attribute column was removed, fall back to GST.
  useEffect(() => {
    if (!applyFields.some((field) => field.id === apply.field)) setApply({ field: "gst_pct", value: "18", confirm: null });
  }, [applyFields, apply.field]);

  const targetsFor = (field) =>
    rows.filter((row) => {
      if (!isAttrCol(field.id)) return true;
      const attr = attrById.get(field.id.slice(ATTR_PREFIX.length));
      return attr && isRelevant(attr, row);
    });
  const hasUserValue = (row, field) => {
    const current = getValue(row, field.id);
    return current !== "" && current !== text(field.defaultValue);
  };

  const runApply = (mode) => {
    const field = applyField;
    const value = apply.value;
    const targets = new Set(targetsFor(field).map((row) => row.tempId));
    // Applying to a column that is not in the table yet adds that column first.
    if (field.kind !== "gst" && field.kind !== "category") setOptionalIds((prev) => (prev.includes(field.id) ? prev : [...prev, field.id]));
    setRows((prev) =>
      prev.map((row) => {
        if (!targets.has(row.tempId)) return row;
        if (mode === "empty" && hasUserValue(row, field)) return row;
        return setValue(row, field.id, value);
      }),
    );
    setApply((prev) => ({ ...prev, confirm: null }));
  };
  const handleApply = () => {
    if (rows.length === 0) return;
    const overwritten = targetsFor(applyField).filter((row) => hasUserValue(row, applyField) && getValue(row, applyField.id) !== apply.value);
    if (overwritten.length > 0) setApply((prev) => ({ ...prev, confirm: { count: overwritten.length } }));
    else runApply("all");
  };
  const changeApplyField = (id) => {
    const field = applyFields.find((item) => item.id === id);
    setApply({ field: id, value: text(field?.defaultValue), confirm: null });
  };

  // ---- columns ----------------------------------------------------------------
  const toggleOptional = (id) => setOptionalIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));

  // ---- save -------------------------------------------------------------------
  const focusFirstInvalid = (tempId) => {
    requestAnimationFrame(() => {
      const card = [...document.querySelectorAll(`[data-row="${tempId}"]`)].find((el) => el.offsetParent !== null);
      if (!card) return;
      card.scrollIntoView({ block: "center", behavior: "smooth" });
      card.querySelector('[data-invalid="true"] input, [data-invalid="true"] button, [data-invalid="true"]')?.focus({ preventScroll: true });
    });
  };

  const toPayloadRow = (row, index) => {
    const ordered = getRowImages(row).map((item) => item.file);
    const specs = [];
    for (const id of optionalColumnIds.filter(isAttrCol)) {
      const attrId = id.slice(ATTR_PREFIX.length);
      const attr = attrById.get(attrId);
      const value = text(row.specs?.[attrId]).trim();
      if (attr && value && isRelevant(attr, row)) specs.push({ attribute_id: attr.id, value, status: "active" });
    }
    const has = (id) => optionalColumnIds.includes(id);
    const pricing = {
      mrp: Number(row.pricing.mrp),
      gst_pct: Number(row.pricing.gst_pct),
      discount_pct: has("discount_pct") && text(row.pricing.discount_pct).trim() !== "" ? Number(row.pricing.discount_pct) : 0,
      transport_fee: has("transport_fee") && text(row.pricing.transport_fee).trim() !== "" ? Number(row.pricing.transport_fee) : 0,
      member_price: has("member_price") && text(row.pricing.member_price).trim() !== "" ? Number(row.pricing.member_price) : null,
      billing_type: "one_time",
    };
    return {
      tempId: row.tempId,
      sort_order: index,
      product_name: row.product_name.trim(),
      category_id: row.category_id,
      product_code: has("product_code") ? row.product_code.trim() : "",
      alias_name: has("alias_name") ? row.alias_name.trim() : "",
      product_type: "Product",
      pricing,
      specs,
      newImageFiles: ordered,
    };
  };

  const handleSave = async () => {
    if (savingRef.current || rows.length === 0) return;
    if (rows.length > MAX_BULK_PRODUCTS) {
      setSaveError(`You can upload at most ${MAX_BULK_PRODUCTS} products at a time. Remove ${rows.length - MAX_BULK_PRODUCTS} to continue.`);
      return;
    }
    const found = validateRows(rows, { optionalIds: optionalColumnIds, attrById, isRelevant });
    setShowErrors(true);
    setServerRowErrors({});
    const firstInvalid = rows.find((row) => found[row.tempId]);
    if (firstInvalid) {
      const count = Object.keys(found).length;
      setSaveError(`${count} product${count === 1 ? " has" : "s have"} errors. Fix the highlighted fields and try again.`);
      focusFirstInvalid(firstInvalid.tempId);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    try {
      // Resolves only when the server confirmed every product; anything else throws a BulkSaveError.
      const result = await api.saveProductsBulk(rows.map(toPayloadRow));
      invalidateSnapshotCache(trustId);
      draftEnabledRef.current = false;
      discardDraftStorage();
      setSavedCount(result.savedCount || rows.length);
    } catch (e) {
      // Nothing is cleared here: rows, picked files, the localStorage draft and the IndexedDB images
      // stay as they are so the user can fix things and retry.
      const savedIds = new Set((e.results || []).filter((item) => item.status === "saved").map((item) => item.tempId));
      if (e.kind === "rows" && Object.keys(e.rowErrors || {}).length > 0) {
        setServerRowErrors(e.rowErrors);
        const failed = rows.find((row) => e.rowErrors[row.tempId]);
        if (failed) focusFirstInvalid(failed.tempId);
      }
      if (savedIds.size > 0) {
        // Products the server did save leave the editor so a retry can't create them twice.
        invalidateSnapshotCache(trustId);
        setRows((prev) => prev.filter((row) => !savedIds.has(row.tempId)));
        setSaveError(`${savedIds.size} product${savedIds.size === 1 ? "" : "s"} saved, ${e.failedCount || "the rest"} failed. Fix the highlighted products and save again.`);
      } else if (e.kind === "network") {
        setSaveError("Could not reach the server. Your products and images are kept - please try again.");
      } else {
        setSaveError(e.message || "Failed to save products.");
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // ---- navigation --------------------------------------------------------------
  // Fields and image files are both kept in the draft, so leaving is safe; flush now instead of waiting for the debounce.
  const handleBack = () => {
    if (draftEnabledRef.current && !pendingDraft && rows.length > 0) {
      writeDraft(draftKey, buildDraft());
      const filesByTempId = {};
      for (const row of rows) filesByTempId[row.tempId] = getRowImages(row).map((item) => item.file);
      saveDraftFiles(draftKey, filesByTempId);
    }
    goBack(navigate, returnTo);
  };
  const handleDiscard = () => setDiscardOpen(true);
  const confirmDiscard = () => {
    setDiscardOpen(false);
    discardDraftStorage();
    setRows([]);
    setSavedAt(null);
    setShowErrors(false);
    setSaveError("");
    setRestoredNote(false);
  };

  // ---- cell rendering (shared by the desktop table and the mobile cards) --------
  const rowErrorsFor = (row) => ({ ...(errors[row.tempId] || {}) });
  const renderField = (row, col) => {
    const error = rowErrorsFor(row)[col.id];
    const wrap = (control) => (
      <div className={error ? "bpu-cell bad" : "bpu-cell"} data-invalid={error ? "true" : undefined}>
        {control}
        {error ? <small className="bpu-err">{error}</small> : null}
      </div>
    );
    const value = getValue(row, col.id);
    if (col.kind === "category") {
      return wrap(<FilterSelect value={value} options={categoryOptionsFor(value)} searchable ariaLabel="Category" onChange={(next) => handleCategoryChange({ rowId: row.tempId }, next)} />);
    }
    if (col.kind === "gst") {
      return wrap(<FilterSelect value={value} options={GST_OPTIONS} ariaLabel="GST rate" onChange={(next) => changeField(row.tempId, col.id, next)} />);
    }
    if (col.isAttr) {
      const attr = attrById.get(col.id.slice(ATTR_PREFIX.length));
      if (!attr || !isRelevant(attr, row)) return <span className="bpu-na" title="Not used by this product's category">—</span>;
    }
    // Under MRP: what the customer pays after discount, transport and GST (only counting columns that are shown).
    const pays =
      col.id === "mrp" && parseFloat(value) > 0
        ? calcPayable({
            mrp: value,
            gst: row.pricing.gst_pct,
            discountPct: optionalColumnIds.includes("discount_pct") ? row.pricing.discount_pct : 0,
            transportFee: optionalColumnIds.includes("transport_fee") ? row.pricing.transport_fee : 0,
          })
        : null;
    return wrap(
      <>
      <input
        className="bpu-input"
        type={col.kind === "number" ? "number" : "text"}
        min={col.kind === "number" ? "0" : undefined}
        inputMode={col.kind === "number" ? "decimal" : undefined}
        value={value}
        placeholder={col.placeholder ?? (col.required ? "Required" : "")}
        aria-label={col.label}
        aria-invalid={error ? "true" : undefined}
        onChange={(event) => changeField(row.tempId, col.id, event.target.value)}
      />
      {pays ? <span className="bpu-pays">Pays Rs {formatMoney(pays.total)}</span> : null}
      </>,
    );
  };
  const imageError = (row) => rowErrorsFor(row).image;

  const draftLabel = rows.length === 0 ? "" : formatAgo(savedAt, now);
  const imageRow = rows.find((row) => row.tempId === imageRowId) || null;
  const pendingImageCount = rows.filter((row) => getRowImages(row).length === 0).length;
  const filePickers = (
    <>
      <input ref={filesRef} type="file" accept="image/*" multiple hidden onChange={onFilesPicked(false)} />
      {canPickFolder ? <input ref={folderRef} type="file" accept="image/*" multiple hidden webkitdirectory="" onChange={onFilesPicked(true)} /> : null}
    </>
  );

  const header = ({ openMobileSidebar }) => (
    <div className="module-page-header">
      <button type="button" className="module-page-back products-back-btn" aria-label="Back" onClick={handleBack}>
        <ArrowLeft size={16} />
        <span>Back</span>
      </button>
      <div className="module-page-copy">
        <h2>Bulk product upload</h2>
        <p className="bpu-header-desc">Select several images and create one product for each.</p>
      </div>
      <button type="button" className="products-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
        <Menu size={18} />
      </button>
    </div>
  );

  let body;
  if (loading) {
    body = (
      <div className="pd-loading">
        <BoxLoader title="Loading categories" steps={["Fetching categories…", "Reading attributes…", "Preparing editor…"]} style={themeStyle} />
      </div>
    );
  } else if (loadError) {
    body = <div className="products-error">{loadError}</div>;
  } else if (savedCount > 0) {
    body = (
      <div className="bpu-card bpu-success" role="status">
        <span className="bpu-success-icon" aria-hidden="true">
          <Check size={28} />
        </span>
        <h3>
          {savedCount} product{savedCount === 1 ? "" : "s"} saved successfully
        </h3>
        <p>They now appear in your product list.</p>
        <div className="bpu-success-actions">
          <button type="button" className="bpu-btn primary" onClick={() => navigate("/products/list", { replace: true })}>
            View Products
          </button>
          <button type="button" className="bpu-btn" onClick={() => navigate(returnTo, { replace: true })}>
            Done
          </button>
        </div>
      </div>
    );
  } else if (pendingDraft && rows.length === 0) {
    body = (
      <div className="bpu-card bpu-empty">
        <h3>Resume your draft?</h3>
        <p>
          You have an unsaved bulk upload with {pendingDraft.rows.length} product{pendingDraft.rows.length === 1 ? "" : "s"} ({formatAgo(pendingDraft.savedAt, now).replace("Draft auto-saved", "saved")}).
          Product details and images are restored from this device.
        </p>
        <div className="bpu-success-actions">
          <button type="button" className="bpu-btn primary" onClick={resumeDraft}>
            Resume Draft
          </button>
          <button type="button" className="bpu-btn" onClick={startFresh}>
            Start Fresh
          </button>
        </div>
      </div>
    );
  } else if (rows.length === 0) {
    body = (
      <div className="bpu-card bpu-empty">
        <span className="bpu-empty-icon" aria-hidden="true">
          <Upload size={26} />
        </span>
        <h3>Select product images</h3>
        <p>Each image becomes its own product. You will add the name, price and GST for each one next.</p>
        <div className="bpu-success-actions">
          <button type="button" className="bpu-btn primary" onClick={openImagePicker}>
            <Plus size={14} aria-hidden="true" />
            Add Images
          </button>
          {canPickFolder && !isMobile ? (
            <button type="button" className="bpu-btn" onClick={openFolderPicker} disabled={isFull}>
              <FolderOpen size={14} aria-hidden="true" />
              Select Folder
            </button>
          ) : null}
        </div>
        {pickNote ? <p className="bpu-note warn">{pickNote}</p> : null}
        <p className="bpu-note">Up to {MAX_BULK_PRODUCTS} products at a time. Images only, up to 5MB each.</p>
      </div>
    );
  } else {
    const statusRow = (
      <>
        {restoredNote && pendingImageCount > 0 ? (
          <div className="bpu-banner">
            <AlertCircle size={16} aria-hidden="true" />
            <span>Draft restored, but some images could not be recovered - tap a product's image to re-add it, or use Add Images to fill the empty ones in order.</span>
          </div>
        ) : null}
        {pickNote ? <div className="bpu-banner warn"><AlertCircle size={16} aria-hidden="true" /><span>{pickNote}</span></div> : null}
        {saveError ? <div className="products-error bpu-save-error" role="alert">{saveError}</div> : null}
      </>
    );

    const applyBar = (
      <div className="bpu-apply">
        <span className="bpu-apply-m">
          <strong>Same for every product</strong>
          <small>Set one value and apply it to all {rows.length} product{rows.length === 1 ? "" : "s"}.</small>
        </span>
        <span className="bpu-apply-label">Apply to all</span>
        <FilterSelect value={applyField.id} options={applyFields.map((field) => ({ value: field.id, label: field.label }))} ariaLabel="Field to apply" onChange={changeApplyField} />
        {applyField.kind === "category" ? (
          <FilterSelect value={apply.value} options={categoryOptionsFor(apply.value)} searchable ariaLabel="Category value" onChange={(value) => handleCategoryChange({ applyAll: true }, value)} />
        ) : applyField.kind === "gst" ? (
          <FilterSelect value={apply.value} options={GST_OPTIONS} ariaLabel="GST value" onChange={(value) => setApply((prev) => ({ ...prev, value, confirm: null }))} />
        ) : (
          <input
            className="bpu-input"
            type={applyField.kind === "number" ? "number" : "text"}
            min={applyField.kind === "number" ? "0" : undefined}
            value={apply.value}
            aria-label={`${applyField.label} value`}
            onChange={(event) => setApply((prev) => ({ ...prev, value: event.target.value, confirm: null }))}
          />
        )}
        <button type="button" className="bpu-btn" onClick={handleApply} disabled={(applyField.kind === "category" || applyField.kind === "gst") && !apply.value}>
          Apply
        </button>
        {apply.confirm ? (
          <div className="bpu-confirm" role="alertdialog" aria-label="Confirm overwrite">
            <span>
              {apply.confirm.count} product{apply.confirm.count === 1 ? " already has" : "s already have"} a different {applyField.label}.
            </span>
            <button type="button" className="bpu-btn danger" onClick={() => runApply("all")}>
              Overwrite all
            </button>
            <button type="button" className="bpu-btn" onClick={() => runApply("empty")}>
              Only fill empty
            </button>
            <button type="button" className="bpu-btn" onClick={() => setApply((prev) => ({ ...prev, confirm: null }))}>
              Cancel
            </button>
          </div>
        ) : null}
      </div>
    );

    const availableColumns = FIELD_COLUMNS.filter((col) => col.id !== "member_price" && !optionalIds.includes(col.id));

    const columnsPanel = (
      <>
        {colsOpen ? (
          <div className="bpu-cols-menu" role="menu" data-cols-zone="true">
            <p className="bpu-cols-title">Add a column</p>
            {availableColumns.map((col) => (
              <button key={col.id} type="button" className="bpu-cols-item" role="menuitem" onClick={() => toggleOptional(col.id)}>
                <Plus size={14} aria-hidden="true" />
                {col.label}
              </button>
            ))}
            {availableColumns.length === 0 ? <p className="bpu-cols-empty">All columns are added.</p> : null}
            {isMobile && optionalColumns.length > 0 ? (
              <>
                <p className="bpu-cols-title">Added</p>
                {optionalColumns.map((col) => (
                  <button key={col.id} type="button" className="bpu-cols-item" role="menuitem" onClick={() => toggleOptional(col.id)}>
                    <Minus size={14} aria-hidden="true" />
                    {col.label}
                  </button>
                ))}
              </>
            ) : null}
          </div>
        ) : null}
      </>
    );

    const columnsMenu = (
      <div className="bpu-cols" ref={colsRef}>
        <button type="button" className="bpu-btn" aria-expanded={colsOpen} onClick={() => setColsOpen((open) => !open)}>
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span className="bpu-cols-d">Add Column</span>
          <span className="bpu-cols-m">+ Add field</span>
        </button>
        {columnsPanel}
      </div>
    );

    if (isMobile) {
      body = (
        <BulkProductUploadMobile
          rows={rows}
          optionalColumns={optionalColumns}
          renderField={renderField}
          renderImageCell={(row) => (
            <RowImageCell compact row={row} onChange={(patch) => patchRow(row.tempId, patch)} onManage={() => setImageRowId(row.tempId)} />
          )}
          imageError={imageError}
          serverRowErrors={serverRowErrors}
          errors={errors}
          draftLabel={draftLabel}
          saving={saving}
          addDisabled={rows.length >= MAX_BULK_PRODUCTS}
          statusRow={statusRow}
          applyBar={applyBar}
          columnsMenu={columnsMenu}
          onAddRow={addBlankRow}
          onSave={handleSave}
          onDiscard={handleDiscard}
          onRemoveRow={removeRow}
        />
      );
    } else {
      body = (
        <div className="bpu-card">
          <div className="bpu-toolbar">
            <div>
              <h3>
                {rows.length} product{rows.length === 1 ? "" : "s"}
              </h3>
              <p>Name, Category, MRP and GST are required. Use Add Column for anything else.</p>
            </div>
            <div className="bpu-toolbar-actions">
              <span className="bpu-draft">{draftLabel}</span>
              {canPickFolder ? (
                <button type="button" className="bpu-btn" onClick={openFolderPicker}>
                  <FolderOpen size={14} aria-hidden="true" />
                  Select Folder
                </button>
              ) : null}
              <button type="button" className="bpu-btn" onClick={handleDiscard} disabled={saving}>
                Discard
              </button>
              <button type="button" className="bpu-btn primary" onClick={handleSave} disabled={saving} aria-busy={saving}>
                <Save size={14} aria-hidden="true" />
                {saving ? "Saving…" : "Save Products"}
              </button>
            </div>
          </div>
          {statusRow}
          {applyBar}
          <div className="bpu-table-outer">
          <div className="bpu-table-wrap">
            <table className="bpu-table">
              <thead>
                <tr>
                  <th>Image</th>
                  <th>Product Name *</th>
                  <th>Category *</th>
                  <th>MRP *</th>
                  <th>GST *</th>
                  {optionalColumns.map((col) => (
                    <th key={col.id}>
                      <span className="bpu-th-col">
                        <button type="button" className="bpu-th-remove" onClick={() => toggleOptional(col.id)} aria-label={`Remove ${col.label} column`} title="Remove column">
                          <Minus size={12} aria-hidden="true" />
                        </button>
                        {col.label}
                      </span>
                    </th>
                  ))}
                  <th className="bpu-th-add">
                    <button type="button" className="bpu-btn bpu-add-col" data-cols-zone="true" aria-expanded={colsOpen} onClick={() => setColsOpen((open) => !open)}>
                      <Plus size={14} aria-hidden="true" />
                      Add Column
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const rowErr = errors[row.tempId];
                  const serverErr = serverRowErrors[row.tempId];
                  const flagged = Boolean(rowErr || serverErr);
                  return (
                    <tr key={row.tempId} data-row={row.tempId} className={flagged ? "bpu-row-error" : undefined}>
                      <td>
                        <div className={imageError(row) ? "bpu-cell bad" : "bpu-cell"} data-invalid={imageError(row) ? "true" : undefined}>
                          <RowImageCell row={row} onChange={(patch) => patchRow(row.tempId, patch)} onManage={() => setImageRowId(row.tempId)} />
                          {imageError(row) ? <small className="bpu-err">{imageError(row)}</small> : null}
                        </div>
                      </td>
                      {columns.map((col) => (
                        <td key={col.id}>{renderField(row, col)}</td>
                      ))}
                      <td>
                        <div className="bpu-actions">
                          {flagged ? (
                            <span className="bpu-flag" title={serverErr || "This product has errors"}>
                              <AlertCircle size={16} aria-label="Row has errors" />
                            </span>
                          ) : null}
                          <button type="button" className="bpu-trash" onClick={() => removeRow(row.tempId)} aria-label="Remove product">
                            <Trash2 size={15} />
                          </button>
                        </div>
                        {serverErr ? <small className="bpu-err">{serverErr}</small> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length < MAX_BULK_PRODUCTS ? (
            <button type="button" className="bpu-add-row" onClick={addBlankRow}>
              <Plus size={14} aria-hidden="true" />
              Add Row
            </button>
          ) : null}
          {colsOpen ? <div className="bpu-cols bpu-cols-table">{columnsPanel}</div> : null}
          </div>
          {invalidCount > 0 ? <p className="bpu-note warn">{invalidCount} product{invalidCount === 1 ? "" : "s"} need attention.</p> : null}
        </div>
      );
    }
  }

  return (
    <PageShell title="Products" hideMobileMenu headerContent={header}>
      <section className="products-shell bpu-shell" style={themeStyle}>
        {body}
        {filePickers}
        {discardOpen ? <DiscardModal onConfirm={confirmDiscard} onClose={() => setDiscardOpen(false)} /> : null}
        {categoryModal ? <CategoryModal options={categoryOptions} existing={snapshot?.categories || []} onCreate={handleCategoryCreated} onClose={() => setCategoryModal(null)} /> : null}
        {imageRow ? <ImageManager row={imageRow} onChange={(patch) => patchRow(imageRow.tempId, patch)} onClose={() => setImageRowId(null)} /> : null}
      </section>
    </PageShell>
  );
}

export default ProductBulkUploadPage;
