import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import { Check, ChevronDown, ChevronRight, Eye, Folder, Image as ImageIcon, Info, Layers, Move, Pencil, Plus, RotateCcw, Tag, Trash2, X } from "lucide-react";
import { fetchAppliedTheme, getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import ThemeLivePreview from "../../pages/setting/ThemeLivePreview";
import { api } from "../../lib/apiClient";
import { CROP_MAX_ZOOM, CROP_MIN_ZOOM, clampCropDraft, drawCroppedCanvas, getCropPreviewStyle } from "./cropMath";
import "./ProductCreateWizard.css";

// Custom "Belongs to" dropdown: a collapsible category tree with a
// "Top level" option, used by the Add category modal.
function CategoryParentPicker({ categories, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const childrenOf = (cat) =>
    categories
      .filter((c) => String(c.parent_id) === String(cat.id) && c.name.trim().toLowerCase() !== cat.name.trim().toLowerCase())
      .sort((a, b) => a.name.localeCompare(b.name));
  const roots = categories.filter((c) => !c.parent_id).sort((a, b) => a.name.localeCompare(b.name));

  const pathOf = (id) => {
    const parts = [];
    let node = categories.find((c) => String(c.id) === String(id));
    const seen = new Set();
    while (node && !seen.has(String(node.id))) {
      seen.add(String(node.id));
      parts.unshift(node.name);
      node = node.parent_id ? categories.find((c) => String(c.id) === String(node.parent_id)) : null;
    }
    return parts;
  };

  const toggle = (id) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      const key = String(id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const choose = (id) => {
    onChange(id);
    setOpen(false);
  };

  const renderNode = (cat, depth, trail) => {
    const kids = childrenOf(cat);
    const isOpen = expanded.has(String(cat.id));
    const selected = String(value) === String(cat.id);
    const tone = depth === 0 ? "orange" : depth === 1 ? "teal" : "purple";
    return (
      <div key={cat.id}>
        <div
          className={`cpk-row cpk-opt ${selected ? "is-selected" : ""}`}
          style={{ paddingLeft: `${8 + depth * 22}px` }}
          role="option"
          aria-selected={selected}
          tabIndex={0}
          onClick={() => choose(String(cat.id))}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              choose(String(cat.id));
            }
          }}
        >
          {kids.length ? (
            <button
              className="cpk-toggle"
              type="button"
              aria-label={isOpen ? "Collapse" : "Expand"}
              aria-expanded={isOpen}
              onClick={(e) => {
                e.stopPropagation();
                toggle(cat.id);
              }}
            >
              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          ) : (
            <span className="cpk-toggle-gap" aria-hidden="true" />
          )}
          <span className={`cpk-icon cpk-${tone}`} aria-hidden="true">
            {kids.length ? <Folder size={15} /> : <Tag size={15} />}
          </span>
          <div className="cpk-info">
            <b>{cat.name}</b>
          </div>
          {selected ? <Check size={15} className="cpk-tick" aria-hidden="true" /> : null}
        </div>
        {isOpen && kids.map((child) => renderNode(child, depth + 1, [...trail, cat.name]))}
      </div>
    );
  };

  const label = value ? pathOf(value).join(" › ") : "Main category";

  return (
    <div className="cpk-dd" ref={rootRef}>
      <button
        className={`cpk-input cpk-dd-trigger ${open ? "is-open" : ""}`}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{label}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="cpk-dd-menu" role="listbox">
          <div
            className={`cpk-row cpk-opt ${!value ? "is-selected" : ""}`}
            role="option"
            aria-selected={!value}
            tabIndex={0}
            onClick={() => choose("")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                choose("");
              }
            }}
          >
            <span className="cpk-toggle-gap" aria-hidden="true" />
            <span className="cpk-icon cpk-orange" aria-hidden="true">
              <Layers size={15} />
            </span>
            <div className="cpk-info">
              <b>Main category</b>
            </div>
            {!value ? <Check size={15} className="cpk-tick" aria-hidden="true" /> : null}
          </div>
          {roots.map((cat) => renderNode(cat, 0, []))}
        </div>
      )}
    </div>
  );
}

