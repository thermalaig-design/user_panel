import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-toastify";
import { Check, ChevronDown, ChevronRight, Move, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import { api } from "../../lib/apiClient";
import { CROP_MAX_ZOOM, CROP_MIN_ZOOM, clampCropDraft, drawCroppedCanvas, getCropPreviewStyle } from "./cropMath";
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

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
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

  const STEP_NAMES = ["Basics", "Photos", "Price", "Review"];
  const FLOW_STEPS = STEP_NAMES.length;
  const isSpecStep = step === 5;
  const stepIsValid = (n) => (validationIssues[n] || []).length === 0;
  const nextDisabled = stepSaving || (step <= 3 && !stepIsValid(step));
  const typeNoun = typeChoice === "subscription" ? "subscription" : "product";
  const priceBreakdown = calcBreakdown(pricing);
  const memberPriceValue = pricing.member_price ? parseFloat(pricing.member_price) : null;
  const fieldError = (text) => (text ? <div className="pw2-error">{text}</div> : null);
  const notSet = (value) => (String(value ?? "").trim() ? value : <span className="pw2-notset">Not set</span>);
  const bottomError = stepError || submitError || (categoriesError ? `Categories could not be loaded: ${categoriesError}` : "");

  const makeMainImage = (index) =>
    setImages((prev) => (index <= 0 || index >= prev.length ? prev : [prev[index], ...prev.filter((_, idx) => idx !== index)]));
  const removeImageAt = (index) => {
    const img = images[index];
    if (!img) return;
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
      {/* ── Progress (the 4 main steps) ── */}
      {isSpecStep ? (
        <div className="pw2-extra-pill">Product saved · optional extra step</div>
      ) : (
        <div className="pw2-progress">
          <div className="pw2-progress-text">
            <strong>{`Step ${step} of ${FLOW_STEPS}`}</strong>
            <span>{STEP_NAMES[step - 1]}</span>
          </div>
          <div className="pw2-segments">
            {STEP_NAMES.map((label, i) => {
              const n = i + 1;
              const state = step > n ? "done" : step === n ? "current" : "todo";
              return (
                <button
                  key={label}
                  type="button"
                  className={`pw2-segment ${state}`}
                  onClick={() => !stepSaving && n < step && goToStep(n)}
                  disabled={n >= step}
                  aria-label={`${label}${state === "done" ? " (done)" : ""}`}
                >
                  <i />
                  <span>
                    {state === "done" ? <Check size={12} aria-hidden="true" /> : null}
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ── Step 1: Basics ── */}
      {step === 1 && (
        <section className="pw2-card">
          <h2>Basic info</h2>
          <p className="pw2-hint">What members see first.</p>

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

          <label className="pw2-field">
            <span>
              Category <em>*</em>
            </span>
            <div className="pw2-select">
              <select
                className={`pw2-input ${hasFieldIssue(1, "category_id") ? "bad" : ""}`}
                value={basic.category_id}
                onChange={(e) => handleCategorySelect(e.target.value)}
              >
                <option value="">Choose a category</option>
                {categoryOptionGroups.roots.length > 0 && (
                  <optgroup label="Main categories">
                    {categoryOptionGroups.roots.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {categoryOptionGroups.children.length > 0 && (
                  <optgroup label="Sub-categories">
                    {categoryOptionGroups.children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value={ADD_CATEGORY_OPTION}>+ Add category</option>
              </select>
              <ChevronDown size={18} aria-hidden="true" />
            </div>
            {hasFieldIssue(1, "category_id") ? fieldError("Category is required.") : null}
          </label>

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
        </section>
      )}

      {/* ── Step 2: Photos ── */}
      {step === 2 && (
        <section className="pw2-card">
          <h2>Photos</h2>
          <p className="pw2-hint">The first photo is the main one members see.</p>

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
          {hasFieldIssue(2, "images") ? fieldError("Add at least one photo.") : null}

          <div className="pw2-chips">
            <span>3:4 portrait</span>
            <span>Saved at 1200 × 1600 px</span>
            <span>Max 5 MB each</span>
          </div>
        </section>
      )}

      {/* ── Step 3: Price ── */}
      {step === 3 && (
        <section className="pw2-card">
          <h2>Price</h2>
          <p className="pw2-hint">Enter the price. We work out the total for you.</p>

          <div className="pw2-grid2">
            <label className="pw2-field">
              <span>
                MRP (Rs) <em>*</em>
              </span>
              <input
                className={`pw2-input ${hasFieldIssue(3, "mrp") ? "bad" : ""}`}
                type="number"
                min="0"
                inputMode="decimal"
                placeholder="0.00"
                value={pricing.mrp}
                onChange={(e) => updatePricingNonNegative("mrp", e.target.value)}
              />
              {hasFieldIssue(3, "mrp") ? fieldError("MRP is required.") : null}
            </label>
            <label className="pw2-field">
              <span>Discount (%)</span>
              <input
                className="pw2-input"
                type="number"
                min="0"
                max="100"
                inputMode="decimal"
                placeholder="0"
                value={pricing.discount_pct}
                onChange={(e) => updatePricingNonNegative("discount_pct", e.target.value, { max: 100 })}
              />
            </label>
            <label className="pw2-field">
              <span>Delivery fee (Rs)</span>
              <input
                className="pw2-input"
                type="number"
                min="0"
                inputMode="decimal"
                placeholder="0.00"
                value={pricing.transport_fee}
                onChange={(e) => updatePricingNonNegative("transport_fee", e.target.value)}
              />
            </label>
            <label className="pw2-field">
              <span>
                Member price <small>· optional</small>
              </span>
              <input
                className="pw2-input"
                type="number"
                min="0"
                inputMode="decimal"
                placeholder="Special rate"
                value={pricing.member_price}
                onChange={(e) => updatePricingNonNegative("member_price", e.target.value)}
              />
            </label>
          </div>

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

          {typeChoice === "subscription" && (
            <div className="pw2-subbox">
              <h3>Subscription</h3>
              <div className="pw2-grid2">
                <label className="pw2-field">
                  <span>Duration unit</span>
                  <div className="pw2-select">
                    <select
                      className="pw2-input"
                      value={subscription.duration_unit}
                      onChange={(e) => setSubscription((p) => ({ ...p, duration_unit: e.target.value }))}
                    >
                      <option value="month">Month</option>
                      <option value="year">Year</option>
                    </select>
                    <ChevronDown size={18} aria-hidden="true" />
                  </div>
                </label>
                <label className="pw2-field">
                  <span>
                    Duration <em>*</em>
                  </span>
                  <input
                    className={`pw2-input ${hasFieldIssue(3, "subscription_duration") ? "bad" : ""}`}
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    placeholder={subscription.duration_unit === "year" ? "1, 2 or 3" : "1, 3, 6 or 12"}
                    value={subscription.duration}
                    onChange={(e) => setSubscription((p) => ({ ...p, duration: e.target.value }))}
                  />
                </label>
                <label className="pw2-field">
                  <span>Auto renewal</span>
                  <div className="pw2-select">
                    <select
                      className="pw2-input"
                      value={subscription.auto_renewal ? "yes" : "no"}
                      onChange={(e) => setSubscription((p) => ({ ...p, auto_renewal: e.target.value === "yes" }))}
                    >
                      <option value="no">No</option>
                      <option value="yes">Yes</option>
                    </select>
                    <ChevronDown size={18} aria-hidden="true" />
                  </div>
                </label>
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
                : hasFieldIssue(3, "subscription_duration")
                  ? fieldError(validationIssues[3].find((issue) => issue.field === "subscription_duration")?.message)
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
              <span>Members pay</span>
              <strong>Rs {priceBreakdown.total.toFixed(2)}</strong>
            </div>
            {memberPriceValue ? (
              <p className="pw2-b-member">Members with the special rate pay Rs {memberPriceValue.toFixed(2)}</p>
            ) : null}
          </div>
        </section>
      )}

      {/* ── Step 4: Review ── */}
      {step === 4 && (
        <section className="pw2-card">
          <h2>Check and save</h2>
          <p className="pw2-hint">Tap Edit to change anything.</p>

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
              <button type="button" className="pw2-edit" onClick={() => goToStep(2)}>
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
              <button type="button" className="pw2-edit" onClick={() => goToStep(3)}>
                Edit
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ── Optional step: Specifications ── */}
      {step === 5 && (
        <section className="pw2-card">
          <h2>Specifications</h2>
          <p className="pw2-hint">Extra details shown on the product, like Size or Colour.</p>

          <div className="pw2-specs">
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

              const attributeSelect = (
                <div className="pw2-select">
                  <select
                    className="pw2-input"
                    aria-label="Detail"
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
                    <option value="">Detail</option>
                    {selectedInactiveAttr && (
                      <option key={selectedInactiveAttr.id} value={selectedInactiveAttr.id}>
                        {selectedInactiveAttr.attribute_name} (Inactive)
                      </option>
                    )}
                    {attributes.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.attribute_name}
                      </option>
                    ))}
                    <option value={ADD_ATTRIBUTE_OPTION}>+ New detail</option>
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </div>
              );

              const removeButton =
                specGroups.length > 1 ? (
                  <button
                    type="button"
                    className="pw2-trash"
                    aria-label="Remove this detail"
                    onClick={() => (group.isMultiselect ? removeSpecIndexes(group.specIndexes) : removeSpec(i))}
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
                    {chipValues.length ? (
                      <div className="pw2-chiplist">
                        {chipValues.map(({ idx, value }) => (
                          <span className="pw2-chip" key={idx}>
                            {value}
                            <button type="button" onClick={() => removeSpec(idx)} aria-label={`Remove ${value}`}>
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <input
                      className="pw2-input"
                      placeholder="Type a value, press Enter"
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
      <div className="pw2-bar">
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
            {step < 4 ? (
              <button type="button" className="pw2-btn primary" disabled={nextDisabled} onClick={() => goNext()}>
                {stepSaving ? "Saving…" : step === 3 ? "Review" : "Next"}
                {!stepSaving ? <ChevronRight size={18} aria-hidden="true" /> : null}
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
                <div className="crop-controls">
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
              </div>

              <div className="crop-side-preview">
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
                <div className="crop-guidance">
                  <strong>Upload standard</strong>
                  <span>1200 x 1600 px</span>
                  <span>3:4 portrait</span>
                  <span>Keep product centered with 8-10% breathing room</span>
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
