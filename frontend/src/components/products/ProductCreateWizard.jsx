import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import { api } from "../../lib/apiClient";
import "./ProductCreateWizard.css";

function formatSizeKb(kb) {
  const size = Number(kb);
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size >= 1024) return `${(size / 1024).toFixed(2)} MB`;
  return `${size.toFixed(size >= 100 ? 0 : 1)} KB`;
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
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
  { value: "display", label: "Display" },
  { value: "select", label: "Select" },
  { value: "multiselect", label: "Multiselect" },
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

// scale = 1 means "just covers the 1200x1600 frame" (the old fixed floor);
// zoom can now go below 1 down to a per-image minZoom, at which the whole
// source image fits inside the frame with nothing cropped off.
function getProductCropAxis({ sourceSize, canvasSize, scale, focusPct }) {
  const renderSize = sourceSize * scale;
  if (renderSize <= canvasSize) {
    // Whole axis fits (or fits exactly) — no crop needed, center it and
    // leave the leftover canvas space blank (letterbox/pillarbox).
    return { sOffset: 0, sSize: sourceSize, dOffset: (canvasSize - renderSize) / 2, dSize: renderSize };
  }
  // Doesn't fit — crop this axis to the visible window and pan via focus %.
  const sSize = canvasSize / scale;
  const center = (focusPct / 100) * sourceSize;
  const sOffset = clamp(center - sSize / 2, 0, Math.max(0, sourceSize - sSize));
  return { sOffset, sSize, dOffset: 0, dSize: canvasSize };
}