// Custom dropdown (replaces the native <select>) with search, grouped options
// and an "add" action row.
function CategoryDropdown({
  value,
  defaultLabel,
  groups,
  onSelect,
  actionLabel,
  onAction,
  searchPlaceholder = "Search category…",
  emptyText = "No category found",
  ariaLabel,
  searchable = true,
  includeDefault = true,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [dropUp, setDropUp] = useState(false);
  const rootRef = useRef(null);
  const listRef = useRef(null);

  const allOptions = useMemo(
    () => [
      ...(includeDefault ? [{ value: "", label: defaultLabel }] : []),
      ...groups.flatMap((group) => group.options.map((option) => ({ ...option, group: group.label }))),
    ],
    [groups, defaultLabel, includeDefault],
  );
  const needle = query.trim().toLowerCase();
  const visible = needle ? allOptions.filter((option) => option.label.toLowerCase().includes(needle)) : allOptions;
  const selected = allOptions.find((option) => String(option.value) === String(value || "")) || allOptions[0];

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const openMenu = () => {
    // Near the bottom of the screen (where the fixed Save bar covers the menu), open upwards instead.
    const rect = rootRef.current?.getBoundingClientRect();
    const spaceBelow = rect ? window.innerHeight - rect.bottom - 100 : Infinity;
    setDropUp(Boolean(rect) && spaceBelow < 300 && rect.top > spaceBelow);
    setQuery("");
    setActiveIndex(Math.max(0, allOptions.findIndex((option) => option === selected)));
    setOpen(true);
  };
  const choose = (option) => {
    setOpen(false);
    onSelect(option.value);
  };
  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openMenu();
      else setActiveIndex((i) => Math.min(visible.length - 1, i + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      if (visible[activeIndex]) choose(visible[activeIndex]);
    }
  };

  let lastGroup = null;
  return (
    <div className="pw2-dd" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        type="button"
        className={`pw2-input pw2-dd-trigger ${open ? "open" : ""}`}
        onClick={() => (open ? setOpen(false) : openMenu())}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
      >
        <span className="pw2-dd-value">{selected.label}</span>
        <ChevronDown size={18} aria-hidden="true" className="pw2-dd-chevron" />
      </button>
      {open ? (
        <div className={dropUp ? "pw2-dd-menu up" : "pw2-dd-menu"}>
          {searchable ? (
            <input
              className="pw2-dd-search"
              autoFocus
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
            />
          ) : null}
          {actionLabel ? (
            <button
              type="button"
              className="pw2-dd-action"
              onClick={() => {
                setOpen(false);
                onAction?.();
              }}
            >
              <Plus size={15} aria-hidden="true" />
              {actionLabel}
            </button>
          ) : null}
          <div className="pw2-dd-list" role="listbox" ref={listRef}>
            {visible.length === 0 ? <div className="pw2-dd-empty">{emptyText}</div> : null}
            {visible.map((option, index) => {
              const showGroup = option.group && option.group !== lastGroup;
              lastGroup = option.group || lastGroup;
              return (
                <div key={`${option.value}-${index}`}>
                  {showGroup ? <div className="pw2-dd-group">{option.group}</div> : null}
                  <button
                    type="button"
                    role="option"
                    aria-selected={option === selected}
                    data-active={index === activeIndex}
                    className={`pw2-dd-option ${option === selected ? "selected" : ""} ${index === activeIndex ? "active" : ""}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(option)}
                  >
                    <span>{option.label}</span>
                    {option === selected ? <Check size={15} aria-hidden="true" /> : null}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Network failures (server down / restarting) get a retry toast instead of the
// inline error line; every other error keeps its inline message.
function reportSaveError(error, fallback, setInlineError) {
  if (error?.isNetworkError) {
    setInlineError("");
    toast.error("Couldn't reach the server. Please try again.", {
      toastId: "wizard-network-error",
      position: "top-center",
      autoClose: 4000,
      theme: "light",
    });
    return;
  }
  setInlineError(error?.message || fallback);
}

const DURATION_UNIT_GROUPS = [
  {
    label: "",
    options: [
      { value: "month", label: "Month" },
      { value: "year", label: "Year" },
    ],
  },
];
const AUTO_RENEWAL_GROUPS = [
  {
    label: "",
    options: [
      { value: "no", label: "No" },
      { value: "yes", label: "Yes" },
    ],
  },
];

function formatSizeKb(kb) {
  const size = Number(kb);
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size >= 1024) return `${(size / 1024).toFixed(2)} MB`;
  return `${size.toFixed(size >= 100 ? 0 : 1)} KB`;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // category image picker only; product photos are compressed instead
// Every product photo is re-encoded to at most this size after cropping.
const PRODUCT_IMAGE_TARGET_BYTES = 250 * 1024;
const DEFAULT_CATEGORY_NAME = "All";
// Server accepts up to 25MB per request; stay comfortably under that to leave
// room for multipart overhead and because a request this large would fail
// with a bare "Failed to fetch" (no readable status) rather than a clear error.
const MAX_UPLOAD_BATCH_BYTES = 20 * 1024 * 1024;
const PRODUCT_IMAGE_WIDTH = 1200;
const PRODUCT_IMAGE_HEIGHT = 1600;
const GST_OPTIONS = [0, 5, 12, 18, 28];
const ADD_CATEGORY_OPTION = "__add_category__";
const ADD_ATTRIBUTE_OPTION = "__add_attribute__";
const ATTRIBUTE_TYPE_OPTIONS = [
  { value: "display", label: "Display", hint: "One value, e.g. Material: Cotton" },
  { value: "select", label: "Select", hint: "Customer picks one, e.g. Size: S, M, L" },
  { value: "multiselect", label: "Multiselect", hint: "Customer picks several, e.g. Extras" },
];
const SUBSCRIPTION_DURATION_OPTIONS = new Set(["days", "week", "month", "year", "lifetime"]);
const SUBSCRIPTION_BILLING_TYPE_MESSAGE =
  "Subscriptions must be 1, 3, 6, or 12 months, or a whole number of years.";

const CATEGORY_EMOJI_RULES = [
  [/women|ladies|female/i, "👗"],
  [/\bmen\b|gents|male/i, "👔"],
  [/kids?|children|infant|baby/i, "🧸"],
  [/shoe|footwear|sandal|sneaker|heel/i, "👟"],
  [/jewel|ring|necklace|bangle/i, "💍"],
  [/bag|purse|handbag|clutch/i, "👜"],
  [/watch/i, "⌚"],
  [/electronic|gadget|mobile|phone|laptop|computer/i, "💻"],
  [/food|grocery|snack|beverage|drink/i, "🍽️"],
  [/medicine|medical|pharma|hospital|health/i, "💊"],
  [/book|stationery|stationary/i, "📚"],
  [/toy|game/i, "🧩"],
  [/sport|fitness|gym/i, "🏋️"],
  [/beauty|cosmetic|makeup|skincare/i, "💄"],
  [/furniture|home|decor/i, "🛋️"],
  [/western/i, "👖"],
  [/ethnic|traditional|saree|kurti/i, "🥻"],
  [/party|festive|wedding/i, "🎉"],
  [/winter|jacket|coat|sweater/i, "🧥"],
  [/summer/i, "☀️"],
  [/curve|plus/i, "📏"],
];

function getCategoryEmoji(name, isTopLevel) {
  const value = name || "";
  for (const [pattern, emoji] of CATEGORY_EMOJI_RULES) {
    if (pattern.test(value)) return emoji;
  }
  return isTopLevel ? "🗂️" : "🏷️";
}

const EMPTY_BASIC = {
  product_name: "",
  category_id: "",
  alias_name: "",
  code: "",
  product_type: "Product",
  sort_order: "",
};
const EMPTY_PRICING = {
  mrp: "",
  discount_pct: "0",
  transport_fee: "0",
  gst_pct: "18",
  member_price: "",
  billing_type: "one_time",
};

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image could not be loaded."));
    img.src = src;
  });
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Re-encodes the canvas as JPEG at the highest quality that fits `maxBytes`
// (binary search); if even the lowest quality is too big, shrinks the canvas
// by 10% and tries again.
async function canvasToJpegUnderLimit(canvas, maxBytes) {
  const encode = (source, quality) =>
    new Promise((resolve) => source.toBlob(resolve, "image/jpeg", quality));
  let source = canvas;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    let low = 0.4;
    let high = 0.92;
    let best = null;
    const top = await encode(source, high);
    if (top && top.size <= maxBytes) return top;
    for (let i = 0; i < 6; i += 1) {
      const mid = (low + high) / 2;
      const blob = await encode(source, mid);
      if (blob && blob.size <= maxBytes) {
        best = blob;
        low = mid;
      } else {
        high = mid;
      }
    }
    if (best) return best;
    const smaller = document.createElement("canvas");
    smaller.width = Math.max(1, Math.round(source.width * 0.9));
    smaller.height = Math.max(1, Math.round(source.height * 0.9));
    smaller.getContext("2d").drawImage(source, 0, 0, smaller.width, smaller.height);
    source = smaller;
  }
  return encode(source, 0.4);
}

async function createCroppedProductImage({ file, previewUrl, offsetX, offsetY, zoom }) {
  const sourceImage = await loadImageElement(previewUrl);
  const canvas = drawCroppedCanvas({
    sourceImage,
    outputWidth: PRODUCT_IMAGE_WIDTH,
    outputHeight: PRODUCT_IMAGE_HEIGHT,
    zoom,
    offsetX,
    offsetY,
    blurPx: 28,
    pad: 24,
  });

  const blob = await canvasToJpegUnderLimit(canvas, PRODUCT_IMAGE_TARGET_BYTES);
  if (!blob) throw new Error("Cropped image could not be created.");

  const baseName = file.name.replace(/\.[^.]+$/, "") || "product-image";
  return new File([blob], `${baseName}-1200x1600.jpg`, { type: "image/jpeg" });
}

// Applies a crop change and keeps the image inside its allowed range.
function updateCropDraft(draft, patch) {
  return clampCropDraft({ ...draft, ...patch }, PRODUCT_IMAGE_WIDTH, PRODUCT_IMAGE_HEIGHT);
}

function deriveBillingType(typeChoice, subscription) {
  if (typeChoice !== "subscription") return "one_time";

  const duration = Number(subscription.duration);
  const unit = String(subscription.duration_unit || "").toLowerCase();
  const wholePositiveDuration = Number.isInteger(duration) && duration > 0;

  if (unit === "month" && wholePositiveDuration) {
    if (duration === 1) return "monthly";
    if (duration === 3) return "quarterly";
    if (duration === 6) return "half_yearly";
    if (duration === 12) return "yearly";
  }

  if (unit === "year" && wholePositiveDuration) return "yearly";

  return "";
}

function calcBreakdown(p) {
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

function PriceBreakdown({ pricing }) {
  const b = calcBreakdown(pricing);
  if (!b.mrp) return null;

  return (
    <div className="price-breakdown">
      <h4 className="breakdown-title">Price Breakdown</h4>
      <div className="breakdown-grid">
        <div className="breakdown-row"><span>Total MRP</span><span>Rs {b.mrp.toFixed(2)}</span></div>
        {b.discAmt > 0 && <div className="breakdown-row discount-row"><span>Discount ({pricing.discount_pct}%)</span><span>− Rs {b.discAmt.toFixed(2)}</span></div>}
        {b.transport > 0 && <div className="breakdown-row"><span>Transport Fee</span><span>+ Rs {b.transport.toFixed(2)}</span></div>}
        <div className="breakdown-row"><span>GST ({pricing.gst_pct}%)</span><span>+ Rs {b.gstAmt.toFixed(2)}</span></div>
        <div className="breakdown-row total-row"><span>Total Payable</span><span>Rs {b.total.toFixed(2)}</span></div>
        {pricing.member_price && <div className="breakdown-row member-row"><span>⭐ Member Price</span><span>Rs {parseFloat(pricing.member_price).toFixed(2)}</span></div>}
      </div>
    </div>
  );
}

const STEP_META = [
  { label: "Basic Info",    icon: "📦" },
  { label: "Review",        icon: "✅" },
  { label: "Specification", icon: "📋" },
];

export default function ProductCreateWizard({
  onSaveDraft,
  onSaveSpecs,
  onUploadImages,
  onSavePricing,
  onProductCreated,
  onProductUpdated,
  initialCategories = [],
  categoriesError = "",
  onAddCategory,
  trustId,
  currentStep = null,
  onStepChange,
  initialCategoryId = null,
  mode = "create",
  creationMode = "product",
  initialProduct = null,
  initialFinalReview = false,
  onFinalReviewChange,
  onCloseEditor,
  onGoToProductList,
  onAddVariant,
}) {
  const [step, setStep] = useState(1);
  const [submitted, setSubmitted] = useState(false);
  const [showSavedSpecsPrompt, setShowSavedSpecsPrompt] = useState(false);
  const [productSaved, setProductSaved] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  // Which review button started the submit, so only that button shows progress text.
  const [submitAfter, setSubmitAfter] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [draftId, setDraftId] = useState(null);
  const [savedPriceId, setSavedPriceId] = useState(null);
  const [stepSaving, setStepSaving] = useState(false);
  const [stepError, setStepError] = useState("");
  const [productCodeError, setProductCodeError] = useState("");
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [showValidationModal, setShowValidationModal] = useState(false);
  const [confirmRemoveLastImage, setConfirmRemoveLastImage] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [variantCount, setVariantCount] = useState(0);
  // True for the Review screen reached after "Save details" (the extra, final step).
  const [finalReview, setFinalReview] = useState(Boolean(initialFinalReview));
  const finalReviewSyncedRef = useRef(Boolean(initialFinalReview));
  useEffect(() => {
    if (finalReviewSyncedRef.current === finalReview) return;
    finalReviewSyncedRef.current = finalReview;
    onFinalReviewChange?.(finalReview);
  }, [finalReview, onFinalReviewChange]);
  const [previewTheme, setPreviewTheme] = useState(null);
  const [showSpecHelp, setShowSpecHelp] = useState(false);
  const [priceOpen, setPriceOpen] = useState(true);

  // Missing-field errors live inside Price, so never leave it collapsed over them.
  useEffect(() => {
    if (showValidationModal) setPriceOpen(true);
  }, [showValidationModal]);

  // The preview is drawn in the trust's applied theme, like the Theme page's live preview.
  useEffect(() => {
    if (!showPreview || !trustId || previewTheme) return undefined;
    let active = true;
    fetchAppliedTheme(trustId)
      .then((theme) => {
        if (active) setPreviewTheme(theme);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [showPreview, trustId, previewTheme]);

  // Whether the saved product already has variants decides "View variants" vs "Add variant".
  // A variant can't have variants of its own, so none of the variant buttons show for it.
  // The product may come from the API (root_product_id) or from the list snapshot (rootProductId).
  const isVariantProduct = Boolean(initialProduct?.root_product_id ?? initialProduct?.rootProductId);
  useEffect(() => {
    setVariantCount(0);
    if (!draftId || isVariantProduct) return undefined;
    let active = true;
    api
      .getProductVariantCount(draftId)
      .then((result) => {
        if (active) setVariantCount(result?.ok ? Number(result.count) || 0 : 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [draftId, step, showPreview, isVariantProduct]);

  const [categories, setCategories] = useState([]);
  const [attributesMaster, setAttributesMaster] = useState([]);
  const [attributeValueSuggestions, setAttributeValueSuggestions] = useState({});
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [parentCategoryId, setParentCategoryId] = useState("");
  const [categoryImageFile, setCategoryImageFile] = useState(null);
  const [categoryImageInputKey, setCategoryImageInputKey] = useState(0);
  const [categoryImagePreview, setCategoryImagePreview] = useState("");
  useEffect(() => {
    if (!categoryImageFile) {
      setCategoryImagePreview("");
      return undefined;
    }
    const url = URL.createObjectURL(categoryImageFile);
    setCategoryImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [categoryImageFile]);
  const [categorySaveLoading, setCategorySaveLoading] = useState(false);
  const [categorySaveError, setCategorySaveError] = useState("");

  const [attributeManagerRow, setAttributeManagerRow] = useState(null);
  const [newAttributeName, setNewAttributeName] = useState("");
  const [newAttributeType, setNewAttributeType] = useState("display");
  const [attributeSaveLoading, setAttributeSaveLoading] = useState(false);
  const [attributeSaveError, setAttributeSaveError] = useState("");
  const [attributeTypeSavingId, setAttributeTypeSavingId] = useState("");

  const [basic, setBasic] = useState(() =>
    initialCategoryId ? { ...EMPTY_BASIC, category_id: String(initialCategoryId) } : EMPTY_BASIC,
  );
  const [pricing, setPricing] = useState(EMPTY_PRICING);
  const [subscription, setSubscription] = useState({
    duration: "",
    duration_unit: "month",
    custom_duration_days: "",
    auto_renewal: false,
    max_renewal_count: "",
  });
  const [specs, setSpecs] = useState([{ attribute_id: "", value: "" }]);
  const [removedSpecIds, setRemovedSpecIds] = useState([]);
  const [images, setImages] = useState([]);
  const [removedImageIds, setRemovedImageIds] = useState([]);
  const [cropQueue, setCropQueue] = useState([]);
  const [cropDraft, setCropDraft] = useState(null);
  // Which crop preview is shown: the editable 3:4 listing crop or the 4:5 detail preview.
  const [cropView, setCropView] = useState("listing");
  const [cropSaving, setCropSaving] = useState(false);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const cropGestureRef = useRef({
    pointers: new Map(),
    startOffsetX: 0,
    startOffsetY: 0,
    startZoom: 1,
    startCenterX: 0,
    startCenterY: 0,
    startDistance: 0,
  });
  // Product Type toggles freely both ways: Product -> Subscription just adds a new
  // product_subscription row on save, and Subscription -> Product soft-deactivates
  // the existing row (status -> inactive) instead of deleting it — see handleSubmit.
  const [typeChoice, setTypeChoice] = useState(creationMode);
  const [existingSubscriptionId, setExistingSubscriptionId] = useState(null);

  useEffect(() => {
    setTypeChoice(creationMode);
  }, [creationMode]);

  const normalizeCategoryName = (value) => value.trim().toLowerCase();
  const totalSteps = STEP_META.length;

  const goToStep = (nextStep) => {
    setFinalReview(false);
    setStep(nextStep);
    onStepChange?.(nextStep);
  };

  useEffect(() => {
    if (currentStep != null && currentStep !== step) {
      setStep(currentStep);
    }
  }, [currentStep, step]);

  useEffect(() => {
    if (step === 2) {
      setValidationAttempted(true);
    }
  }, [step]);

  useEffect(() => {
    if (!initialProduct) return;

    setDraftId(initialProduct.id ?? null);
    setBasic({
      product_name: initialProduct.product_name ?? "",
      category_id: initialProduct.category_id != null ? String(initialProduct.category_id) : "",
      alias_name: initialProduct.alias_name ?? "",
      code: initialProduct.code ?? "",
      product_type: initialProduct.product_type ?? (creationMode === "subscription" ? "Subscription" : "Product"),
      sort_order: initialProduct.sort_order != null && initialProduct.sort_order !== 0 ? String(initialProduct.sort_order) : "",
    });
    setPricing({
      ...EMPTY_PRICING,
      ...(initialProduct.pricing || {}),
      mrp: initialProduct.pricing?.mrp != null ? String(initialProduct.pricing.mrp) : "",
      discount_pct: initialProduct.pricing?.discount_pct != null ? String(initialProduct.pricing.discount_pct) : "0",
      transport_fee: initialProduct.pricing?.transport_fee != null ? String(initialProduct.pricing.transport_fee) : "0",
      gst_pct: initialProduct.pricing?.gst_pct != null ? String(initialProduct.pricing.gst_pct) : "18",
      member_price: initialProduct.pricing?.member_price != null ? String(initialProduct.pricing.member_price) : "",
    });
    setSpecs(
      initialProduct.specs?.length
        ? initialProduct.specs.map((spec) => ({
            id: spec.id ?? null,
            attribute_id: String(spec.attribute_id ?? ""),
            value: spec.value ?? "",
          }))
        : [{ attribute_id: "", value: "" }],
    );
    setRemovedSpecIds([]);
    setImages(
      initialProduct.images?.length
        ? initialProduct.images.map((img) => ({
            id: img.id ?? null,
            previewUrl: img.image_url,
            uploaded: true,
            existing: true,
            imageSizeKb: img.imageSizeKb ?? null,
          }))
        : [],
    );
    setRemovedImageIds([]);
    setSubmitted(false);
    setStepError("");
    setSubmitError("");
    setProductCodeError("");
    setValidationAttempted(false);
    setShowValidationModal(false);
    setExistingSubscriptionId(initialProduct.subscription?.id ?? null);
    setProductSaved(mode === "edit");
    setShowSavedSpecsPrompt(false);
    setSubscription((prev) =>
      creationMode === "subscription" && initialProduct.subscription
        ? {
            duration: initialProduct.subscription.duration != null ? String(initialProduct.subscription.duration) : "",
            duration_unit: initialProduct.subscription.duration_unit || "month",
            custom_duration_days:
              initialProduct.subscription.custom_duration_days != null
                ? String(initialProduct.subscription.custom_duration_days)
                : "",
            auto_renewal: Boolean(initialProduct.subscription.auto_renewal),
            max_renewal_count:
              initialProduct.subscription.max_renewal_count != null
                ? String(initialProduct.subscription.max_renewal_count)
                : "",
          }
        : { ...prev, auto_renewal: creationMode === "subscription" ? prev.auto_renewal : false },
    );
  }, [initialProduct]);

  useEffect(() => {
    if (typeChoice === "subscription") {
      setBasic((prev) => ({ ...prev, product_type: "Subscription" }));
      setPricing((prev) => ({
        ...prev,
        billing_type: deriveBillingType(typeChoice, subscription) || prev.billing_type,
      }));
    } else {
      setBasic((prev) => ({ ...prev, product_type: "Product" }));
      setPricing((prev) => ({ ...prev, billing_type: "one_time" }));
    }
  }, [typeChoice, subscription]);

  useEffect(() => {
    if (initialCategories.length > 0) {
      setCategories(initialCategories);
    }
  }, [initialCategories]);

  useEffect(() => {
    if (step !== 1 || !basic.category_id || categories.length === 0) return;
    const selectedId = String(basic.category_id);
    const exists = categories.some((c) => String(c.id) === selectedId);
    if (!exists) {
      setBasic((p) => ({ ...p, category_id: "" }));
      setSubmitError("Selected category is no longer available. Please choose again.");
    }
  }, [categories, basic.category_id, step]);

  useEffect(() => {
    const fetchAttributes = async () => {
      try {
        const rows = await api.getAttributes();
        setAttributesMaster(rows);
      } catch {
        // leave attributesMaster empty; specification step just shows no attributes
      }
    };

    fetchAttributes();
  }, []);

  useEffect(() => {
    const fetchValueSuggestions = async () => {
      try {
        const rows = await api.getAttributeValueSuggestions(trustId);
        const byAttributeId = {};
        for (const row of rows) {
          byAttributeId[row.attribute_id] = row.values;
        }
        setAttributeValueSuggestions(byAttributeId);
      } catch {
        // leave attributeValueSuggestions empty; value field just has no suggestions
      }
    };

    fetchValueSuggestions();
  }, [trustId]);

  const categoryRootId = useMemo(() => {
    const byId = new Map(categories.map((c) => [String(c.id), c]));
    const cache = new Map();

    const findRoot = (id, visited = new Set()) => {
      const normalizedId = String(id);
      if (cache.has(normalizedId)) return cache.get(normalizedId);
      const node = byId.get(normalizedId);
      if (!node || !node.parent_id || visited.has(normalizedId)) {
        cache.set(normalizedId, normalizedId);
        return normalizedId;
      }
      visited.add(normalizedId);
      const root = findRoot(node.parent_id, visited);
      cache.set(normalizedId, root);
      return root;
    };

    categories.forEach((c) => findRoot(c.id));
    return cache;
  }, [categories]);

  const attributes = useMemo(() => {
    if (!basic.category_id) return [];
    const selectedId = String(basic.category_id);
    const rootId = categoryRootId.get(selectedId) ?? selectedId;
    const inTree = attributesMaster.filter(
      (a) => a.status !== "inactive" && (categoryRootId.get(String(a.category_id)) ?? String(a.category_id)) === rootId,
    );

    // Same-named attributes may exist as separate rows under different categories
    // in the tree (created before sharing was scoped tree-wide) — collapse to one.
    // The row belonging to the exact selected category always wins over any other
    // tree match (e.g. an inherited/ancestor duplicate with a smaller id) — otherwise
    // an edit made directly on this category's own attribute (say, switching it to
    // multiselect) could be silently shadowed by an older same-named row elsewhere
    // in the tree just because that row happened to load first.
    const byName = new Map();
    for (const a of inTree) {
      const key = a.attribute_name.trim().toLowerCase();
      const existing = byName.get(key);
      if (!existing || (String(a.category_id) === selectedId && String(existing.category_id) !== selectedId)) {
        byName.set(key, a);
      }
    }
    return Array.from(byName.values());
  }, [attributesMaster, basic.category_id, categoryRootId]);

  const topCategories = [...categories]
    .filter((c) => !c.parent_id)
    .sort((a, b) => a.name.localeCompare(b.name));
  const getVisibleChildren = (parentId, parentName) =>
    [...categories]
      .filter((s) => String(s.parent_id) === String(parentId) && s.name.trim().toLowerCase() !== parentName.trim().toLowerCase())
      .sort((a, b) => a.name.localeCompare(b.name));

  const renderCategoryNode = (cat, depth) => (
    <div key={cat.id}>
      <div
        className={`category-manager-item ${depth > 0 ? "category-child" : ""}`}
        style={depth > 0 ? { marginLeft: `${depth * 20}px` } : undefined}
      >
        <span className="cat-name">{getCategoryEmoji(cat.name, depth === 0)} {cat.name}</span>
        <div className="cat-actions">
          <button className="btn-sm btn-ghost" type="button" onClick={() => applyCategory(cat.id)}>
            Use
          </button>
        </div>
      </div>
      {getVisibleChildren(cat.id, cat.name).map((child) => renderCategoryNode(child, depth + 1))}
    </div>
  );
  const categoryPathById = useMemo(() => {
    const byId = new Map(categories.map((c) => [String(c.id), c]));
    const cache = new Map();

    const buildPath = (id, visited = new Set()) => {
      const normalizedId = String(id);
      if (cache.has(normalizedId)) return cache.get(normalizedId);
      const node = byId.get(normalizedId);
      if (!node) return "";
      if (visited.has(normalizedId)) return node.name;
      visited.add(normalizedId);

      const parentPath = node.parent_id ? buildPath(node.parent_id, visited) : "";
      const path = parentPath ? `${parentPath} > ${node.name}` : node.name;
      cache.set(normalizedId, path);
      return path;
    };

    categories.forEach((c) => {
      buildPath(c.id);
    });

    return cache;
  }, [categories]);

  const categoryOptionGroups = useMemo(() => {
    const roots = categories
      .filter((c) => !c.parent_id)
      .map((c) => ({ id: c.id, label: categoryPathById.get(c.id) || c.name }))
      .sort((a, b) => a.label.localeCompare(b.label));

    const children = categories
      .filter((c) => c.parent_id)
      .map((c) => ({ id: c.id, label: categoryPathById.get(c.id) || c.name }))
      .sort((a, b) => a.label.localeCompare(b.label));

    return { roots, children };
  }, [categories, categoryPathById]);

  const selectedCatName = categoryPathById.get(String(basic.category_id)) || "-";
  const selectedRootCategoryName = (() => {
    const selectedId = String(basic.category_id);
    const rootId = categoryRootId.get(selectedId) ?? selectedId;
    return categories.find((c) => String(c.id) === rootId)?.name || selectedCatName;
  })();

  const updateBasic = (k, v) => setBasic((p) => ({ ...p, [k]: v }));
  // A product with no category chosen goes under a root "All" category.
  const findAllCategory = () =>
    categories.find((c) => c.parent_id == null && normalizeCategoryName(c.name) === DEFAULT_CATEGORY_NAME.toLowerCase());
  // Returns the category id to save with: the chosen one, else the existing
  // "All" category, else a newly created "All" category.
  const ensureCategoryId = async () => {
    if (basic.category_id) return String(basic.category_id);
    const existing = findAllCategory();
    if (existing) {
      updateBasic("category_id", String(existing.id));
      return String(existing.id);
    }
    const result = await onAddCategory?.({ name: DEFAULT_CATEGORY_NAME, parentId: null, imageFile: null });
    if (!result?.ok) {
      throw new Error(result?.message || `Could not create the default "${DEFAULT_CATEGORY_NAME}" category.`);
    }
    setCategories((prev) => [...prev, { id: result.id, name: DEFAULT_CATEGORY_NAME, parent_id: null }]);
    updateBasic("category_id", String(result.id));
    return String(result.id);
  };
  const updatePricing = (k, v) => setPricing((p) => ({ ...p, [k]: v }));
  const blockNonNumericKeys = (e) => {
    if (["e", "E", "+", "-"].includes(e.key)) e.preventDefault();
  };
  const blockNonNumericPaste = (e) => {
    if (!/^\d*\.?\d*$/.test(e.clipboardData.getData("text").trim())) e.preventDefault();
  };

  const updatePricingNonNegative = (k, v, { min = 0, max } = {}) => {
    if (v === "") {
      updatePricing(k, "");
      return;
    }
    const parsed = Number(v);
    if (Number.isNaN(parsed) || parsed < min) return;
    if (max != null && parsed > max) return;
    updatePricing(k, v);
  };
  const rememberRemovedSpec = (spec) => {
    if (!spec?.id) return;
    setRemovedSpecIds((prev) => (prev.includes(spec.id) ? prev : [...prev, spec.id]));
  };
  const addSpec = () => setSpecs((p) => [...p, { attribute_id: "", value: "" }]);
  const removeSpec = (i) =>
    setSpecs((p) => {
      rememberRemovedSpec(p[i]);
      return p.filter((_, idx) => idx !== i);
    });
  const removeSpecIndexes = (indexes) => {
    const toRemove = new Set(indexes);
    setSpecs((p) => {
      p.forEach((spec, idx) => {
        if (toRemove.has(idx)) rememberRemovedSpec(spec);
      });
      return p.filter((_, idx) => !toRemove.has(idx));
    });
  };
  const updateSpec = (i, k, v) => {
    setStepError("");
    setSpecs((p) => p.map((s, idx) => (idx === i ? { ...s, [k]: v } : s)));
  };

  // Groups consecutive spec rows sharing the same attribute_id into one UI row
  // when that attribute is multiselect — each chip is still its own separate
  // { attribute_id, value } entry in `specs`, matching exactly how the backend
  // already stores one row per value (verified: no uniqueness constraint on
  // product_id+attribute_id, so multiple rows per attribute save cleanly).
  const MAX_MULTISELECT_VALUES = 20;
  // Users may type "S, M, L"; each part becomes its own value, so the saved payload never contains a comma.
  const splitCsvValues = (raw) => {
    const seen = new Set();
    return String(raw || "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => {
        const key = part.toLowerCase();
        if (!part || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };
  const specGroups = useMemo(() => {
    const groups = [];
    const groupIndexByAttrId = new Map();
    specs.forEach((spec, specIndex) => {
      const attrId = spec.attribute_id;
      const attrDef = attrId ? attributesMaster.find((a) => String(a.id) === String(attrId)) : null;
      const isMultiselect = attrDef?.attribute_type === "multiselect" || attrDef?.attribute_type === "select";
      if (isMultiselect && attrId && groupIndexByAttrId.has(attrId)) {
        groups[groupIndexByAttrId.get(attrId)].specIndexes.push(specIndex);
      } else {
        const groupIndex = groups.length;
        groups.push({ attribute_id: attrId, isMultiselect, specIndexes: [specIndex] });
        if (isMultiselect && attrId) groupIndexByAttrId.set(attrId, groupIndex);
      }
    });
    return groups;
  }, [specs, attributesMaster]);

  const [chipDrafts, setChipDrafts] = useState({});
  const [focusedChipAttr, setFocusedChipAttr] = useState(null);
  const [isNarrowScreen, setIsNarrowScreen] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const onChange = (event) => setIsNarrowScreen(event.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  const addSpecChip = (attributeId, rawValue) => {
    const values = splitCsvValues(rawValue);
    if (!values.length || !attributeId) return;
    setStepError("");
    setSpecs((prev) => {
      const next = [...prev];
      let count = next.filter((s) => String(s.attribute_id) === String(attributeId)).length;
      for (const value of values) {
        const isDuplicate = next.some(
          (s) => String(s.attribute_id) === String(attributeId) && s.value.trim().toLowerCase() === value.toLowerCase()
        );
        if (isDuplicate || count >= MAX_MULTISELECT_VALUES) continue;
        next.push({ attribute_id: attributeId, value });
        count += 1;
      }
      return next;
    });
    setChipDrafts((prev) => ({ ...prev, [attributeId]: "" }));
  };

  // The multi-value input shows "M, L, XL" as plain text: everything before the last comma is committed
  // as separate values (existing rows are kept so their ids survive), the rest is the draft being typed.
  const syncSpecValues = (attributeId, text) => {
    const parts = String(text).split(",");
    const draft = parts.pop().trimStart();
    const values = splitCsvValues(parts.join(",")).slice(0, MAX_MULTISELECT_VALUES);
    setStepError("");
    setSpecs((prev) => {
      const existing = new Map();
      const others = [];
      let insertAt = -1;
      prev.forEach((spec) => {
        if (String(spec.attribute_id) !== String(attributeId)) {
          others.push(spec);
          return;
        }
        if (insertAt < 0) insertAt = others.length;
        const key = spec.value.trim().toLowerCase();
        if (key && !existing.has(key)) existing.set(key, spec);
        else rememberRemovedSpec(spec);
      });
      const kept = new Set(values.map((value) => value.toLowerCase()));
      existing.forEach((spec, key) => {
        if (!kept.has(key)) rememberRemovedSpec(spec);
      });
      const group = values.map((value) => existing.get(value.toLowerCase()) || { attribute_id: attributeId, value });
      // While the first value is still being typed there are no committed values yet; keep an empty
      // row for the attribute, otherwise the whole spec row disappears on the first keystroke.
      if (!group.length) group.push({ attribute_id: attributeId, value: "" });
      const at = insertAt < 0 ? others.length : insertAt;
      return [...others.slice(0, at), ...group, ...others.slice(at)];
    });
    setChipDrafts((prev) => ({ ...prev, [attributeId]: draft }));
  };

  const getSpecsWithPendingMultiselectDrafts = () => {
    const hasInvalidPendingChip = false;
    const specsForSave = [...specs];

    for (const group of specGroups) {
      if (!group.isMultiselect || !group.attribute_id) continue;

      const attributeId = String(group.attribute_id);
      for (const value of splitCsvValues(chipDrafts[attributeId])) {
        const existingForAttr = specsForSave.filter((spec) => String(spec.attribute_id) === attributeId);
        const isDuplicate = existingForAttr.some((spec) => String(spec.value || "").trim().toLowerCase() === value.toLowerCase());
        if (!isDuplicate && existingForAttr.length < MAX_MULTISELECT_VALUES) {
          specsForSave.push({ attribute_id: attributeId, value });
        }
      }
    }

    return { specsForSave, hasInvalidPendingChip };
  };

  const handleAttributeTypeChange = async (attribute, nextType) => {
    const attributeId = attribute?.id;
    const attributeName = String(attribute?.attribute_name || "").trim();
    if (!attributeId || !attributeName || !nextType || nextType === attribute.attribute_type) return;

    setAttributeTypeSavingId(String(attributeId));
    setStepError("");
    try {
      const result = await api.updateAttribute(attributeId, attributeName, nextType);
      if (!result?.ok) {
        setStepError(result?.message || "Failed to update specification type.");
        return;
      }
      setAttributesMaster((prev) =>
        prev.map((item) =>
          String(item.id) === String(attributeId)
            ? { ...item, attribute_type: result.attribute?.attribute_type || nextType }
            : item,
        ),
      );
      toast.success("Specification type updated successfully.", {
        position: "top-center",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        theme: "light",
      });
    } catch (error) {
      setStepError(error.message || "Failed to update specification type.");
    } finally {
      setAttributeTypeSavingId("");
    }
  };

  const handleCategorySelect = (value) => {
    if (value === ADD_CATEGORY_OPTION) {
      setShowCategoryManager(true);
      return;
    }
    updateBasic("category_id", value);
  };

  const handleImageUpload = (e) => {
    const files = Array.from(e.target.files || []);
    const imageFiles = files.filter((file) => file.type.startsWith("image/"));
    const hasInvalidFiles = imageFiles.length !== files.length;
    const validFiles = imageFiles;

    const errors = [];
    if (hasInvalidFiles) {
      errors.push("Only image files are allowed (PNG, JPG). PDF/DOC files cannot be uploaded.");
    }
    setStepError(errors.join(" "));

    if (validFiles.length > 0) {
      const queuedFiles = validFiles.map((file) => ({
        file,
        previewUrl: URL.createObjectURL(file),
        offsetX: 0,
        offsetY: 0,
        zoom: 1,
      }));
      setCropQueue((prev) => {
        if (!cropDraft && prev.length === 0) {
          const [first, ...rest] = queuedFiles;
          activateCropDraft(first);
          return rest;
        }
        return [...prev, ...queuedFiles];
      });
    }
    e.target.value = "";
  };

  // Zoom = 1 means "just covers the frame"; the image's natural size is loaded
  // so the preview can position it exactly like the exported crop.
  const activateCropDraft = (item) => {
    if (!item) {
      setCropDraft(null);
      return;
    }
    setCropDraft({ ...item });
    loadImageElement(item.previewUrl)
      .then((img) => {
        const naturalWidth = img.naturalWidth || img.width;
        const naturalHeight = img.naturalHeight || img.height;
        setCropDraft((prev) => (prev && prev.previewUrl === item.previewUrl ? { ...prev, naturalWidth, naturalHeight } : prev));
      })
      .catch(() => {
        // The preview stays hidden if dimensions can't be read.
      });
  };

  const openNextCrop = (queue) => {
    const [next, ...rest] = queue;
    activateCropDraft(next || null);
    setCropView("listing");
    setCropQueue(rest);
    setIsDraggingCrop(false);
    cropGestureRef.current.pointers.clear();
  };

  const cancelCropQueue = () => {
    if (cropDraft?.previewUrl) URL.revokeObjectURL(cropDraft.previewUrl);
    cropQueue.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setCropDraft(null);
    setCropQueue([]);
    setCropSaving(false);
    setIsDraggingCrop(false);
    cropGestureRef.current.pointers.clear();
  };

  const getCropGesturePoints = () => Array.from(cropGestureRef.current.pointers.values());

  const getCropGestureCenter = (points) => {
    if (points.length === 0) return { x: 0, y: 0 };
    const total = points.reduce(
      (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }),
      { x: 0, y: 0 },
    );
    return { x: total.x / points.length, y: total.y / points.length };
  };

  const getCropGestureDistance = (points) => {
    if (points.length < 2) return 0;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  };

  const resetCropGestureBaseline = (frameElement, draft = cropDraft) => {
    const points = getCropGesturePoints();
    const center = getCropGestureCenter(points);
    const gesture = cropGestureRef.current;
    gesture.startOffsetX = Number(draft?.offsetX ?? 0);
    gesture.startOffsetY = Number(draft?.offsetY ?? 0);
    gesture.startZoom = Number(draft?.zoom ?? 1);
    gesture.startCenterX = center.x;
    gesture.startCenterY = center.y;
    gesture.startDistance = getCropGestureDistance(points);
    gesture.frameWidth = frameElement?.clientWidth || 1;
    gesture.frameHeight = frameElement?.clientHeight || 1;
  };

  const handleCropPointerDown = (event) => {
    if (!cropDraft || cropSaving) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    cropGestureRef.current.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    resetCropGestureBaseline(event.currentTarget);
    setIsDraggingCrop(true);
  };

  const handleCropPointerMove = (event) => {
    const gesture = cropGestureRef.current;
    if (!cropDraft || cropSaving || !gesture.pointers.has(event.pointerId)) return;
    event.preventDefault();
    gesture.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    const points = getCropGesturePoints();
    const center = getCropGestureCenter(points);
    const deltaX = center.x - gesture.startCenterX;
    const deltaY = center.y - gesture.startCenterY;
    const frameWidth = gesture.frameWidth || event.currentTarget.clientWidth || 1;
    const frameHeight = gesture.frameHeight || event.currentTarget.clientHeight || 1;
    const nextZoom = points.length >= 2 && gesture.startDistance > 0
      ? clamp(gesture.startZoom * (getCropGestureDistance(points) / gesture.startDistance), CROP_MIN_ZOOM, CROP_MAX_ZOOM)
      : gesture.startZoom;

    setCropDraft((prev) => {
      if (!prev) return prev;
      return updateCropDraft(prev, {
        offsetX: gesture.startOffsetX + deltaX / frameWidth,
        offsetY: gesture.startOffsetY + deltaY / frameHeight,
        zoom: nextZoom,
      });
    });
  };

  const handleCropPointerEnd = (event) => {
    const gesture = cropGestureRef.current;
    if (!gesture.pointers.has(event.pointerId)) return;
    gesture.pointers.delete(event.pointerId);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (gesture.pointers.size > 0) {
      setCropDraft((current) => {
        resetCropGestureBaseline(event.currentTarget, current);
        return current;
      });
      return;
    }
    setIsDraggingCrop(false);
  };

  // Native, non-passive wheel listener: React's onWheel is passive, so
  // preventDefault there is ignored and a trackpad pinch (ctrl+wheel) would
  // zoom the whole browser page instead of the crop.
  const cropFrameRef = useRef(null);
  const cropWheelActive = Boolean(cropDraft) && !cropSaving;
  useEffect(() => {
    const frame = cropFrameRef.current;
    if (!frame || !cropWheelActive) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const zoomDelta = event.ctrlKey
        ? clamp(-event.deltaY * 0.01, -0.2, 0.2)
        : event.deltaY > 0 ? -0.08 : 0.08;
      setCropDraft((prev) => {
        if (!prev) return prev;
        return updateCropDraft(prev, { zoom: clamp(Number(prev.zoom || 1) + zoomDelta, CROP_MIN_ZOOM, CROP_MAX_ZOOM) });
      });
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [cropWheelActive]);

  const confirmProductCrop = async () => {
    if (!cropDraft || cropSaving) return;
    setCropSaving(true);
    setStepError("");
    try {
      const croppedFile = await createCroppedProductImage(cropDraft);
      const croppedPreviewUrl = URL.createObjectURL(croppedFile);
      setImages((prev) => [
        ...prev,
        {
          file: croppedFile,
          previewUrl: croppedPreviewUrl,
          uploaded: false,
          cropMeta: {
            originalName: cropDraft.file.name,
            offsetX: cropDraft.offsetX,
            offsetY: cropDraft.offsetY,
            zoom: cropDraft.zoom,
          },
        },
      ]);
      URL.revokeObjectURL(cropDraft.previewUrl);
      openNextCrop(cropQueue);
    } catch (error) {
      setStepError(error.message || "Could not crop image. Please try another photo.");
    } finally {
      setCropSaving(false);
    }
  };

  const validationIssues = useMemo(() => {
    const issues = {
      1: [],
      2: [],
      3: [],
    };

    if (!String(basic.product_name || "").trim()) {
      issues[1].push({ field: "product_name", message: "Product name is required." });
    }
    if (images.length === 0) {
      issues[1].push({ field: "images", message: "At least one product image is required." });
    }
    if (!String(pricing.mrp || "").trim()) {
      issues[1].push({ field: "mrp", message: "MRP is required." });
    }
    if (typeChoice === "subscription") {
      if (!String(subscription.duration || "").trim()) {
        issues[1].push({ field: "subscription_duration", message: "Subscription duration is required." });
      } else if (!deriveBillingType(typeChoice, subscription)) {
        issues[1].push({ field: "subscription_duration", message: SUBSCRIPTION_BILLING_TYPE_MESSAGE });
      }
    }

    return issues;
  }, [basic.product_name, images.length, pricing.mrp, subscription, typeChoice]);

  const missingRequiredIssues = useMemo(
    () => Object.values(validationIssues).flat(),
    [validationIssues],
  );
  const hasValidationIssues = missingRequiredIssues.length > 0;
  const hasFieldIssue = (stepNumber, field) =>
    validationAttempted && validationIssues[stepNumber]?.some((issue) => issue.field === field);
  const hasStepIssue = (stepNumber) =>
    validationAttempted && (validationIssues[stepNumber]?.length || 0) > 0;
  const validationStepSummaries = STEP_META
    .map((meta, index) => ({
      stepNumber: index + 1,
      label: meta.label,
      issues: validationIssues[index + 1] || [],
    }))
    .filter((item) => item.issues.length > 0);

  const canNext = () => !stepSaving;
  /*
      // duration_unit with a null duration, so it must be required here too —
  };

  */

  const saveSpecifications = async ({ finalSubmit = false } = {}) => {
    const setSaveError = finalSubmit ? setSubmitError : setStepError;
    const { specsForSave } = getSpecsWithPendingMultiselectDrafts();

    // Plain (non-multiselect) rows may also hold "M, L, XL"; each part is sent as its own spec.
    const specRows = specsForSave
      .filter((spec) => spec.attribute_id && String(spec.value || "").trim())
      .flatMap((spec) =>
        splitCsvValues(spec.value).map((value, index) => ({
          id: index === 0 ? spec.id || null : null,
          attribute_id: String(spec.attribute_id),
          value,
        })),
      );
    const result = await onSaveSpecs?.(draftId, specRows, removedSpecIds);
    if (!result?.ok) {
      setSaveError(result?.message || "Failed to save specifications.");
      return false;
    }

    setSpecs(specsForSave);
    setChipDrafts({});
    setRemovedSpecIds([]);
    return true;
  };

  const goNext = async (target = step + 1) => {
    if (!canNext()) {
      return;
    }
    setStepSaving(true);
    setStepError("");
    setProductCodeError("");

    try {
      if (step === 1) {
        // The draft id state isn't updated until the next render, so keep it locally for the photo upload below.
        let activeDraftId = draftId;
        if (basic.product_name) {
          const categoryId = await ensureCategoryId();
          const result = await onSaveDraft?.({ ...basic, category_id: categoryId }, draftId);
          activeDraftId = result.product.id;
          setDraftId(activeDraftId);
          toast.success(
            <div className="pw2-toast-body">
              <span className="pw2-toast-icon">
                <Check size={16} aria-hidden="true" />
              </span>
              <div>
                <strong>Product saved</strong>
                <span>Details, photos and price are saved. Review and publish next.</span>
              </div>
            </div>,
            {
            position: "top-center",
            autoClose: 3000,
            hideProgressBar: false,
            closeOnClick: true,
            pauseOnHover: true,
            draggable: true,
            theme: "light",
            }
          );
        }

        if (!activeDraftId) {
          goToStep(target);
          return;
        }

        const newFiles = images.filter((img) => !img.uploaded).map((img) => img.file);
        if (newFiles.length > 0 || removedImageIds.length > 0) {
          const totalBytes = newFiles.reduce((sum, file) => sum + (file.size || 0), 0);
          if (totalBytes > MAX_UPLOAD_BATCH_BYTES) {
            setStepError(
              `These images total ${formatSizeKb(totalBytes / 1024)}, which is over the ${formatSizeKb((MAX_UPLOAD_BATCH_BYTES / 1024))} combined upload limit. Remove an image or use smaller files, then try again.`
            );
            return;
          }
          const uploadResult = await onUploadImages?.(activeDraftId, newFiles, removedImageIds);
          if (!uploadResult?.ok) {
            setStepError(uploadResult?.message || "Failed to upload images.");
            return;
          }
          setImages((prev) => prev.map((img) => ({ ...img, uploaded: true })));
          setRemovedImageIds([]);
        }

        if (!pricing.mrp) {
          goToStep(target);
          return;
        }
        const nonNeg = (value, parser) => {
          const parsed = value ? parser(value) : 0;
          return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
        };
        const billingType = deriveBillingType(typeChoice, subscription);
        if (!billingType) {
          goToStep(target);
          return;
        }
        const pricingPayload = {
          mrp: nonNeg(pricing.mrp, parseFloat),
          discount_pct: Math.min(100, nonNeg(pricing.discount_pct, parseFloat)),
          transport_fee: nonNeg(pricing.transport_fee, parseFloat),
          gst_pct: pricing.gst_pct ? parseFloat(pricing.gst_pct) : 18,
          member_price: pricing.member_price ? Math.max(0, parseFloat(pricing.member_price)) : null,
          billing_type: billingType,
        };
        const pricingResult = await onSavePricing?.(activeDraftId, pricingPayload);
        if (!pricingResult?.ok) {
          setStepError(pricingResult?.message || "Failed to save pricing.");
          return;
        }
        setSavedPriceId(pricingResult?.price?.id ?? null);
        goToStep(target);
        return;
      }

      if (step === 2) {
        goToStep(target);
        return;
      }

      goToStep(target);
    } catch (error) {
      if (error?.code === "DUPLICATE_PRODUCT_CODE") {
        setProductCodeError(error.message || "This product code already exists. Please try a different product code.");
      } else {
        reportSaveError(error, "Failed to continue to the next step.", setStepError);
      }
      if (import.meta.env?.DEV) {
        console.error("Product wizard step save failed:", error);
      }
    } finally {
      setStepSaving(false);
    }
  };

  const handleSubmit = async ({ after } = {}) => {
    setSubmitError("");
    setStepError("");
    setValidationAttempted(true);
    if (hasValidationIssues) {
      setShowValidationModal(true);
      return;
    }
    setSubmitAfter(after || "");
    setSubmitLoading(true);
    try {
      let productId = draftId;
      const categoryId = await ensureCategoryId();
      const draftResult = await onSaveDraft?.({ ...basic, category_id: categoryId }, productId);
      productId = draftResult?.product?.id || productId;
      if (!productId) {
        setSubmitError("Product draft was not created.");
        return;
      }
      setDraftId(productId);

      const newFiles = images.filter((img) => !img.uploaded).map((img) => img.file);
      if (newFiles.length > 0 || removedImageIds.length > 0) {
        const totalBytes = newFiles.reduce((sum, file) => sum + (file.size || 0), 0);
        if (totalBytes > MAX_UPLOAD_BATCH_BYTES) {
          setSubmitError(
            `These images total ${formatSizeKb(totalBytes / 1024)}, which is over the ${formatSizeKb((MAX_UPLOAD_BATCH_BYTES / 1024))} combined upload limit. Remove an image or use smaller files, then try again.`
          );
          return;
        }
        const imageResult = await onUploadImages?.(productId, newFiles, removedImageIds);
        if (!imageResult?.ok) {
          setSubmitError(imageResult?.message || "Failed to upload images.");
          return;
        }
        setImages((prev) => prev.map((img) => ({ ...img, uploaded: true })));
        setRemovedImageIds([]);
      }

      const nonNeg = (value, parser) => {
        const parsed = value ? parser(value) : 0;
        return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
      };
      const billingType = deriveBillingType(typeChoice, subscription);
      if (!billingType) {
        setSubmitError(SUBSCRIPTION_BILLING_TYPE_MESSAGE);
        return;
      }
      const pricingPayload = {
        mrp: nonNeg(pricing.mrp, parseFloat),
        discount_pct: Math.min(100, nonNeg(pricing.discount_pct, parseFloat)),
        transport_fee: nonNeg(pricing.transport_fee, parseFloat),
        gst_pct: pricing.gst_pct ? parseFloat(pricing.gst_pct) : 18,
        member_price: pricing.member_price ? Math.max(0, parseFloat(pricing.member_price)) : null,
        billing_type: billingType,
      };
      const pricingResult = await onSavePricing?.(productId, pricingPayload);
      if (!pricingResult?.ok) {
        setSubmitError(pricingResult?.message || "Failed to save pricing.");
        return;
      }
      const priceId = pricingResult?.price?.id ?? savedPriceId;
      setSavedPriceId(priceId);

      const finalizeResult =
        mode === "edit"
          ? await onProductUpdated?.(productId)
          : await onProductCreated?.(productId);
      if (!finalizeResult?.ok) {
        setSubmitError(finalizeResult?.message || "Failed to save product.");
        return;
      }
      if (typeChoice === "subscription") {
        const durationUnit = SUBSCRIPTION_DURATION_OPTIONS.has(subscription.duration_unit)
          ? subscription.duration_unit
          : "month";
        const subscriptionPayload = {
          price_id: priceId,
          duration: durationUnit === "lifetime" ? null : subscription.duration || null,
          duration_unit: durationUnit,
          custom_duration_days: durationUnit === "days" ? subscription.custom_duration_days || null : null,
          auto_renewal: Boolean(subscription.auto_renewal),
          max_renewal_count: subscription.auto_renewal ? subscription.max_renewal_count || null : null,
        };
        const subscriptionResult = await api.saveProductSubscription(productId, subscriptionPayload);
        if (!subscriptionResult?.ok) {
          setSubmitError(subscriptionResult?.message || "Failed to save subscription.");
          return;
        }
      } else if (mode === "edit" && creationMode === "subscription" && existingSubscriptionId) {
        // Switched away from Subscription during this edit — deactivate the old
        // subscription row instead of leaving it active-but-orphaned.
        const deactivateResult = await api.deactivateProductSubscription(productId, existingSubscriptionId);
        if (!deactivateResult?.ok) {
          setSubmitError(deactivateResult?.message || "Failed to update subscription.");
          return;
        }
      }
      setProductSaved(true);
      if (after === "skip") {
        handleSkipSpecifications();
      } else if (after === "details") {
        handleAddSpecifications();
      } else {
        setShowSavedSpecsPrompt(true);
      }
    } catch (error) {
      reportSaveError(error, "Failed to save product.", setSubmitError);
      if (import.meta.env?.DEV) {
        console.error("Product wizard submit failed:", error);
      }
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleCategoryCreate = async () => {
    const name = categoryName.trim();
    if (!name) return;
    const normalizedName = normalizeCategoryName(name);
    const parentId = parentCategoryId ? String(parentCategoryId) : null;

    const duplicate = categories.some((cat) => {
      const sameParent =
        (cat.parent_id == null ? null : String(cat.parent_id)) === parentId;
      return sameParent && normalizeCategoryName(cat.name) === normalizedName;
    });

    if (duplicate) {
      setCategorySaveError("This category already exists under the selected parent.");
      return;
    }

    setCategorySaveLoading(true);
    setCategorySaveError("");
    const result = await onAddCategory?.({
      name,
      parentId,
      imageFile: categoryImageFile,
    });
    if (!result?.ok) {
      setCategorySaveError(result?.message || "Failed to add category.");
      setCategorySaveLoading(false);
      return;
    }
    setCategories((prev) => [...prev, { id: result.id, name, parent_id: parentId }]);
    setCategoryName("");
    setParentCategoryId("");
    setCategoryImageFile(null);
    setCategoryImageInputKey((k) => k + 1);
    setCategorySaveLoading(false);
    toast.success("Category created successfully.", {
      position: "top-center",
      autoClose: 3000,
      hideProgressBar: false,
      closeOnClick: true,
      pauseOnHover: true,
      draggable: true,
      theme: "light",
    });
    applyCategory(result.id);
  };

  const applyCategory = (id) => {
    updateBasic("category_id", String(id));
    setShowCategoryManager(false);
  };

  const closeCategoryManager = () => {
    setShowCategoryManager(false);
    setCategorySaveError("");
  };

  // Only close a modal when the press *starts and ends* on the backdrop —
  // otherwise a text-select drag that starts inside the modal and ends up
  // past its edge gets misread as a click on the backdrop (the click event's
  // target is the nearest common ancestor, i.e. the backdrop itself), closing
  // the modal mid-selection.
  const overlayPressStartedOnBackdrop = useRef(false);
  const handleOverlayMouseDown = (e) => {
    overlayPressStartedOnBackdrop.current = e.target === e.currentTarget;
  };
  const handleOverlayClick = (e, onClose) => {
    if (overlayPressStartedOnBackdrop.current && e.target === e.currentTarget) {
      onClose();
    }
  };

  const openAttributeManager = (rowIndex) => {
    setAttributeManagerRow(rowIndex);
    setNewAttributeName("");
    setNewAttributeType("display");
    setAttributeSaveError("");
  };

  const closeAttributeManager = () => {
    setAttributeManagerRow(null);
    setNewAttributeName("");
    setNewAttributeType("display");
    setAttributeSaveError("");
  };

  const handleAttributeCreate = async () => {
    const name = newAttributeName.trim();
    if (!name) return;

    const duplicate = attributes.some((a) => a.attribute_name.trim().toLowerCase() === name.toLowerCase());
    if (duplicate) {
      setAttributeSaveError("This specification already exists for the selected category.");
      return;
    }

    setAttributeSaveLoading(true);
    setAttributeSaveError("");
    try {
      const result = await api.createAttribute(basic.category_id, name, newAttributeType);
      if (!result.ok) {
        setAttributeSaveError(result.message || "Failed to add specification.");
        setAttributeSaveLoading(false);
        return;
      }
      setAttributesMaster((prev) => [...prev, result.attribute]);
      updateSpec(attributeManagerRow, "attribute_id", String(result.attribute.id));
      setAttributeSaveLoading(false);
      closeAttributeManager();
    } catch (error) {
      setAttributeSaveError(error.message);
      setAttributeSaveLoading(false);
    }
  };

  const resetForm = () => {
    setSubmitted(false);
    setProductSaved(false);
    setShowSavedSpecsPrompt(false);
    goToStep(1);
    setBasic(EMPTY_BASIC);
    setPricing(EMPTY_PRICING);
    setSpecs([{ attribute_id: "", value: "" }]);
    setRemovedSpecIds([]);
    setImages([]);
    setRemovedImageIds([]);
    setDraftId(null);
    setStepError("");
    setProductCodeError("");
    setValidationAttempted(false);
    setShowValidationModal(false);
  };

  const handleSkipSpecifications = () => {
    setShowSavedSpecsPrompt(false);
    if (onGoToProductList) {
      onGoToProductList();
      return;
    }
    onCloseEditor?.();
  };

  const handleAddSpecifications = () => {
    setShowSavedSpecsPrompt(false);
    goToStep(3);
  };

  // Re-saves the fields shown on the specifications card (type, code, position, delivery fee, discount).
  const saveProductDetails = async () => {
    const billingType = deriveBillingType(typeChoice, subscription);
    if (!billingType) {
      setSubmitError(SUBSCRIPTION_BILLING_TYPE_MESSAGE);
      return false;
    }
    try {
      const categoryId = await ensureCategoryId();
      await onSaveDraft?.({ ...basic, category_id: categoryId }, draftId);
    } catch (error) {
      if (error?.code === "DUPLICATE_PRODUCT_CODE") {
        setProductCodeError(error.message || "This product code already exists. Please try a different product code.");
      } else {
        reportSaveError(error, "Failed to save product details.", setSubmitError);
      }
      return false;
    }
    const nonNeg = (value) => {
      const parsed = value ? parseFloat(value) : 0;
      return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
    };
    const pricingResult = await onSavePricing?.(draftId, {
      mrp: nonNeg(pricing.mrp),
      discount_pct: Math.min(100, nonNeg(pricing.discount_pct)),
      transport_fee: nonNeg(pricing.transport_fee),
      gst_pct: pricing.gst_pct ? parseFloat(pricing.gst_pct) : 18,
      member_price: pricing.member_price ? Math.max(0, parseFloat(pricing.member_price)) : null,
      billing_type: billingType,
    });
    if (!pricingResult?.ok) {
      setSubmitError(pricingResult?.message || "Failed to save pricing.");
      return false;
    }
    const priceId = pricingResult?.price?.id ?? savedPriceId;
    setSavedPriceId(priceId);
    if (typeChoice === "subscription") {
      const durationUnit = SUBSCRIPTION_DURATION_OPTIONS.has(subscription.duration_unit) ? subscription.duration_unit : "month";
      const subscriptionResult = await api.saveProductSubscription(draftId, {
        price_id: priceId,
        duration: subscription.duration || null,
        duration_unit: durationUnit,
        custom_duration_days: null,
        auto_renewal: Boolean(subscription.auto_renewal),
        max_renewal_count: subscription.auto_renewal ? subscription.max_renewal_count || null : null,
      });
      if (!subscriptionResult?.ok) {
        setSubmitError(subscriptionResult?.message || "Failed to save subscription.");
        return false;
      }
    }
    return true;
  };

  const closePreview = () => setShowPreview(false);

  const openVariants = () => {
    if (!draftId) return;
    onAddVariant?.(draftId);
  };

  const handleSaveSpecificationsAndFinish = async () => {
    setSubmitLoading(true);
    setSubmitError("");
    setStepError("");
    try {
      if (!productSaved || !draftId) {
        setStepError("Save the product from the Review step before adding specifications.");
        return;
      }
      const detailsSaved = await saveProductDetails();
      if (!detailsSaved) return;
      const specsSaved = await saveSpecifications({ finalSubmit: true });
      if (!specsSaved) return;
      toast.success("Specifications saved successfully.", {
        position: "top-center",
        autoClose: 2500,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        theme: "light",
      });
      // Land on the Review screen, which carries the Add / View variants button.
      goToStep(2);
      setFinalReview(true);
    } catch (error) {
      reportSaveError(error, "Failed to save specifications.", setSubmitError);
      if (import.meta.env?.DEV) {
        console.error("Product wizard specification save failed:", error);
      }
    } finally {
      setSubmitLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="wizard-container">
        <div className="success-card">
          <div className="success-icon">✓</div>
          <h2>{mode === "edit" ? "Product Updated Successfully!" : "Product Created Successfully!"}</h2>
          <p><strong>{basic.product_name}</strong> has been saved to your catalog.</p>
          {mode === "edit" ? (
            <button className="btn-primary" onClick={() => onCloseEditor?.()} type="button">
              Back to Product List
            </button>
          ) : (
            <button className="btn-primary" onClick={resetForm} type="button">+ Add New Product</button>
          )}
        </div>
      </div>
    );
  }

  const STEP_NAMES = ["Basics", "Review"];
  const FLOW_STEPS = STEP_NAMES.length;
  const isSpecStep = step === 3;
  const stepIsValid = (n) => (validationIssues[n] || []).length === 0;
  const nextDisabled = stepSaving || (step <= 1 && !stepIsValid(step));
  const typeNoun = typeChoice === "subscription" ? "subscription" : "product";
  const priceBreakdown = calcBreakdown(pricing);
  const memberPriceValue = pricing.member_price ? parseFloat(pricing.member_price) : null;
  const fieldError = (text) => (text ? <div className="pw2-error">{text}</div> : null);
  const notSet = (value) => (String(value ?? "").trim() ? value : <span className="pw2-notset">Not set</span>);
  // Review-screen shortcut to the variants page; only once the product exists.
  const variantsButton = draftId && !isVariantProduct ? (
    finalReview ? (
      <button type="button" className="pw2-rv-preview" onClick={openVariants}>
        <Plus size={14} aria-hidden="true" />
        Add variant
      </button>
    ) : variantCount > 0 ? (
      <button type="button" className="pw2-rv-preview" onClick={openVariants}>
        <Layers size={14} aria-hidden="true" />
        View variants
      </button>
    ) : null
  ) : null;
  // Saved specifications grouped per attribute for the Final review ("M, L, XL" in one line).
  const reviewSpecs = [];
  for (const spec of specs) {
    const value = String(spec.value || "").trim();
    if (!spec.attribute_id || !value) continue;
    let item = reviewSpecs.find((entry) => entry.attributeId === String(spec.attribute_id));
    if (!item) {
      const attr = attributesMaster.find((a) => String(a.id) === String(spec.attribute_id));
      item = { attributeId: String(spec.attribute_id), name: attr?.attribute_name || "Attribute", values: [] };
      reviewSpecs.push(item);
    }
    if (!item.values.some((existing) => existing.toLowerCase() === value.toLowerCase())) item.values.push(value);
  }
  const bottomError = stepError || submitError || (categoriesError ? `Categories could not be loaded: ${categoriesError}` : "");

  const makeMainImage = (index) =>
    setImages((prev) => (index <= 0 || index >= prev.length ? prev : [prev[index], ...prev.filter((_, idx) => idx !== index)]));
  const removeImageAt = (index, { confirmed = false } = {}) => {
    const img = images[index];
    if (!img) return;
    // Removing the only photo leaves the product without one, so ask first.
    if (images.length === 1 && !confirmed) {
      setConfirmRemoveLastImage(true);
      return;
    }
    if (img.existing && img.id) {
      setRemovedImageIds((prev) => (prev.includes(img.id) ? prev : [...prev, img.id]));
    }
    if (!img.existing && img.previewUrl) URL.revokeObjectURL(img.previewUrl);
    setImages((prev) => prev.filter((_, idx) => idx !== index));
  };

  const themeColorForWizard = getLoaderColor();
  const wizardThemeStyle = themeColorForWizard
    ? { "--ta": themeColorForWizard, "--ta-text": readableTextOn(themeColorForWizard) }
    : undefined;

  return (
    <div className="pw2" style={wizardThemeStyle}>
      {/* ── Step 1: Basics ── */}
      {step === 1 && (
        <section className="pw2-card pw2-card-basics">
          <h2>Basic info</h2>
          {variantCount > 0 ? (
            <button type="button" className="pw2-rv-preview pw2-basics-variants" onClick={openVariants}>
              <Layers size={14} aria-hidden="true" />
              View variants
            </button>
          ) : null}

          <label className="pw2-field">
            <span>
              {typeChoice === "subscription" ? "Subscription name" : "Product name"} <em>*</em>
            </span>
            <input
              className={`pw2-input ${hasFieldIssue(1, "product_name") ? "bad" : ""}`}
              placeholder="e.g. Mini skirts"
              value={basic.product_name}
              onChange={(e) => updateBasic("product_name", e.target.value)}
            />
            {hasFieldIssue(1, "product_name") ? fieldError("Product name is required.") : null}
          </label>

          <div className="pw2-field">
            <span>
              Category <small>· optional</small>
            </span>
            <CategoryDropdown
              value={basic.category_id || (findAllCategory() ? String(findAllCategory().id) : "")}
              defaultLabel={`${DEFAULT_CATEGORY_NAME} (default)`}
              groups={[
                { label: "Main categories", options: categoryOptionGroups.roots.map((c) => ({ value: String(c.id), label: c.label })) },
                { label: "Sub-categories", options: categoryOptionGroups.children.map((c) => ({ value: String(c.id), label: c.label })) },
              ].filter((group) => group.options.length > 0)}
              onSelect={handleCategorySelect}
              actionLabel="Add category"
              onAction={() => handleCategorySelect(ADD_CATEGORY_OPTION)}
            />
          </div>

          <div className="pw2-field pw2-span-all">
            <span className="pw2-section-title">
              Photos <em>*</em>
            </span>
            <div className="pw2-photos">
              {images.map((img, i) => {
                const sizeLabel = img.file ? formatSizeKb(img.file.size / 1024) : formatSizeKb(img.imageSizeKb);
                return (
                  <div key={img.id ?? img.previewUrl ?? i} className={i === 0 ? "pw2-photo main" : "pw2-photo"}>
                    <img src={img.previewUrl} alt={`Photo ${i + 1}`} />
                    {i === 0 ? (
                      <span className="pw2-photo-tag">Main</span>
                    ) : (
                      <button type="button" className="pw2-photo-set" onClick={() => makeMainImage(i)}>
                        Set main
                      </button>
                    )}
                    <button type="button" className="pw2-photo-remove" onClick={() => removeImageAt(i)} aria-label={`Remove photo ${i + 1}`}>
                      <X size={14} />
                    </button>
                    {sizeLabel ? <span className="pw2-photo-size">{sizeLabel}</span> : null}
                  </div>
                );
              })}
              <label className="pw2-photo add">
                <input type="file" multiple accept="image/*" onChange={handleImageUpload} hidden />
                <Plus size={22} aria-hidden="true" />
                <span>Add photo</span>
              </label>
            </div>
            {hasFieldIssue(1, "images") ? fieldError("Add at least one photo.") : null}
          </div>

          <div className="pw2-field pw2-span-all pw2-price-block">
            <span className="pw2-section-title">Price</span>
            <p className="pw2-hint">Enter the price. We work out the total for you.</p>
            <div className="pw2-price-top">
              <label className="pw2-field">
                <span>
                  MRP (Rs) <em>*</em>
                </span>
                <input
                  className={`pw2-input ${hasFieldIssue(1, "mrp") ? "bad" : ""}`}
                  type="number"
                  min="0"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={pricing.mrp}
                  onKeyDown={blockNonNumericKeys}
                  onPaste={blockNonNumericPaste}
                  onChange={(e) => updatePricingNonNegative("mrp", e.target.value)}
                />
                {hasFieldIssue(1, "mrp") ? fieldError("MRP is required.") : null}
              </label>
              <div className="pw2-field">
                <span>GST rate</span>
                <div className="pw2-gst" role="radiogroup" aria-label="GST rate">
                  {GST_OPTIONS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      role="radio"
                      aria-checked={String(g) === String(pricing.gst_pct)}
                      className={String(g) === String(pricing.gst_pct) ? "active" : ""}
                      onClick={() => updatePricing("gst_pct", String(g))}
                    >
                      {g}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {typeChoice === "subscription" && (
              <div className="pw2-subbox">
                <h3>Subscription</h3>
                <div className="pw2-grid2">
                  <div className="pw2-field">
                    <span>Duration unit</span>
                    <CategoryDropdown
                      ariaLabel="Duration unit"
                      value={subscription.duration_unit}
                      includeDefault={false}
                      searchable={false}
                      groups={DURATION_UNIT_GROUPS}
                      onSelect={(value) => setSubscription((p) => ({ ...p, duration_unit: value }))}
                    />
                  </div>
                  <label className="pw2-field">
                    <span>
                      Duration <em>*</em>
                    </span>
                    <input
                      className={`pw2-input ${hasFieldIssue(1, "subscription_duration") ? "bad" : ""}`}
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      placeholder={subscription.duration_unit === "year" ? "1, 2 or 3" : "1, 3, 6 or 12"}
                      value={subscription.duration}
                      onChange={(e) => setSubscription((p) => ({ ...p, duration: e.target.value }))}
                    />
                  </label>
                  <div className="pw2-field">
                    <span>Auto renewal</span>
                    <CategoryDropdown
                      ariaLabel="Auto renewal"
                      value={subscription.auto_renewal ? "yes" : "no"}
                      includeDefault={false}
                      searchable={false}
                      groups={AUTO_RENEWAL_GROUPS}
                      onSelect={(value) => setSubscription((p) => ({ ...p, auto_renewal: value === "yes" }))}
                    />
                  </div>
                  {subscription.auto_renewal && (
                    <label className="pw2-field">
                      <span>
                        Max renewals <small>· optional</small>
                      </span>
                      <input
                        className="pw2-input"
                        type="number"
                        min="1"
                        inputMode="numeric"
                        placeholder="e.g. 12"
                        value={subscription.max_renewal_count}
                        onChange={(e) => setSubscription((p) => ({ ...p, max_renewal_count: e.target.value }))}
                      />
                    </label>
                  )}
                </div>
                {subscription.duration && !deriveBillingType(typeChoice, subscription)
                  ? fieldError(SUBSCRIPTION_BILLING_TYPE_MESSAGE)
                  : hasFieldIssue(1, "subscription_duration")
                    ? fieldError(validationIssues[1].find((issue) => issue.field === "subscription_duration")?.message)
                    : null}
              </div>
            )}

            <div className="pw2-breakdown">
              <div className="pw2-b-row">
                <span>MRP</span>
                <strong>Rs {priceBreakdown.mrp.toFixed(2)}</strong>
              </div>
              {priceBreakdown.discAmt > 0 ? (
                <div className="pw2-b-row deduct">
                  <span>Discount ({pricing.discount_pct}%)</span>
                  <strong>− Rs {priceBreakdown.discAmt.toFixed(2)}</strong>
                </div>
              ) : null}
              <div className="pw2-b-row">
                <span>GST ({pricing.gst_pct}%)</span>
                <strong>+ Rs {priceBreakdown.gstAmt.toFixed(2)}</strong>
              </div>
              {priceBreakdown.transport > 0 ? (
                <div className="pw2-b-row">
                  <span>Delivery fee</span>
                  <strong>+ Rs {priceBreakdown.transport.toFixed(2)}</strong>
                </div>
              ) : null}
              <div className="pw2-b-total">
                <span>Customer pays</span>
                <strong>Rs {priceBreakdown.total.toFixed(2)}</strong>
              </div>
              {memberPriceValue ? (
                <p className="pw2-b-member">Members with the special rate pay Rs {memberPriceValue.toFixed(2)}</p>
              ) : null}
            </div>
          </div>
        </section>
      )}

      {/* ── Step 2: Review ── */}
      {step === 2 && (
        <>
        <section className="pw2-card pw2-mobile-only">
          <h2>{finalReview ? "Final review" : "Check and save"}</h2>
          <p className="pw2-hint">Tap Edit to change anything.</p>
          {variantsButton}

          {validationStepSummaries.length > 0 && (
            <div className="pw2-missing">
              <strong>Still needed</strong>
              <div>
                {validationStepSummaries.map((item) => (
                  <button key={item.stepNumber} type="button" onClick={() => goToStep(item.stepNumber)}>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pw2-review">
            <div className="pw2-review-row">
              <div className="pw2-review-copy">
                <span className="pw2-review-label">Basic info</span>
                <strong>{notSet(basic.product_name)}</strong>
                <span>
                  {selectedCatName === "-" ? "No category" : selectedCatName} · {typeChoice === "subscription" ? "Subscription" : "Product"}
                </span>
                <span>
                  Code: {basic.code || "Not set"} · Position: {basic.sort_order || "Not set"}
                </span>
              </div>
              <button type="button" className="pw2-edit" onClick={() => goToStep(1)}>
                Edit
              </button>
            </div>

            <div className="pw2-review-row">
              <div className="pw2-review-copy">
                <span className="pw2-review-label">Photos · {images.length}</span>
                {images.length ? (
                  <div className="pw2-review-thumbs">
                    {images.map((img, i) => (
                      <img key={img.id ?? img.previewUrl ?? i} src={img.previewUrl} alt={`Photo ${i + 1}`} />
                    ))}
                  </div>
                ) : (
                  <span className="pw2-notset">Not set</span>
                )}
              </div>
              <button type="button" className="pw2-edit" onClick={() => goToStep(1)}>
                Edit
              </button>
            </div>

            <div className="pw2-review-row">
              <div className="pw2-review-copy">
                <span className="pw2-review-label">Price</span>
                {priceBreakdown.mrp ? (
                  <>
                    <strong className="pw2-review-total">Rs {priceBreakdown.total.toFixed(2)}</strong>
                    <span>
                      MRP Rs {priceBreakdown.mrp.toFixed(2)} + GST {pricing.gst_pct}%
                    </span>
                    {typeChoice === "subscription" ? (
                      <span>
                        Every {subscription.duration || "?"} {subscription.duration_unit || "month"}
                        {subscription.auto_renewal ? " · auto renews" : ""}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="pw2-notset">Not set</span>
                )}
              </div>
              <button type="button" className="pw2-edit" onClick={() => goToStep(1)}>
                Edit
              </button>
            </div>

            {finalReview && reviewSpecs.length > 0 ? (
              <div className="pw2-review-row">
                <div className="pw2-review-copy">
                  <span className="pw2-review-label">Specifications</span>
                  {reviewSpecs.map((item) => (
                    <span key={item.attributeId}>
                      {item.name}: <strong>{item.values.join(", ")}</strong>
                    </span>
                  ))}
                </div>
                <button type="button" className="pw2-edit" onClick={() => goToStep(3)}>
                  Edit
                </button>
              </div>
            ) : null}
          </div>
        </section>

        <div className="pw2-rv pw2-desk-only">
          <div className="pw2-rv-grid">
          <div className="pw2-rv-head">
            <div>
              <h2>{finalReview ? "Final review" : "Review"}</h2>
              <p>A quick view of the product</p>
            </div>
            <div className="pw2-rv-head-actions">
              {variantsButton}
              <button
                type="button"
                className="pw2-rv-preview"
                onClick={() => setShowPreview(true)}
              >
                <Eye size={14} aria-hidden="true" />
                Preview
              </button>
              <button type="button" className="pw2-rv-edit" onClick={() => goToStep(1)}>
                <Pencil size={14} aria-hidden="true" />
                Edit
              </button>
            </div>
          </div>

          {validationStepSummaries.length > 0 && (
            <div className="pw2-missing">
              <strong>Still needed</strong>
              <div>
                {validationStepSummaries.map((item) => (
                  <button key={item.stepNumber} type="button" onClick={() => goToStep(item.stepNumber)}>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

            <div className="pw2-rv-card pw2-rv-main">
              <div className="pw2-rv-gallery">
                <div className="pw2-rv-cover">
                  {images[0] ? <img src={images[0].previewUrl} alt="Cover" /> : <ImageIcon size={30} aria-hidden="true" />}
                  <span className="pw2-rv-tag">Cover</span>
                  <span className="pw2-rv-count">{images.length} {images.length === 1 ? "photo" : "photos"}</span>
                </div>
                <div className="pw2-rv-thumbs">
                  {images.slice(0, 3).map((img, i) => (
                    <span key={img.id ?? img.previewUrl ?? i} className={i === 0 ? "pw2-rv-thumb active" : "pw2-rv-thumb"}>
                      <img src={img.previewUrl} alt={`Photo ${i + 1}`} />
                    </span>
                  ))}
                  <button type="button" className="pw2-rv-thumb add" onClick={() => goToStep(1)} aria-label="Add photos">
                    <Plus size={16} aria-hidden="true" />
                  </button>
                </div>
                <small>{images.length} {images.length === 1 ? "photo" : "photos"}</small>
              </div>

              <div className="pw2-rv-info">
                <span className="pw2-rv-kicker">Basic info</span>
                <h3>{notSet(basic.product_name)}</h3>
                <span className="pw2-rv-chip">
                  {selectedCatName === "-" ? DEFAULT_CATEGORY_NAME : selectedCatName} · {typeChoice === "subscription" ? "Subscription" : "Product"}
                </span>
                <dl className="pw2-rv-list">
                  <div>
                    <dt>Code</dt>
                    <dd>{notSet(basic.code)}</dd>
                  </div>
                  <div>
                    <dt>Position</dt>
                    <dd>{notSet(basic.sort_order)}</dd>
                  </div>
                  <div>
                    <dt>Category</dt>
                    <dd>{selectedCatName === "-" ? DEFAULT_CATEGORY_NAME : selectedCatName}</dd>
                  </div>
                </dl>
                {finalReview && reviewSpecs.length > 0 ? (
                  <>
                    <span className="pw2-rv-kicker">Specifications</span>
                    <dl className="pw2-rv-list">
                      {reviewSpecs.map((item) => (
                        <div key={item.attributeId}>
                          <dt>{item.name}</dt>
                          <dd>{item.values.join(", ")}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                ) : null}
              </div>
            </div>

            <aside className="pw2-rv-card pw2-rv-price">
              <span className="pw2-rv-kicker">Price</span>
              {priceBreakdown.mrp ? (
                <>
                  <div className="pw2-rv-row">
                    <span>MRP</span>
                    <strong>₹{priceBreakdown.mrp.toFixed(2)}</strong>
                  </div>
                  <div className="pw2-rv-row">
                    <span>GST {pricing.gst_pct}%</span>
                    <strong>+ ₹{priceBreakdown.gstAmt.toFixed(2)}</strong>
                  </div>
                  <div className="pw2-rv-total">
                    <span>Customer pays</span>
                    <strong>₹{priceBreakdown.total.toFixed(2)}</strong>
                  </div>
                  {typeChoice === "subscription" ? (
                    <span className="pw2-rv-note">
                      Every {subscription.duration || "?"} {subscription.duration_unit || "month"}
                      {subscription.auto_renewal ? " · auto renews" : ""}
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="pw2-notset">Not set</span>
              )}
              <div className={finalReview ? "pw2-rv-actions single" : "pw2-rv-actions"}>
                <button type="button" className={finalReview ? "pw2-rv-btn primary" : "pw2-rv-btn outline"} disabled={submitLoading} onClick={() => handleSubmit({ after: "skip" })}>
                  Done
                </button>
                {finalReview ? null : (
                  <button type="button" className="pw2-rv-btn primary" disabled={submitLoading} onClick={() => handleSubmit({ after: "details" })}>
                    {submitLoading && submitAfter === "details" ? "Opening details…" : (
                      <>
                        <Plus size={15} aria-hidden="true" />
                        Add details
                      </>
                    )}
                  </button>
                )}
              </div>
            </aside>
          </div>
        </div>
        </>
      )}

      {/* ── Optional step: Specifications ── */}
      {step === 3 && (
        <section className="pw2-card">
          <div className="pw2-spec-head">
            <div className="pw2-spec-head-copy">
              <h2>Specifications</h2>
              <p className="pw2-hint">Extra details shown on the product, like Size or Colour.</p>
            </div>
            <div className="pw2-spec-actions">
              <button type="button" className="pw2-rv-preview" onClick={() => setShowPreview(true)}>
                <Eye size={14} aria-hidden="true" />
                Preview
              </button>
              {variantCount > 0 ? (
                <button type="button" className="pw2-rv-preview" onClick={openVariants}>
                  <Layers size={14} aria-hidden="true" />
                  View variants
                </button>
              ) : null}
            </div>
          </div>

          <div className="pw2-field">
            <span>Type</span>
            <div className="pw2-segmented" role="radiogroup" aria-label="Type">
              {[
                ["product", "Product"],
                ["subscription", "Subscription"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={typeChoice === value}
                  className={typeChoice === value ? "active" : ""}
                  onClick={() => setTypeChoice(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {typeChoice === "subscription" && (
            <div className="pw2-row2">
              <div className="pw2-field">
                <span>Duration unit</span>
                <CategoryDropdown
                  ariaLabel="Duration unit"
                  value={subscription.duration_unit}
                  includeDefault={false}
                  searchable={false}
                  groups={[
                    {
                      label: "",
                      options: [
                        { value: "month", label: "Month" },
                        { value: "year", label: "Year" },
                      ],
                    },
                  ]}
                  onSelect={(value) => setSubscription((p) => ({ ...p, duration_unit: value }))}
                />
              </div>
              <label className="pw2-field">
                <span>
                  Duration <em>*</em>
                </span>
                <input
                  className="pw2-input"
                  type="number"
                  min="1"
                  step="1"
                  inputMode="numeric"
                  placeholder={subscription.duration_unit === "year" ? "1, 2 or 3" : "1, 3, 6 or 12"}
                  value={subscription.duration}
                  onChange={(e) => setSubscription((p) => ({ ...p, duration: e.target.value }))}
                />
              </label>
            </div>
          )}

          <div className="pw2-row2">
            <label className="pw2-field">
              <span>
                Code <small>· optional</small>
              </span>
              <input
                className={`pw2-input ${productCodeError ? "bad" : ""}`}
                placeholder="PROD-001"
                value={basic.code}
                onChange={(e) => {
                  updateBasic("code", e.target.value);
                  if (productCodeError) setProductCodeError("");
                }}
              />
              {fieldError(productCodeError)}
            </label>
            <label className="pw2-field">
              <span>
                Position <small>· optional</small>
              </span>
              <input
                className="pw2-input"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                placeholder="1"
                value={basic.sort_order}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value === "") {
                    updateBasic("sort_order", "");
                    return;
                  }
                  const parsed = Number(value);
                  if (Number.isInteger(parsed) && parsed >= 1) {
                    updateBasic("sort_order", String(parsed));
                  }
                }}
              />
            </label>
          </div>

          <div className="pw2-field pw2-span-all pw2-price-block">
            <button type="button" className="pw2-price-head" aria-expanded={priceOpen} onClick={() => setPriceOpen((open) => !open)}>
              <span className="pw2-section-title">Price</span>
              {!priceOpen && priceBreakdown.mrp > 0 ? (
                <span className="pw2-price-summary">
                  Customer pays <strong>Rs {priceBreakdown.total.toFixed(2)}</strong>
                </span>
              ) : null}
              <ChevronDown size={20} aria-hidden="true" className={priceOpen ? "pw2-price-chevron open" : "pw2-price-chevron"} />
            </button>

            {priceOpen ? (
              <>
                <p className="pw2-hint">Enter the price. We work out the total for you.</p>

                <div className="pw2-price-top">
                  <label className="pw2-field">
                    <span>
                      MRP (Rs) <em>*</em>
                    </span>
                    <input
                      className="pw2-input"
                      type="number"
                      min="0"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={pricing.mrp}
                      onKeyDown={blockNonNumericKeys}
                      onPaste={blockNonNumericPaste}
                      onChange={(e) => updatePricingNonNegative("mrp", e.target.value)}
                    />
                  </label>
                  <div className="pw2-field">
                    <span>GST rate</span>
                    <div className="pw2-gst" role="radiogroup" aria-label="GST rate">
                      {GST_OPTIONS.map((g) => (
                        <button
                          key={g}
                          type="button"
                          role="radio"
                          aria-checked={String(g) === String(pricing.gst_pct)}
                          className={String(g) === String(pricing.gst_pct) ? "active" : ""}
                          onClick={() => updatePricing("gst_pct", String(g))}
                        >
                          {g}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pw2-row2">
                  <label className="pw2-field">
                    <span>
                      Delivery fee (Rs) <small>· optional</small>
                    </span>
                    <input
                      className="pw2-input"
                      type="number"
                      min="0"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={pricing.transport_fee}
                      onKeyDown={blockNonNumericKeys}
                      onPaste={blockNonNumericPaste}
                      onChange={(e) => updatePricingNonNegative("transport_fee", e.target.value)}
                    />
                  </label>
                  <label className="pw2-field">
                    <span>
                      Discount (%) <small>· optional</small>
                    </span>
                    <input
                      className="pw2-input"
                      type="number"
                      min="0"
                      max="100"
                      inputMode="decimal"
                      placeholder="0"
                      value={pricing.discount_pct}
                      onKeyDown={blockNonNumericKeys}
                      onPaste={blockNonNumericPaste}
                      onChange={(e) => updatePricingNonNegative("discount_pct", e.target.value, { max: 100 })}
                    />
                  </label>
                </div>

                <div className="pw2-breakdown">
                  <div className="pw2-b-row">
                    <span>MRP</span>
                    <strong>Rs {priceBreakdown.mrp.toFixed(2)}</strong>
                  </div>
                  {priceBreakdown.discAmt > 0 ? (
                    <div className="pw2-b-row deduct">
                      <span>Discount ({pricing.discount_pct}%)</span>
                      <strong>− Rs {priceBreakdown.discAmt.toFixed(2)}</strong>
                    </div>
                  ) : null}
                  <div className="pw2-b-row">
                    <span>GST ({pricing.gst_pct}%)</span>
                    <strong>+ Rs {priceBreakdown.gstAmt.toFixed(2)}</strong>
                  </div>
                  {priceBreakdown.transport > 0 ? (
                    <div className="pw2-b-row">
                      <span>Delivery fee</span>
                      <strong>+ Rs {priceBreakdown.transport.toFixed(2)}</strong>
                    </div>
                  ) : null}
                  <div className="pw2-b-total">
                    <span>Customer pays</span>
                    <strong>Rs {priceBreakdown.total.toFixed(2)}</strong>
                  </div>
                </div>
              </>
            ) : null}
          </div>

          <div className="pw2-specs-heading-row">
            <h3 className="pw2-section-title pw2-specs-heading">Product specifications</h3>
            <button type="button" className="pw2-info-btn" onClick={() => setShowSpecHelp(true)} aria-label="How specifications work">
              <Info size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="pw2-specs">
            {specGroups.map((group, groupIndex) => {
              const i = group.specIndexes[0];
              const spec = specs[i];
              const selectedInactiveAttr =
                spec.attribute_id && !attributes.some((a) => String(a.id) === String(spec.attribute_id))
                  ? attributesMaster.find((a) => String(a.id) === String(spec.attribute_id))
                  : null;

              const attributeSelect = (
                <CategoryDropdown
                  ariaLabel="Specification"
                  value={spec.attribute_id ? String(spec.attribute_id) : ""}
                  defaultLabel={isNarrowScreen ? "Select" : "Select specification"}
                  groups={[
                    {
                      label: "",
                      options: [
                        ...(selectedInactiveAttr
                          ? [{ value: String(selectedInactiveAttr.id), label: `${selectedInactiveAttr.attribute_name} (Inactive)` }]
                          : []),
                        ...attributes
                          .filter(
                            (a) =>
                              String(a.id) === String(spec.attribute_id) ||
                              !specs.some((s, idx) => !group.specIndexes.includes(idx) && String(s.attribute_id) === String(a.id))
                          )
                          .map((a) => ({ value: String(a.id), label: a.attribute_name })),
                      ],
                    },
                  ].filter((g) => g.options.length > 0)}
                  searchPlaceholder="Search specification…"
                  emptyText="No specification found"
                  onSelect={(value) => updateSpec(i, "attribute_id", value)}
                  actionLabel="New specification"
                  onAction={() => openAttributeManager(i)}
                />
              );

              // The only row can't be deleted, but once a specification is picked it can be reset to the empty state.
              const isOnlyRow = specGroups.length === 1;
              const resetOnlyRow = () => {
                setStepError("");
                specs.forEach(rememberRemovedSpec);
                setSpecs([{ attribute_id: "", value: "" }]);
                setChipDrafts({});
              };
              const removeButton =
                !isOnlyRow || spec.attribute_id ? (
                  <button
                    type="button"
                    className="pw2-trash"
                    aria-label={isOnlyRow ? "Clear this detail" : "Remove this detail"}
                    onClick={() => {
                      if (isOnlyRow) resetOnlyRow();
                      else if (group.isMultiselect) removeSpecIndexes(group.specIndexes);
                      else removeSpec(i);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                ) : (
                  <span className="pw2-trash-gap" aria-hidden="true" />
                );

              if (!group.isMultiselect) {
                return (
                  <div className="pw2-spec-row" key={groupIndex}>
                    {attributeSelect}
                    <input
                      className="pw2-input"
                      placeholder="Value"
                      value={spec.value}
                      list={`attr-value-suggestions-${spec.attribute_id || i}`}
                      onChange={(e) => updateSpec(i, "value", e.target.value)}
                    />
                    <datalist id={`attr-value-suggestions-${spec.attribute_id || i}`}>
                      {(attributeValueSuggestions[spec.attribute_id] || []).map((value) => (
                        <option key={value} value={value} />
                      ))}
                    </datalist>
                    {removeButton}
                  </div>
                );
              }

              const attributeId = spec.attribute_id;
              const chipValues = group.specIndexes
                .map((idx) => ({ idx, value: specs[idx].value }))
                .filter((entry) => entry.value.trim() !== "");
              const draftValue = chipDrafts[attributeId] || "";

              return (
                <div className="pw2-spec-row multi" key={groupIndex}>
                  {attributeSelect}
                  <div className="pw2-chipfield">
                    <input
                      className="pw2-input"
                      placeholder="Type a value, press Enter"
                      value={`${chipValues.map((entry) => entry.value.trim()).join(", ")}${chipValues.length && (draftValue || focusedChipAttr === attributeId) ? ", " : ""}${draftValue}`}
                      onFocus={() => setFocusedChipAttr(attributeId)}
                      onBlur={() => setFocusedChipAttr(null)}
                      list={`attr-value-suggestions-${attributeId}`}
                      onChange={(e) => syncSpecValues(attributeId, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSpecChip(attributeId, draftValue);
                        } else if (e.key === "Backspace" && !draftValue && chipValues.length) {
                          // Pull the last value back into the draft so it can be edited.
                          e.preventDefault();
                          const last = chipValues[chipValues.length - 1];
                          if (chipValues.length === 1) {
                            // Last value: keep an empty row so the attribute row stays on screen.
                            rememberRemovedSpec(specs[last.idx]);
                            setSpecs((prev) => prev.map((s, idx) => (idx === last.idx ? { attribute_id: s.attribute_id, value: "" } : s)));
                          } else {
                            removeSpec(last.idx);
                          }
                          setChipDrafts((prev) => ({ ...prev, [attributeId]: last.value.trim() }));
                        }
                      }}
                    />
                    <datalist id={`attr-value-suggestions-${attributeId}`}>
                      {(attributeValueSuggestions[attributeId] || []).map((value) => (
                        <option key={value} value={value} />
                      ))}
                    </datalist>
                  </div>
                  {removeButton}
                </div>
              );
            })}
          </div>

          <button type="button" className="pw2-add-row" onClick={addSpec}>
            <Plus size={16} aria-hidden="true" />
            Add another detail
          </button>
        </section>
      )}

      {bottomError ? <div className="pw2-error pw2-error-block">{bottomError}</div> : null}

      {/* ── Bottom bar ── */}
      <div className={`pw2-bar ${step === 2 ? "pw2-bar--review" : ""}`}>
        {isSpecStep ? (
          <>
            <button type="button" className="pw2-btn outline" onClick={handleSkipSpecifications} disabled={submitLoading}>
              Skip
            </button>
            <button type="button" className="pw2-btn primary" onClick={handleSaveSpecificationsAndFinish} disabled={submitLoading}>
              {submitLoading ? "Saving…" : "Save details"}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="pw2-btn outline"
              onClick={() => {
                if (step > 1) {
                  goToStep(step - 1);
                  return;
                }
                onCloseEditor?.();
              }}
              disabled={stepSaving || submitLoading}
            >
              {step > 1 ? "Back" : "Cancel"}
            </button>
            {step < 2 ? (
              <button type="button" className="pw2-btn primary" disabled={nextDisabled} onClick={() => goNext()}>
                {stepSaving ? "Saving…" : "Save"}
                {!stepSaving ? <Check size={18} aria-hidden="true" /> : null}
              </button>
            ) : (
              <button type="button" className="pw2-btn success" disabled={submitLoading} onClick={handleSubmit}>
                {submitLoading ? (
                  "Saving…"
                ) : (
                  <>
                    <Check size={18} aria-hidden="true" />
                    {productSaved ? "Save again" : `Save ${typeNoun}`}
                  </>
                )}
              </button>
            )}
          </>
        )}
      </div>

      {showPreview && (
        <div className="pw2-overlay" role="presentation" onClick={closePreview}>
          <div className="pw2-modal pw2-preview" role="dialog" aria-modal="true" aria-label="Product preview" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="pw2-preview-close" onClick={closePreview} aria-label="Close preview">
              <X size={16} aria-hidden="true" />
            </button>
            <ThemeLivePreview
              themeConfig={previewTheme?.theme_config}
              animations={previewTheme?.animations}
              lockView
              productPreview={{
                name: basic.product_name,
                images: images.map((img) => img.previewUrl).filter(Boolean),
                category: selectedCatName === "-" ? DEFAULT_CATEGORY_NAME : selectedCatName,
                price: priceBreakdown.mrp || null,
              }}
            />
          </div>
        </div>
      )}

      {showSpecHelp && (
        <div className="pw2-overlay" role="presentation" onClick={() => setShowSpecHelp(false)}>
          <div className="pw2-modal pw2-help" role="dialog" aria-modal="true" aria-labelledby="spec-help-title" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="pw2-preview-close" onClick={() => setShowSpecHelp(false)} aria-label="Close">
              <X size={16} aria-hidden="true" />
            </button>
            <h3 id="spec-help-title">How specifications work</h3>
            <p>Specifications are extra details shown on the product, like Size, Colour or Material.</p>

            <h4>Create a specification</h4>
            <ol>
              <li>Open the <strong>Select specification</strong> dropdown and pick one that already exists.</li>
              <li>Can't find it? Choose <strong>New specification</strong> in the same dropdown, type a name, pick a type and add it.</li>
              <li>Enter its value in the box next to it. Use <strong>Add another detail</strong> to add more specifications.</li>
            </ol>

            <h4>Types</h4>
            <dl>
              <dt>Display</dt>
              <dd>One value, shown on the product as plain information. Example: Material → Cotton.</dd>
              <dt>Select</dt>
              <dd>A list of values the customer chooses one from. Add each value and press Enter. Example: Size → S, M, L.</dd>
              <dt>Multiselect</dt>
              <dd>A list of values the customer can choose several from. Add each value and press Enter. Example: Extras → Gift wrap, Greeting card.</dd>
            </dl>
            <button type="button" className="pw2-btn primary" onClick={() => setShowSpecHelp(false)}>
              Got it
            </button>
          </div>
        </div>
      )}

      {showValidationModal && (
        <div className="pw2-overlay" role="presentation">
          <div className="pw2-modal" role="dialog" aria-modal="true" aria-labelledby="product-validation-title">
            <span className="pw2-modal-icon warn" aria-hidden="true">!</span>
            <h3 id="product-validation-title">A few things are missing</h3>
            <p>Fill these in before saving.</p>
            <div className="pw2-missing-list">
              {validationStepSummaries.map((item) => (
                <button
                  key={item.stepNumber}
                  type="button"
                  onClick={() => {
                    setShowValidationModal(false);
                    goToStep(item.stepNumber);
                  }}
                >
                  <span>{item.label}</span>
                  <strong>{item.issues.length}</strong>
                </button>
              ))}
            </div>
            <div className="pw2-modal-actions">
              <button type="button" className="pw2-btn outline" onClick={() => setShowValidationModal(false)}>
                Stay here
              </button>
              <button
                type="button"
                className="pw2-btn primary"
                onClick={() => {
                  setShowValidationModal(false);
                  goToStep(validationStepSummaries[0]?.stepNumber || 1);
                }}
              >
                Fix now
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmRemoveLastImage && (
        <div className="pw2-overlay" role="presentation" onClick={() => setConfirmRemoveLastImage(false)}>
          <div className="pw2-modal" role="dialog" aria-modal="true" aria-labelledby="product-remove-photo-title" onClick={(e) => e.stopPropagation()}>
            <span className="pw2-modal-icon warn" aria-hidden="true">!</span>
            <h3 id="product-remove-photo-title">Remove this photo?</h3>
            <p>This is the only photo. A product needs at least one photo before it can be saved.</p>
            <div className="pw2-modal-actions">
              <button type="button" className="pw2-btn outline" onClick={() => setConfirmRemoveLastImage(false)}>
                Keep photo
              </button>
              <button
                type="button"
                className="pw2-btn primary"
                onClick={() => {
                  setConfirmRemoveLastImage(false);
                  removeImageAt(0, { confirmed: true });
                }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {showSavedSpecsPrompt && (
        <div className="pw2-overlay" role="presentation">
          <div className="pw2-modal" role="dialog" aria-modal="true" aria-labelledby="product-saved-title">
            <span className="pw2-modal-icon ok" aria-hidden="true">
              <Check size={28} />
            </span>
            <h3 id="product-saved-title">{mode === "edit" ? "Product updated" : "Product saved"}</h3>
            <p>Want to add details like Size or Colour? You can also do this later.</p>
            <div className="pw2-modal-actions">
              <button type="button" className="pw2-btn outline" onClick={handleSkipSpecifications}>
                Not now
              </button>
              <button type="button" className="pw2-btn primary" onClick={handleAddSpecifications}>
                Add details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Category Manager Modal ── */}
      {cropDraft && (
        <div className="category-modal-overlay crop-overlay">
          <div
            className="category-modal crop-modal"
            style={
              getLoaderColor()
                ? { "--ta": getLoaderColor(), "--ta-text": readableTextOn(getLoaderColor()) }
                : undefined
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="category-modal-header">
              <div>
                <h3>Adjust Product Photo</h3>
                <p>Set the 3:4 product-card crop before upload. The smaller preview shows the detail hero crop.</p>
              </div>
              <button className="category-modal-close" type="button" onClick={cancelCropQueue}>
                x
              </button>
            </div>

            <div className="pw2-crop-switch" role="tablist" aria-label="Preview">
              {[
                ["listing", "Listing 3:4"],
                ["detail", "Detail 4:5"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={cropView === value}
                  className={cropView === value ? "crop-view-toggle-btn active" : "crop-view-toggle-btn"}
                  onClick={() => setCropView(value)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="crop-modal-body pw2-crop-body">
              <div className="crop-editor" hidden={cropView !== "listing"}>
                <div
                  className={`crop-frame crop-frame-list ${isDraggingCrop ? "is-dragging" : ""}`}
                  onPointerDown={handleCropPointerDown}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerEnd}
                  onPointerCancel={handleCropPointerEnd}
                  ref={cropFrameRef}
                  role="presentation"
                >
                  <img className="crop-frame-bg" src={cropDraft.previewUrl} alt="" aria-hidden="true" />
                  <img
                    src={cropDraft.previewUrl}
                    alt="Selected product crop"
                    draggable={false}
                    style={getCropPreviewStyle({
                      ...cropDraft,
                      outputWidth: PRODUCT_IMAGE_WIDTH,
                      outputHeight: PRODUCT_IMAGE_HEIGHT,
                    })}
                  />
                  <div className="crop-shade" />
                  <span className="crop-ratio-label">3:4 listing</span>
                  <span className="crop-edit-badge" aria-hidden="true" title="Drag to move, pinch or scroll to zoom">
                    <Move size={16} />
                  </span>
                </div>
                {/* Sliders are hidden; the crop is adjusted by dragging and wheel/pinch zoom. */}
                <div className="crop-controls" hidden>
                  <label>
                    Horizontal position
                    <input
                      type="range"
                      min="-100"
                      max="100"
                      value={Math.round((cropDraft.offsetX ?? 0) * 100)}
                      onChange={(e) => setCropDraft((prev) => updateCropDraft(prev, { offsetX: Number(e.target.value) / 100 }))}
                    />
                  </label>
                  <label>
                    Vertical position
                    <input
                      type="range"
                      min="-100"
                      max="100"
                      value={Math.round((cropDraft.offsetY ?? 0) * 100)}
                      onChange={(e) => setCropDraft((prev) => updateCropDraft(prev, { offsetY: Number(e.target.value) / 100 }))}
                    />
                  </label>
                  <label>
                    Zoom
                    <input
                      type="range"
                      min={CROP_MIN_ZOOM}
                      max={CROP_MAX_ZOOM}
                      step="0.01"
                      value={cropDraft.zoom}
                      onChange={(e) => setCropDraft((prev) => updateCropDraft(prev, { zoom: Number(e.target.value) }))}
                    />
                  </label>
                </div>
                <div className="crop-guidance">
                  <strong>Upload standard</strong>
                  <span>1200 x 1600 px</span>
                  <span>3:4 portrait</span>
                  <span>Keep product centered with 8-10% breathing room</span>
                </div>
              </div>

              <div className="crop-side-preview" hidden={cropView !== "detail"}>
                <div className="crop-frame crop-frame-detail">
                  <div className="crop-detail-inner">
                    <img className="crop-frame-bg" src={cropDraft.previewUrl} alt="" aria-hidden="true" />
                    <img
                      src={cropDraft.previewUrl}
                      alt="Detail crop preview"
                      draggable={false}
                      style={getCropPreviewStyle({
                        ...cropDraft,
                        outputWidth: PRODUCT_IMAGE_WIDTH,
                        outputHeight: PRODUCT_IMAGE_HEIGHT,
                      })}
                    />
                  </div>
                  <span className="crop-ratio-label">4:5 detail</span>
                </div>
              </div>
            </div>

            <div className="crop-modal-actions">
              <button
                className="crop-reset-btn"
                type="button"
                onClick={() => {
                  cropGestureRef.current.pointers.clear();
                  setIsDraggingCrop(false);
                  setCropDraft((prev) => (prev ? updateCropDraft(prev, { offsetX: 0, offsetY: 0, zoom: 1 }) : prev));
                }}
                disabled={cropSaving || (Number(cropDraft.zoom) === 1 && Number(cropDraft.offsetX || 0) === 0 && Number(cropDraft.offsetY || 0) === 0)}
              >
                <RotateCcw size={15} />
                Reset
              </button>
              <span>{cropQueue.length > 0 ? `${cropQueue.length} more selected` : "Ready to add"}</span>
              <button className="btn-outline" type="button" onClick={cancelCropQueue} disabled={cropSaving}>
                Cancel
              </button>
              <button className="btn-primary" type="button" onClick={confirmProductCrop} disabled={cropSaving}>
                {cropSaving ? "Saving..." : "Save image"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCategoryManager && (
        <div
          className="cpk-overlay"
          onMouseDown={handleOverlayMouseDown}
          onClick={(e) => handleOverlayClick(e, closeCategoryManager)}
        >
          <div className="cpk-modal" role="dialog" aria-modal="true" aria-labelledby="cpk-title" onClick={(e) => e.stopPropagation()}>
            <div className="cpk-head">
              <span className="cpk-head-icon" aria-hidden="true">
                <Folder size={20} />
              </span>
              <div className="cpk-head-text">
                <h3 id="cpk-title">Add a category</h3>
                <p>Create a new category for your products.</p>
              </div>
              <button className="cpk-close" type="button" onClick={closeCategoryManager} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            <div className="cpk-body">
              <div className="cpk-create">
                <div className="cpk-create-head">
                  <span className="cpk-create-plus" aria-hidden="true">
                    <Plus size={14} />
                  </span>
                  <b>New category</b>
                </div>
                <div className="cpk-create-body">
                  <label className={`cpk-img ${categoryImagePreview ? "has-preview" : ""}`}>
                    {categoryImagePreview ? (
                      <>
                        <img src={categoryImagePreview} alt="Category preview" />
                        <button
                          className="cpk-img-remove"
                          type="button"
                          aria-label="Remove image"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setCategoryImageFile(null);
                            setCategoryImageInputKey((k) => k + 1);
                          }}
                        >
                          <X size={12} />
                        </button>
                      </>
                    ) : (
                      <>
                        <ImageIcon size={16} aria-hidden="true" />
                        <span>Add image</span>
                      </>
                    )}
                    <input
                      key={categoryImageInputKey}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        if (file && !file.type.startsWith("image/")) {
                          setCategorySaveError("Only image files are allowed (PNG, JPG). PDF/DOC files cannot be uploaded.");
                          e.target.value = "";
                          setCategoryImageFile(null);
                          return;
                        }
                        if (file && file.size > MAX_IMAGE_BYTES) {
                          setCategorySaveError("Image size must be under 5MB.");
                          e.target.value = "";
                          setCategoryImageFile(null);
                          return;
                        }
                        setCategorySaveError("");
                        setCategoryImageFile(file);
                      }}
                    />
                  </label>
                  <div className="cpk-create-fields">
                    <label className="cpk-field">
                      <span>
                        Name <i>*</i>
                      </span>
                      <input
                        className="cpk-input"
                        placeholder="e.g. Lenses"
                        value={categoryName}
                        maxLength={100}
                        onChange={(e) => setCategoryName(e.target.value)}
                      />
                    </label>
                    <label className="cpk-field">
                      <span>
                        Belongs to <em>(optional)</em>
                      </span>
                      <CategoryParentPicker categories={categories} value={parentCategoryId ? String(parentCategoryId) : ""} onChange={setParentCategoryId} />
                      <small className="cpk-hint">Leave as Main category to create a top-level one.</small>
                    </label>
                  </div>
                </div>
                {categorySaveError && <div className="error-msg">{categorySaveError}</div>}
                <div className="cpk-create-actions">
                  <button className="cpk-btn" type="button" onClick={closeCategoryManager}>
                    Cancel
                  </button>
                  <button
                    className="cpk-btn cpk-add"
                    type="button"
                    disabled={categorySaveLoading || !categoryName.trim()}
                    onClick={handleCategoryCreate}
                  >
                    <Plus size={13} aria-hidden="true" /> {categorySaveLoading ? "Saving…" : "Add category"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── New specification modal ── */}
      {attributeManagerRow !== null && (
        <div className="pw2-overlay" role="presentation" onMouseDown={handleOverlayMouseDown} onClick={(e) => handleOverlayClick(e, closeAttributeManager)}>
          <div className="pw2-modal pw2-newspec" role="dialog" aria-modal="true" aria-labelledby="new-spec-title" onClick={(e) => e.stopPropagation()}>
            <div className="pw2-newspec-head">
              <div>
                <h3 id="new-spec-title">New specification</h3>
                <p>
                  For <strong>{selectedCatName}</strong>. It will be available for every category under{" "}
                  <strong>{selectedRootCategoryName}</strong>.
                </p>
              </div>
              <button type="button" className="pw2-newspec-close" onClick={closeAttributeManager} aria-label="Close">
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <label className="pw2-field">
              <span>
                Name <em>*</em>
              </span>
              <input
                className="pw2-input"
                placeholder="e.g. Size, Colour, Material"
                value={newAttributeName}
                autoFocus
                onChange={(e) => setNewAttributeName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && newAttributeName.trim() && !attributeSaveLoading) handleAttributeCreate();
                }}
              />
            </label>

            <div className="pw2-field">
              <span>Type</span>
              <div className="pw2-newspec-types" role="radiogroup" aria-label="Specification type">
                {ATTRIBUTE_TYPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={newAttributeType === opt.value}
                    className={newAttributeType === opt.value ? "active" : ""}
                    onClick={() => setNewAttributeType(opt.value)}
                  >
                    <strong>{opt.label}</strong>
                    <small>{opt.hint}</small>
                  </button>
                ))}
              </div>
            </div>

            {attributeSaveError ? <div className="pw2-error">{attributeSaveError}</div> : null}

            <div className="pw2-newspec-actions">
              <button type="button" className="pw2-btn outline" onClick={closeAttributeManager}>
                Cancel
              </button>
              <button type="button" className="pw2-btn primary" disabled={attributeSaveLoading || !newAttributeName.trim()} onClick={handleAttributeCreate}>
                {attributeSaveLoading ? "Saving…" : (
                  <>
                    <Plus size={15} aria-hidden="true" />
                    Add specification
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