async function createCroppedProductImage({ file, previewUrl, focusX, focusY, zoom }) {
  const sourceImage = await loadImageElement(previewUrl);
  const sourceWidth = sourceImage.naturalWidth || sourceImage.width;
  const sourceHeight = sourceImage.naturalHeight || sourceImage.height;
  const coverBaseScale = Math.max(PRODUCT_IMAGE_WIDTH / sourceWidth, PRODUCT_IMAGE_HEIGHT / sourceHeight);
  const scale = coverBaseScale * zoom;

  const x = getProductCropAxis({ sourceSize: sourceWidth, canvasSize: PRODUCT_IMAGE_WIDTH, scale, focusPct: focusX });
  const y = getProductCropAxis({ sourceSize: sourceHeight, canvasSize: PRODUCT_IMAGE_HEIGHT, scale, focusPct: focusY });

  const canvas = document.createElement("canvas");
  canvas.width = PRODUCT_IMAGE_WIDTH;
  canvas.height = PRODUCT_IMAGE_HEIGHT;
  const ctx = canvas.getContext("2d");

  // Zoomed out below cover-scale leaves blank margins on one axis — fill them
  // with a blurred, stretched-to-cover copy of the same image (Instagram-style
  // "fit" backdrop) instead of leaving them blank.
  if (x.dSize < PRODUCT_IMAGE_WIDTH || y.dSize < PRODUCT_IMAGE_HEIGHT) {
    const bg = getProductCropAxis({ sourceSize: sourceWidth, canvasSize: PRODUCT_IMAGE_WIDTH, scale: coverBaseScale, focusPct: focusX });
    const bgY = getProductCropAxis({ sourceSize: sourceHeight, canvasSize: PRODUCT_IMAGE_HEIGHT, scale: coverBaseScale, focusPct: focusY });
    ctx.save();
    ctx.filter = "blur(28px) brightness(0.82)";
    // Oversize slightly so the blur's own edge falloff doesn't reveal a gap.
    const pad = 24;
    ctx.drawImage(
      sourceImage,
      bg.sOffset, bgY.sOffset, bg.sSize, bgY.sSize,
      -pad, -pad, PRODUCT_IMAGE_WIDTH + pad * 2, PRODUCT_IMAGE_HEIGHT + pad * 2,
    );
    ctx.restore();
  }

  ctx.drawImage(sourceImage, x.sOffset, y.sOffset, x.sSize, y.sSize, x.dOffset, y.dOffset, x.dSize, y.dSize);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("Cropped image could not be created.");

  const baseName = file.name.replace(/\.[^.]+$/, "") || "product-image";
  return new File([blob], `${baseName}-1200x1600.jpg`, { type: "image/jpeg" });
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
  { label: "Images",        icon: "🖼️" },
  { label: "Pricing",       icon: "💰" },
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
  onCloseEditor,
  onGoToProductList,
}) {
  const [step, setStep] = useState(1);
  const [submitted, setSubmitted] = useState(false);
  const [showSavedSpecsPrompt, setShowSavedSpecsPrompt] = useState(false);
  const [productSaved, setProductSaved] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [draftId, setDraftId] = useState(null);
  const [savedPriceId, setSavedPriceId] = useState(null);
  const [stepSaving, setStepSaving] = useState(false);
  const [stepError, setStepError] = useState("");
  const [productCodeError, setProductCodeError] = useState("");
  const [validationAttempted, setValidationAttempted] = useState(false);
  const [showValidationModal, setShowValidationModal] = useState(false);

  const [categories, setCategories] = useState([]);
  const [attributesMaster, setAttributesMaster] = useState([]);
  const [attributeValueSuggestions, setAttributeValueSuggestions] = useState({});
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [parentCategoryId, setParentCategoryId] = useState("");
  const [categoryImageFile, setCategoryImageFile] = useState(null);
  const [categoryImageInputKey, setCategoryImageInputKey] = useState(0);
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
  const [cropSaving, setCropSaving] = useState(false);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const cropGestureRef = useRef({
    pointers: new Map(),
    startFocusX: 50,
    startFocusY: 50,
    startZoom: 1,
    startCenterX: 0,
    startCenterY: 0,
    startDistance: 0,
    lockedAxis: null,
  });
  // Below this many px of total drag, direction is too noisy to read reliably —
  // wait for a deliberate movement before locking the gesture to an axis.
  const CROP_DRAG_AXIS_LOCK_THRESHOLD = 6;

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
    setStep(nextStep);
    onStepChange?.(nextStep);
  };

  useEffect(() => {
    if (currentStep != null && currentStep !== step) {
      setStep(currentStep);
    }
  }, [currentStep, step]);

  useEffect(() => {
    if (step === 4) {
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
  const updatePricing = (k, v) => setPricing((p) => ({ ...p, [k]: v }));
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
    const attrDef = attributesMaster.find((attr) => String(attr.id) === String(specs[i]?.attribute_id));
    const attrType = String(attrDef?.attribute_type || "display").toLowerCase();
    const shouldBlockComma = ["select", "multiselect"].includes(attrType);
    if (k === "value" && shouldBlockComma && String(v || "").includes(",")) {
      setStepError("Commas are not allowed in select or multiselect specification values. Add each value separately.");
      return;
    }
    setStepError("");
    setSpecs((p) => p.map((s, idx) => (idx === i ? { ...s, [k]: v } : s)));
  };

  // Groups consecutive spec rows sharing the same attribute_id into one UI row
  // when that attribute is multiselect — each chip is still its own separate
  // { attribute_id, value } entry in `specs`, matching exactly how the backend
  // already stores one row per value (verified: no uniqueness constraint on
  // product_id+attribute_id, so multiple rows per attribute save cleanly).
  const MAX_MULTISELECT_VALUES = 20;
  const specGroups = useMemo(() => {
    const groups = [];
    const groupIndexByAttrId = new Map();
    specs.forEach((spec, specIndex) => {
      const attrId = spec.attribute_id;
      const attrDef = attrId ? attributesMaster.find((a) => String(a.id) === String(attrId)) : null;
      const isMultiselect = attrDef?.attribute_type === "multiselect";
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
  const addSpecChip = (attributeId, rawValue) => {
    const trimmed = String(rawValue || "").trim();
    if (!trimmed || !attributeId) return;
    if (trimmed.includes(",")) {
      setStepError("Commas are not allowed in specification values. Add each value separately.");
      return;
    }
    setStepError("");
    setSpecs((prev) => {
      const existingForAttr = prev.filter((s) => String(s.attribute_id) === String(attributeId));
      const isDuplicate = existingForAttr.some((s) => s.value.trim().toLowerCase() === trimmed.toLowerCase());
      if (isDuplicate || existingForAttr.length >= MAX_MULTISELECT_VALUES) return prev;
      return [...prev, { attribute_id: attributeId, value: trimmed }];
    });
    setChipDrafts((prev) => ({ ...prev, [attributeId]: "" }));
  };

  const getSpecsWithPendingMultiselectDrafts = () => {
    let hasInvalidPendingChip = false;
    const specsForSave = [...specs];

    for (const group of specGroups) {
      if (!group.isMultiselect || !group.attribute_id) continue;

      const attributeId = String(group.attribute_id);
      const trimmed = String(chipDrafts[attributeId] || "").trim();
      if (!trimmed) continue;

      if (trimmed.includes(",")) {
        hasInvalidPendingChip = true;
        continue;
      }

      const existingForAttr = specsForSave.filter((spec) => String(spec.attribute_id) === attributeId);
      const isDuplicate = existingForAttr.some((spec) => String(spec.value || "").trim().toLowerCase() === trimmed.toLowerCase());
      if (!isDuplicate && existingForAttr.length < MAX_MULTISELECT_VALUES) {
        specsForSave.push({ attribute_id: attributeId, value: trimmed });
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
        setStepError(result?.message || "Failed to update attribute type.");
        return;
      }
      setAttributesMaster((prev) =>
        prev.map((item) =>
          String(item.id) === String(attributeId)
            ? { ...item, attribute_type: result.attribute?.attribute_type || nextType }
            : item,
        ),
      );
      toast.success("Attribute type updated successfully.", {
        position: "top-center",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        theme: "light",
      });
    } catch (error) {
      setStepError(error.message || "Failed to update attribute type.");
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
    const oversizedFiles = imageFiles.filter((file) => file.size > MAX_IMAGE_BYTES);
    const validFiles = imageFiles.filter((file) => file.size <= MAX_IMAGE_BYTES);

    const errors = [];
    if (hasInvalidFiles) {
      errors.push("Only image files are allowed (PNG, JPG). PDF/DOC files cannot be uploaded.");
    }
    if (oversizedFiles.length > 0) {
      const names = oversizedFiles.map((file) => `${file.name} (${formatSizeKb(file.size / 1024)})`).join(", ");
      errors.push(`${names} exceed${oversizedFiles.length === 1 ? "s" : ""} the 5MB limit. Please upload images smaller than 5MB.`);
    }
    setStepError(errors.join(" "));

    if (validFiles.length > 0) {
      const queuedFiles = validFiles.map((file) => ({
        file,
        previewUrl: URL.createObjectURL(file),
        focusX: 50,
        focusY: 50,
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

  // Zoom = 1 always means "just covers the frame" (old fixed floor); once the
  // image's natural size loads we can compute how far below that it may go
  // — down to minZoom, the point where the whole image fits with no crop.
  const activateCropDraft = (item) => {
    if (!item) {
      setCropDraft(null);
      return;
    }
    setCropDraft({ ...item, minZoom: item.minZoom ?? 1 });
    loadImageElement(item.previewUrl)
      .then((img) => {
        const naturalWidth = img.naturalWidth || img.width;
        const naturalHeight = img.naturalHeight || img.height;
        const coverBase = Math.max(PRODUCT_IMAGE_WIDTH / naturalWidth, PRODUCT_IMAGE_HEIGHT / naturalHeight);
        const containBase = Math.min(PRODUCT_IMAGE_WIDTH / naturalWidth, PRODUCT_IMAGE_HEIGHT / naturalHeight);
        const minZoom = containBase / coverBase;
        setCropDraft((prev) => (prev && prev.previewUrl === item.previewUrl ? { ...prev, minZoom } : prev));
      })
      .catch(() => {
        // Keep the default minZoom of 1 (cover-only) if dimensions can't be read.
      });
  };

  const openNextCrop = (queue) => {
    const [next, ...rest] = queue;
    activateCropDraft(next || null);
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
    gesture.startFocusX = Number(draft?.focusX ?? 50);
    gesture.startFocusY = Number(draft?.focusY ?? 50);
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
    cropGestureRef.current.lockedAxis = null;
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
    let deltaX = center.x - gesture.startCenterX;
    let deltaY = center.y - gesture.startCenterY;
    const frameWidth = gesture.frameWidth || event.currentTarget.clientWidth || 1;
    const frameHeight = gesture.frameHeight || event.currentTarget.clientHeight || 1;
    const nextZoom = points.length >= 2 && gesture.startDistance > 0
      ? clamp(gesture.startZoom * (getCropGestureDistance(points) / gesture.startDistance), cropDraft?.minZoom ?? 1, 2.5)
      : gesture.startZoom;
    const dragScale = Math.max(nextZoom, 1);

    // Single-finger drags lock to whichever axis the movement starts in, so an
    // intentional horizontal drag doesn't bleed a bit of unintended vertical
    // movement into focusY (and vice versa) just from natural hand imprecision.
    if (points.length < 2) {
      if (!gesture.lockedAxis && Math.hypot(deltaX, deltaY) >= CROP_DRAG_AXIS_LOCK_THRESHOLD) {
        gesture.lockedAxis = Math.abs(deltaX) >= Math.abs(deltaY) ? "x" : "y";
      }
      if (gesture.lockedAxis === "x") deltaY = 0;
      else if (gesture.lockedAxis === "y") deltaX = 0;
    }

    setCropDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        focusX: clamp(gesture.startFocusX - (deltaX / frameWidth) * (100 / dragScale), 0, 100),
        focusY: clamp(gesture.startFocusY - (deltaY / frameHeight) * (100 / dragScale), 0, 100),
        zoom: nextZoom,
      };
    });
  };

  const handleCropPointerEnd = (event) => {
    const gesture = cropGestureRef.current;
    if (!gesture.pointers.has(event.pointerId)) return;
    gesture.pointers.delete(event.pointerId);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (gesture.pointers.size > 0) {
      gesture.lockedAxis = null;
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
        return { ...prev, zoom: clamp(Number(prev.zoom || 1) + zoomDelta, prev.minZoom ?? 1, 2.5) };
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
            focusX: cropDraft.focusX,
            focusY: cropDraft.focusY,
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
      4: [],
      5: [],
    };

    if (!String(basic.product_name || "").trim()) {
      issues[1].push({ field: "product_name", message: "Product name is required." });
    }
    if (!String(basic.category_id || "").trim()) {
      issues[1].push({ field: "category_id", message: "Category is required." });
    }
    if (images.length === 0) {
      issues[2].push({ field: "images", message: "At least one product image is required." });
    }
    if (!String(pricing.mrp || "").trim()) {
      issues[3].push({ field: "mrp", message: "MRP is required." });
    }
    if (typeChoice === "subscription") {
      if (!String(subscription.duration || "").trim()) {
        issues[3].push({ field: "subscription_duration", message: "Subscription duration is required." });
      } else if (!deriveBillingType(typeChoice, subscription)) {
        issues[3].push({ field: "subscription_duration", message: SUBSCRIPTION_BILLING_TYPE_MESSAGE });
      }
    }

    return issues;
  }, [basic.product_name, basic.category_id, images.length, pricing.mrp, subscription, typeChoice]);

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
    const { specsForSave, hasInvalidPendingChip } = getSpecsWithPendingMultiselectDrafts();

    if (hasInvalidPendingChip) {
      setSaveError("Commas are not allowed in select or multiselect specification values. Add each value separately.");
      return false;
    }

    const hasCommaValue = specsForSave.some((spec) => {
      const attrDef = attributesMaster.find((attr) => String(attr.id) === String(spec.attribute_id));
      const attrType = String(attrDef?.attribute_type || "display").toLowerCase();
      return ["select", "multiselect"].includes(attrType) && String(spec.value || "").includes(",");
    });
    if (hasCommaValue) {
      setSaveError("Commas are not allowed in select or multiselect specification values. Add each value separately.");
      return false;
    }

    const specRows = specsForSave
      .filter((spec) => spec.attribute_id && String(spec.value || "").trim())
      .map((spec) => ({
        id: spec.id || null,
        attribute_id: String(spec.attribute_id),
        value: String(spec.value).trim(),
      }));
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
        if (basic.product_name && basic.category_id) {
          const result = await onSaveDraft?.(basic, draftId);
          setDraftId(result.product.id);
          toast.success("Product saved as draft.", {
            position: "top-center",
            autoClose: 3000,
            hideProgressBar: false,
            closeOnClick: true,
            pauseOnHover: true,
            draggable: true,
            theme: "light",
          });
        }
        goToStep(target);
        return;
      }

      if (step === 2) {
        const newFiles = images.filter((img) => !img.uploaded).map((img) => img.file);
        if (!draftId || (newFiles.length === 0 && removedImageIds.length === 0)) {
          goToStep(target);
          return;
        }
        const totalBytes = newFiles.reduce((sum, file) => sum + (file.size || 0), 0);
        if (totalBytes > MAX_UPLOAD_BATCH_BYTES) {
          setStepError(
            `These images total ${formatSizeKb(totalBytes / 1024)}, which is over the ${formatSizeKb((MAX_UPLOAD_BATCH_BYTES / 1024))} combined upload limit. Remove an image or use smaller files, then try again.`
          );
          return;
        }
        const result = await onUploadImages?.(draftId, newFiles, removedImageIds);
        if (!result?.ok) {
          setStepError(result?.message || "Failed to upload images.");
          return;
        }
        setImages((prev) => prev.map((img) => ({ ...img, uploaded: true })));
        setRemovedImageIds([]);
        goToStep(target);
        return;
      }

      if (step === 3) {
        if (!draftId || !pricing.mrp) {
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
        const result = await onSavePricing?.(draftId, pricingPayload);
        if (!result?.ok) {
          setStepError(result?.message || "Failed to save pricing.");
          return;
        }
        setSavedPriceId(result?.price?.id ?? null);
        goToStep(target);
        return;
      }

      if (step === 4) {
        goToStep(target);
        return;
      }

      goToStep(target);
    } catch (error) {
      if (error?.code === "DUPLICATE_PRODUCT_CODE") {
        setProductCodeError(error.message || "This product code already exists. Please try a different product code.");
      } else {
        setStepError(error?.message || "Failed to continue to the next step.");
      }
      if (import.meta.env?.DEV) {
        console.error("Product wizard step save failed:", error);
      }
    } finally {
      setStepSaving(false);
    }
  };

  const handleSubmit = async () => {
    setSubmitError("");
    setStepError("");
    setValidationAttempted(true);
    if (hasValidationIssues) {
      setShowValidationModal(true);
      return;
    }
    setSubmitLoading(true);
    try {
      let productId = draftId;
      const draftResult = await onSaveDraft?.(basic, productId);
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
      setShowSavedSpecsPrompt(true);
    } catch (error) {
      setSubmitError(error?.message || "Failed to save product.");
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
      setAttributeSaveError("This attribute already exists for the selected category.");
      return;
    }

    setAttributeSaveLoading(true);
    setAttributeSaveError("");
    try {
      const result = await api.createAttribute(basic.category_id, name, newAttributeType);
      if (!result.ok) {
        setAttributeSaveError(result.message || "Failed to add attribute.");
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
    goToStep(5);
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
      if (onGoToProductList) {
        onGoToProductList();
        return;
      }
      onCloseEditor?.();
    } catch (error) {
      setSubmitError(error?.message || "Failed to save specifications.");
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

  return (
    <div className="wizard-container">
      {/* ── Step Bar ── */}
      <div className="step-bar">
        {STEP_META.map((meta, i) => (
          <div
            key={meta.label}
            className={`step-item ${step > i + 1 ? "done" : ""} ${step === i + 1 ? "active" : ""} ${hasStepIssue(i + 1) ? "has-error" : ""}`}
            onClick={() => {
              if (stepSaving) return;
              const target = i + 1;
              goToStep(target);
            }}
          >
            <div className="step-circle">
              {step > i + 1 ? "✓" : meta.icon || (i + 1)}
            </div>
            <span className="step-label">{meta.label}</span>
          </div>
        ))}
      </div>

      {/* ── Step 1: Basic Info ── */}
      {step === 1 && (
        <div className="form-card">
          <div className="form-card-head">
            <h3 className="section-title">{typeChoice === "subscription" ? "📦 Subscription Basic Info" : "📦 Product Basic Info"}</h3>
            <div className="section-badge">{`Step ${step} of ${totalSteps}`}</div>
          </div>
          <div className="form-layout form-layout-basic">
            <div className="form-main">
              <div className="form-grid-2">
                <div className="form-group form-group-span-2">
                  <label>{typeChoice === "subscription" ? "Subscription Name *" : "Product Name *"}</label>
                  <input
                    className={`setu-input ${hasFieldIssue(1, "product_name") ? "input-error" : ""}`}
                    placeholder="e.g. ASUS ROG Phone 9"
                    value={basic.product_name}
                    onChange={(e) => updateBasic("product_name", e.target.value)}
                  />
                  {hasFieldIssue(1, "product_name") && <div className="field-error">Product name is required.</div>}
                </div>
                <div className="form-group form-group-span-2">
                  <label>Category *</label>
                  <div className="category-select-row">
                    <select
                      className={`setu-input ${hasFieldIssue(1, "category_id") ? "input-error" : ""}`}
                      value={basic.category_id}
                      onChange={(e) => handleCategorySelect(e.target.value)}
                    >
                      <option value="">-- Select a Category --</option>
                      {categoryOptionGroups.roots.length > 0 && (
                        <optgroup label="Root Categories">
                          {categoryOptionGroups.roots.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {categoryOptionGroups.children.length > 0 && (
                        <optgroup label="Child Categories">
                          {categoryOptionGroups.children.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value={ADD_CATEGORY_OPTION}>+ Add Category</option>
                    </select>
                    <button
                      className="btn-manage"
                      type="button"
                      onClick={() => setShowCategoryManager((p) => !p)}
                    >
                      🗂 Manage
                    </button>
                  </div>
                  {hasFieldIssue(1, "category_id") && <div className="field-error">Category is required.</div>}
                </div>
                <div className="form-group">
                  <label>{typeChoice === "subscription" ? "Subscription Code" : "Product Code"}</label>
                  <input
                    className="setu-input"
                    placeholder="e.g. PROD-001"
                    value={basic.code}
                    onChange={(e) => {
                      updateBasic("code", e.target.value);
                      if (productCodeError) setProductCodeError("");
                    }}
                  />
                  {productCodeError && (
                    <div className="error-msg" style={{ marginTop: "8px" }}>{productCodeError}</div>
                  )}
                </div>
                <div className="form-group">
                  <label>Select Type</label>
                  <div className="pricing-gst-chips">
                    <button
                      type="button"
                      className={`gst-chip ${typeChoice === "product" ? "active" : ""}`}
                      onClick={() => setTypeChoice("product")}
                    >
                      Product
                    </button>
                    <button
                      type="button"
                      className={`gst-chip ${typeChoice === "subscription" ? "active" : ""}`}
                      onClick={() => setTypeChoice("subscription")}
                    >
                      Subscription
                    </button>
                  </div>
                </div>
                <div className="form-group">
                  <label>Sort Order</label>
                  <input
                    className="setu-input"
                    type="number"
                    min="1"
                    step="1"
                    placeholder="Optional"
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
                </div>
              </div>
            </div>
            {basic.category_id && (
              <div className="info-panel">
                <span className="info-panel-label">✅ Selected Category</span>
                <strong>{selectedCatName}</strong>
                <p>{typeChoice === "subscription" ? "Subscription" : "Product"} can be mapped to any category, including parent categories.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Step 2: Images ── */}
      {step === 2 && (
        <div className="form-card">
          <div className="form-card-head">
            <h3 className="section-title">{typeChoice === "subscription" ? "🖼️ Subscription Images" : "🖼️ Product Images"}</h3>
            <div className="section-badge">{`Step ${step} of ${totalSteps}`}</div>
          </div>
          <div className="form-layout" style={{ gridTemplateColumns: "1fr", gap: "20px" }}>
            <div>
              <label className="upload-zone">
                <input type="file" multiple accept="image/*" onChange={handleImageUpload} hidden />
                <div className="upload-inner">
                  <span className="upload-icon">📷</span>
                  <strong style={{ color: "var(--setu-gold-deep)", fontSize: "0.9rem" }}>
                    Click to upload photos
                  </strong>
                  <span className="upload-hint">Crop to 3:4 portrait, exported at 1200 x 1600 px - max 5MB per image</span>
                </div>
              </label>
              {hasFieldIssue(2, "images") && <div className="field-error">At least one product image is required.</div>}
            </div>
          </div>
          {images.length > 0 && (
            <div className="image-grid" style={{ marginTop: "16px" }}>
              {images.map((img, i) => (
                <div key={i} className="image-thumb">
                  <img src={img.previewUrl} alt={`p-${i}`} />
                  <button
                    className="thumb-remove"
                    onClick={() => {
                      if (img.existing && img.id) {
                        setRemovedImageIds((prev) => (prev.includes(img.id) ? prev : [...prev, img.id]));
                      }
                      if (!img.existing && img.previewUrl) URL.revokeObjectURL(img.previewUrl);
                      setImages((p) => p.filter((_, idx) => idx !== i));
                    }}
                    type="button"
                  >
                    ✕
                  </button>
                  {i === 0 && (
                    <span style={{
                      position: "absolute", bottom: "4px", left: "4px",
                      background: "rgba(181,122,56,0.85)", color: "#fff",
                      fontSize: "0.6rem", fontWeight: 800, padding: "2px 5px",
                      borderRadius: "5px",
                    }}>MAIN</span>
                  )}
                  {(() => {
                    const sizeLabel = img.file ? formatSizeKb(img.file.size / 1024) : formatSizeKb(img.imageSizeKb);
                    return sizeLabel ? (
                      <span style={{
                        position: "absolute", bottom: "4px", right: "4px",
                        background: "rgba(0,0,0,0.65)", color: "#fff",
                        fontSize: "0.6rem", fontWeight: 700, padding: "2px 5px",
                        borderRadius: "5px",
                      }}>{sizeLabel}</span>
                    ) : null;
                  })()}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Step 3: Pricing ── */}
      {step === 3 && (
        <div className="form-card">
          <div className="form-card-head">
            <h3 className="section-title">💰 Pricing Setup</h3>
            <div className="section-badge">{`Step ${step} of ${totalSteps}`}</div>
          </div>
          <div className="form-layout form-layout-pricing">
            <div className="form-main">
              <div className="pricing-field-group">
                <div className="form-group">
                  <label>Total MRP (Rs) *</label>
                  <input
                    className={`setu-input ${hasFieldIssue(3, "mrp") ? "input-error" : ""}`}
                    type="number"
                    min="0"
                    placeholder="0.00"
                    value={pricing.mrp}
                    onChange={(e) => updatePricingNonNegative("mrp", e.target.value)}
                  />
                  {hasFieldIssue(3, "mrp") && <div className="field-error">MRP is required.</div>}
                </div>
                <div className="form-group">
                  <label>Discount (%)</label>
                  <input
                    className="setu-input"
                    type="number"
                    min="0"
                    max="100"
                    placeholder="0"
                    value={pricing.discount_pct}
                    onChange={(e) => updatePricingNonNegative("discount_pct", e.target.value, { max: 100 })}
                  />
                </div>
                <div className="form-group">
                  <label>Transport Fee (Rs)</label>
                  <input
                    className="setu-input"
                    type="number"
                    min="0"
                    placeholder="0.00"
                    value={pricing.transport_fee}
                    onChange={(e) => updatePricingNonNegative("transport_fee", e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>Member Price (Rs) — Optional</label>
                  <input
                    className="setu-input"
                    type="number"
                    min="0"
                    placeholder="Special member rate"
                    value={pricing.member_price}
                    onChange={(e) => updatePricingNonNegative("member_price", e.target.value)}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>GST Rate</label>
                <div className="pricing-gst-chips">
                  {GST_OPTIONS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      className={`gst-chip ${String(g) === String(pricing.gst_pct) ? "active" : ""}`}
                      onClick={() => updatePricing("gst_pct", String(g))}
                    >
                      {g}%
                    </button>
                  ))}
                </div>
              </div>
              {typeChoice === "subscription" && (
                <div className="subscription-panel">
                  <h4>Subscription Settings</h4>
                  <div className="form-grid-2">
                    <div className="form-group">
                      <label>Duration Unit *</label>
                      <select
                        className="setu-input"
                        value={subscription.duration_unit}
                        onChange={(e) => setSubscription((p) => ({ ...p, duration_unit: e.target.value }))}
                      >
                        <option value="month">Month</option>
                        <option value="year">Year</option>
                      </select>
                    </div>
                    <div className="form-group">
                      <label>Duration</label>
                      <input
                        className={`setu-input ${hasFieldIssue(3, "subscription_duration") ? "input-error" : ""}`}
                        type="number"
                        min="1"
                        step="1"
                        placeholder={subscription.duration_unit === "year" ? "e.g. 1, 2, or 3" : "1, 3, 6, or 12"}
                        value={subscription.duration}
                        onChange={(e) => setSubscription((p) => ({ ...p, duration: e.target.value }))}
                      />
                      {hasFieldIssue(3, "subscription_duration") && (
                        <div className="field-error">
                          {validationIssues[3].find((issue) => issue.field === "subscription_duration")?.message}
                        </div>
                      )}
                    </div>
                    {subscription.duration && !deriveBillingType(typeChoice, subscription) ? (
                      <div className="error-msg" style={{ gridColumn: "1 / -1" }}>
                        {SUBSCRIPTION_BILLING_TYPE_MESSAGE}
                      </div>
                    ) : null}
                    <div className="form-group">
                      <label>Auto Renewal</label>
                      <select
                        className="setu-input"
                        value={subscription.auto_renewal ? "yes" : "no"}
                        onChange={(e) => setSubscription((p) => ({ ...p, auto_renewal: e.target.value === "yes" }))}
                      >
                        <option value="no">No</option>
                        <option value="yes">Yes</option>
                      </select>
                    </div>
                    {subscription.auto_renewal && (
                      <div className="form-group">
                        <label>Max Renewal Count</label>
                        <input
                          className="setu-input"
                          type="number"
                          min="1"
                          placeholder="e.g. 12"
                          value={subscription.max_renewal_count}
                          onChange={(e) => setSubscription((p) => ({ ...p, max_renewal_count: e.target.value }))}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            <PriceBreakdown pricing={pricing} />
          </div>
        </div>
      )}

      {/* ── Step 5: Specification ── */}
      {step === 5 && (
        <div className="form-card">
          <div className="form-card-head">
            <h3 className="section-title">{typeChoice === "subscription" ? "📋 Subscription Specification" : "📋 Product Specification"}</h3>
            <div className="section-badge">{`Step ${step} of ${totalSteps}`}</div>
          </div>
          {attributes.length === 0 && (
            <p className="no-attrs">
              No attributes configured for this category yet. Add one below, or skip this step.
            </p>
          )}
          {specGroups.map((group, groupIndex) => {
            const i = group.specIndexes[0];
            const spec = specs[i];
            const selectedInactiveAttr =
              spec.attribute_id && !attributes.some((a) => String(a.id) === String(spec.attribute_id))
                ? attributesMaster.find((a) => String(a.id) === String(spec.attribute_id))
                : null;

            const selectedAttrDef =
              selectedInactiveAttr ||
              (spec.attribute_id ? attributesMaster.find((a) => String(a.id) === String(spec.attribute_id)) : null);
            const attributeTypeControl = selectedAttrDef ? (
              <label className="product-attribute-type-control">
                <select
                  value={selectedAttrDef.attribute_type || "display"}
                  disabled={attributeTypeSavingId === String(selectedAttrDef.id)}
                  onChange={(e) => handleAttributeTypeChange(selectedAttrDef, e.target.value)}
                >
                  <option value="display">Display</option>
                  <option value="select">Select</option>
                  <option value="multiselect">Multiselect</option>
                </select>
              </label>
            ) : null;

            const attributeSelect = (
              <select
                className="setu-input"
                value={spec.attribute_id}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value === ADD_ATTRIBUTE_OPTION) {
                    openAttributeManager(i);
                    return;
                  }
                  updateSpec(i, "attribute_id", value);
                }}
              >
                <option value="">Select Specification</option>
                {selectedInactiveAttr && (
                  <option key={selectedInactiveAttr.id} value={selectedInactiveAttr.id}>
                    {selectedInactiveAttr.attribute_name} (Inactive)
                  </option>
                )}
                {attributes.map((a) => (
                  <option key={a.id} value={a.id}>{a.attribute_name}</option>
                ))}
                <option value={ADD_ATTRIBUTE_OPTION}>+ Create New Attribute</option>
              </select>
            );

            if (!group.isMultiselect) {
              return (
                <div className="spec-row" key={groupIndex}>
                  <div className="spec-attribute-cell">
                    {attributeSelect}
                    {attributeTypeControl}
                  </div>
                  <input
                    className="setu-input"
                    placeholder="Value"
                    value={spec.value}
                    list={`attr-value-suggestions-${spec.attribute_id || i}`}
                    onChange={(e) => updateSpec(i, "value", e.target.value)}
                    onKeyDown={(e) => {
                      const attrType = String(selectedAttrDef?.attribute_type || "display").toLowerCase();
                      if (e.key === "," && attrType === "select") {
                        e.preventDefault();
                        setStepError("Commas are not allowed in select specification values. Add each value separately.");
                      }
                    }}
                  />
                  <datalist id={`attr-value-suggestions-${spec.attribute_id || i}`}>
                    {(attributeValueSuggestions[spec.attribute_id] || []).map((value) => (
                      <option key={value} value={value} />
                    ))}
                  </datalist>
                  {specGroups.length > 1 && (
                    <button className="btn-sm btn-danger" onClick={() => removeSpec(i)} type="button">✕</button>
                  )}
                </div>
              );
            }

            const attributeId = spec.attribute_id;
            const chipValues = group.specIndexes
              .map((idx) => ({ idx, value: specs[idx].value }))
              .filter((entry) => entry.value.trim() !== "");
            const draftValue = chipDrafts[attributeId] || "";

            return (
              <div className="spec-row spec-row-multiselect" key={groupIndex}>
                <div className="spec-attribute-cell">
                  {attributeSelect}
                  {attributeTypeControl}
                </div>
                <div className="spec-chip-field">
                  <div className="spec-chip-list">
                    {chipValues.map(({ idx, value }) => (
                      <span className="spec-chip" key={idx}>
                        {value}
                        <button
                          type="button"
                          className="spec-chip-remove"
                          onClick={() => removeSpec(idx)}
                          aria-label={`Remove ${value}`}
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  </div>
                  <input
                    className="setu-input"
                    placeholder="Type a value and press Enter"
                    value={draftValue}
                    list={`attr-value-suggestions-${attributeId}`}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value.includes(",")) {
                        setStepError("Commas are not allowed in specification values. Add each value separately.");
                        return;
                      }
                      setStepError("");
                      setChipDrafts((prev) => ({ ...prev, [attributeId]: value }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === ",") {
                        e.preventDefault();
                        setStepError("Commas are not allowed in specification values. Add each value separately.");
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSpecChip(attributeId, draftValue);
                      }
                    }}
                  />
                  <datalist id={`attr-value-suggestions-${attributeId}`}>
                    {(attributeValueSuggestions[attributeId] || []).map((value) => (
                      <option key={value} value={value} />
                    ))}
                  </datalist>
                </div>
                {specGroups.length > 1 && (
                  <button
                    className="btn-sm btn-danger"
                    onClick={() => removeSpecIndexes(group.specIndexes)}
                    type="button"
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
          <button className="btn-outline" onClick={addSpec} type="button">+ Add Row</button>
        </div>
      )}

      {/* ── Step 4: Review ── */}
      {step === 4 && (
        <div className="form-card">
          <div className="form-card-head">
            <h3 className="section-title">✅ Review & Confirm</h3>
            <div className="section-badge">{`Step ${step} of ${totalSteps}`}</div>
          </div>
          {validationStepSummaries.length > 0 && (
            <div className="review-validation-panel">
              <strong>Required information is missing</strong>
              <div className="review-validation-list">
                {validationStepSummaries.map((item) => (
                  <button
                    key={item.stepNumber}
                    type="button"
                    className="review-validation-chip"
                    onClick={() => goToStep(item.stepNumber)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="review-layout">
            <div className="review-layout-main">
              <div className="review-section review-section-basic">
                <h4>Basic Info</h4>
                <div className="review-grid">
                  <div className="review-item">
                    <span>Product Name</span>
                    <strong>{basic.product_name || "—"}</strong>
                  </div>
                  <div className="review-item">
                    <span>Category</span>
                    <strong>{selectedCatName}</strong>
                  </div>
                  <div className="review-item">
                    <span>Code</span>
                    <strong>{basic.code || "—"}</strong>
                  </div>
                  <div className="review-item">
                    <span>Type</span>
                    <strong>{basic.product_type || (typeChoice === "subscription" ? "Subscription" : "Product")}</strong>
                  </div>
                  <div className="review-item">
                    <span>Sort Order</span>
                    <strong>{basic.sort_order || "0"}</strong>
                  </div>
                </div>
              </div>
              {typeChoice === "subscription" && (
                <div className="review-section">
                  <h4>Subscription Details</h4>
                  <div className="review-grid">
                    <div className="review-item">
                      <span>Duration Unit</span>
                      <strong>{subscription.duration_unit || "month"}</strong>
                    </div>
                    <div className="review-item">
                      <span>Duration</span>
                      <strong>{subscription.duration || "—"}</strong>
                    </div>
                    <div className="review-item">
                      <span>Custom Duration Days</span>
                      <strong>{subscription.custom_duration_days || "—"}</strong>
                    </div>
                    <div className="review-item">
                      <span>Auto Renewal</span>
                      <strong>{subscription.auto_renewal ? "Yes" : "No"}</strong>
                    </div>
                    {subscription.auto_renewal && (
                      <div className="review-item">
                        <span>Max Renewal Count</span>
                        <strong>{subscription.max_renewal_count || "—"}</strong>
                      </div>
                    )}
                  </div>
                </div>
              )}
              {images.length > 0 && (
                <div className="review-section">
                  <h4>Images ({images.length})</h4>
                  <div className="review-images-grid">
                    {images.map((img, i) => (
                      <img key={i} className="review-image-thumb" src={img.previewUrl} alt={`img-${i}`} />
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="review-layout-side">
              <PriceBreakdown pricing={pricing} />
            </div>
          </div>
        </div>
      )}

      {/* ── Navigation ── */}
      <div className="wizard-nav">
        <button
          className="btn-outline"
          onClick={() => {
            if (step > 1) {
              goToStep(step - 1);
              return;
            }
            onCloseEditor?.();
          }}
          type="button"
        >
          ← Back
        </button>
        <span className="wizard-nav-step-hint">Step {step} of {totalSteps}</span>
        <div style={{ flex: 1 }} />
        {step < 4 ? (
          <button
            className="btn-primary"
            disabled={!canNext()}
            onClick={() => goNext()}
            type="button"
          >
            {stepSaving ? "Saving…" : "Next →"}
          </button>
        ) : step === 4 ? (
          <button
            className="btn-success-lg"
            disabled={submitLoading}
            onClick={handleSubmit}
            type="button"
          >
            {submitLoading ? "Saving…" : productSaved ? "Save Product Again" : "Save Product"}
          </button>
        ) : (
          <button
            className="btn-success-lg"
            disabled={submitLoading}
            onClick={handleSaveSpecificationsAndFinish}
            type="button"
          >
            {submitLoading ? "Saving…" : "Save Specifications"}
          </button>
        )}
      </div>
      {stepError && <div className="error-msg">{stepError}</div>}
      {submitError && <div className="error-msg">{submitError}</div>}
      {categoriesError && (
        <div className="error-msg">Categories could not be loaded: {categoriesError}</div>
      )}

      {showValidationModal && (
        <div className="category-modal-overlay">
          <div className="category-modal product-validation-modal" role="dialog" aria-modal="true" aria-labelledby="product-validation-title">
            <div className="product-validation-icon">!</div>
            <div className="product-saved-copy">
              <h3 id="product-validation-title">Complete required information</h3>
              <p>Some mandatory fields are still missing before this product can be saved.</p>
            </div>
            <div className="product-validation-list">
              {validationStepSummaries.map((item) => (
                <button
                  key={item.stepNumber}
                  type="button"
                  className="product-validation-row"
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
            <div className="product-saved-actions">
              <button className="btn-outline" type="button" onClick={() => setShowValidationModal(false)}>
                Stay on Review
              </button>
              <button
                className="btn-primary"
                type="button"
                onClick={() => {
                  setShowValidationModal(false);
                  goToStep(validationStepSummaries[0]?.stepNumber || 1);
                }}
              >
                Go to First Missing Step
              </button>
            </div>
          </div>
        </div>
      )}

      {showSavedSpecsPrompt && (
        <div className="category-modal-overlay">
          <div className="category-modal product-saved-modal" role="dialog" aria-modal="true" aria-labelledby="product-saved-title">
            <div className="product-saved-icon">✓</div>
            <div className="product-saved-copy">
              <h3 id="product-saved-title">Product saved successfully</h3>
              <p>Do you want to add specifications now?</p>
            </div>
            <div className="product-saved-actions">
              <button className="btn-outline" type="button" onClick={handleSkipSpecifications}>
                Skip
              </button>
              <button className="btn-primary" type="button" onClick={handleAddSpecifications}>
                Add details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Category Manager Modal ── */}
      {cropDraft && (
        <div className="category-modal-overlay">
          <div className="category-modal crop-modal" onClick={(e) => e.stopPropagation()}>
            <div className="category-modal-header">
              <div>
                <h3>Adjust Product Photo</h3>
                <p>Set the 3:4 product-card crop before upload. The smaller preview shows the detail hero crop.</p>
              </div>
              <button className="category-modal-close" type="button" onClick={cancelCropQueue}>
                x
              </button>
            </div>

            <div className="crop-modal-body">
              <div className="crop-editor">
                <div
                  className={`crop-frame crop-frame-list ${isDraggingCrop ? "is-dragging" : ""}`}
                  onPointerDown={handleCropPointerDown}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerEnd}
                  onPointerCancel={handleCropPointerEnd}
                  ref={cropFrameRef}
                  role="presentation"
                >
                  {cropDraft.zoom < 1 && (
                    <img
                      className="crop-frame-bg"
                      src={cropDraft.previewUrl}
                      alt=""
                      aria-hidden="true"
                      style={{ objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%` }}
                    />
                  )}
                  <img
                    src={cropDraft.previewUrl}
                    alt="Selected product crop"
                    style={{
                      objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transformOrigin: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transform: `scale(${cropDraft.zoom / (cropDraft.minZoom ?? 1)})`,
                    }}
                  />
                  <div className="crop-shade" />
                  <span className="crop-ratio-label">3:4 listing</span>
                </div>
                <div className="crop-controls">
                  <label>
                    Horizontal position
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={cropDraft.focusX}
                      onChange={(e) => setCropDraft((prev) => ({ ...prev, focusX: Number(e.target.value) }))}
                    />
                  </label>
                  <label>
                    Vertical position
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
                      min={cropDraft.minZoom ?? 1}
                      max="2.5"
                      step="0.01"
                      value={cropDraft.zoom}
                      onChange={(e) => setCropDraft((prev) => ({ ...prev, zoom: Number(e.target.value) }))}
                    />
                  </label>
                </div>
              </div>

              <div className="crop-side-preview">
                <div className="crop-frame crop-frame-detail">
                  {cropDraft.zoom < 1 && (
                    <img
                      className="crop-frame-bg"
                      src={cropDraft.previewUrl}
                      alt=""
                      aria-hidden="true"
                      style={{ objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%` }}
                    />
                  )}
                  <img
                    src={cropDraft.previewUrl}
                    alt="Detail crop preview"
                    style={{
                      objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transformOrigin: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transform: `scale(${cropDraft.zoom / (cropDraft.minZoom ?? 1)})`,
                    }}
                  />
                  <span className="crop-ratio-label">4:5 detail</span>
                </div>
                <div className="crop-guidance">
                  <strong>Upload standard</strong>
                  <span>1200 x 1600 px</span>
                  <span>3:4 portrait</span>
                  <span>Keep product centered with 8-10% breathing room</span>
                </div>
              </div>
            </div>

            <div className="crop-modal-actions">
              <span>{cropQueue.length > 0 ? `${cropQueue.length} more selected` : "Ready to add"}</span>
              <button className="btn-outline" type="button" onClick={cancelCropQueue} disabled={cropSaving}>
                Cancel
              </button>
              <button className="btn-primary" type="button" onClick={confirmProductCrop} disabled={cropSaving}>
                {cropSaving ? "Preparing..." : "Use This Crop"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCategoryManager && (
        <div
          className="category-modal-overlay"
          onMouseDown={handleOverlayMouseDown}
          onClick={(e) => handleOverlayClick(e, closeCategoryManager)}
        >
          <div className="category-modal" onClick={(e) => e.stopPropagation()}>
            <div className="category-modal-header">
              <div>
                <h3>🗂 Manage Categories</h3>
                <p>Select an existing category or add a new one.</p>
              </div>
              <button className="category-modal-close" type="button" onClick={closeCategoryManager}>
                ✕
              </button>
            </div>

            <div className="category-manager category-manager-modal">
              <div className="category-manager-head">
                <h4>Available Categories</h4>
              </div>
              <div className="category-manager-list">
                {topCategories.map((parent) => renderCategoryNode(parent, 0))}
              </div>
              <div className="category-manager-add">
                <div className="form-grid-3">
                  <input
                    className="setu-input"
                    placeholder="Category Name *"
                    value={categoryName}
                    onChange={(e) => setCategoryName(e.target.value)}
                  />
                  <select
                    className="setu-input"
                    value={parentCategoryId}
                    onChange={(e) => setParentCategoryId(e.target.value)}
                  >
                    <option value="">-- Add as Parent --</option>
                    {categories
                      .slice()
                      .sort((a, b) =>
                        (categoryPathById.get(String(a.id)) || a.name).localeCompare(categoryPathById.get(String(b.id)) || b.name),
                      )
                      .map((c) => (
                        <option key={c.id} value={c.id}>{categoryPathById.get(c.id) || c.name}</option>
                      ))}
                  </select>
                  <input
                    key={categoryImageInputKey}
                    className="setu-input"
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      if (file && !file.type.startsWith("image/")) {
                        setCategorySaveError("Only image files are allowed (PNG, JPG). PDF/DOC files cannot be uploaded.");
                        e.target.value = "";
                        setCategoryImageFile(null);
                        return;
                      }
                      setCategorySaveError("");
                      setCategoryImageFile(file);
                    }}
                  />
                </div>
                <div className="category-manager-actions">
                  <button
                    className="btn-primary"
                    type="button"
                    disabled={categorySaveLoading}
                    onClick={handleCategoryCreate}
                  >
                    {categorySaveLoading ? "Saving…" : "+ Add Category"}
                  </button>
                  <button
                    className="btn-outline"
                    type="button"
                    onClick={() => {
                      setCategoryName("");
                      setParentCategoryId("");
                      setCategoryImageFile(null);
                      setCategoryImageInputKey((k) => k + 1);
                      setCategorySaveError("");
                    }}
                  >
                    Clear
                  </button>
                </div>
                {categorySaveError && <div className="error-msg">{categorySaveError}</div>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Attribute Manager Modal ── */}
      {attributeManagerRow !== null && (
        <div
          className="category-modal-overlay"
          onMouseDown={handleOverlayMouseDown}
          onClick={(e) => handleOverlayClick(e, closeAttributeManager)}
        >
          <div className="category-modal" onClick={(e) => e.stopPropagation()}>
            <div className="category-modal-header">
              <div>
                <h3>📋 Create Attribute</h3>
                <p>
                  Add a new attribute for <strong>{selectedCatName}</strong>. It will be available for every
                  category under <strong>{selectedRootCategoryName}</strong>.
                </p>
              </div>
              <button className="category-modal-close" type="button" onClick={closeAttributeManager}>
                ✕
              </button>
            </div>

            <div className="category-manager category-manager-modal">
              <div className="form-grid-2">
                <input
                  className="setu-input"
                  placeholder="Attribute Name *"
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
              </div>
              <div className="category-manager-actions">
                <button
                  className="btn-primary"
                  type="button"
                  disabled={attributeSaveLoading || !newAttributeName.trim()}
                  onClick={handleAttributeCreate}
                >
                  {attributeSaveLoading ? "Saving…" : "+ Add Attribute"}
                </button>
                <button className="btn-outline" type="button" onClick={closeAttributeManager}>
                  Cancel
                </button>
              </div>
              {attributeSaveError && <div className="error-msg">{attributeSaveError}</div>}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
