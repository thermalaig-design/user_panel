import { Router } from "express";
import multer from "multer";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { processImage } from "../lib/imageProcessor.js";
import {
  BULK_RPC_NAME,
  MAX_BULK_FILES,
  groupBulkFiles,
  mapBulkRpcResult,
  parseBulkProducts,
  toRpcProduct,
  validateBulkProducts,
} from "../lib/bulkProducts.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess, getCategoryTrustId, getProductTrustId } from "../middleware/trustAccess.js";
import { ensureFeatureAccess, ensureModuleEnabledForTrust, resolveFeatureId } from "../services/permissionService.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith("image/")),
});
const router = Router();
router.use(requireAuth);

const PRODUCT_COLUMNS = "id, product_name, category_id, alias_name, product_code, product_type, attributes, status, sort_order, root_product_id, created_at";
const CATALOG_RPC = "get_products_by_trust_id";
const PRODUCT_FEATURE_KEY = "Products";

// Sends the 403 response itself when access should be denied, mirroring
// ensureTrustAccess/ensureProductAccess below so callers can just
// `if (!(await ensureProductPermission(req, res, "view"))) return;`
async function ensureProductPermission(req, res, action = "view") {
  return Boolean(await ensureFeatureAccess(req, res, PRODUCT_FEATURE_KEY, action, "products"));
}

function isDuplicateCodeMessage(message) {
  return /product_catalog_code_unique/i.test(message || "") || /duplicate key/i.test(message || "");
}

function normalizeId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function normalizeBasicPayload(body) {
  const sortOrderRaw = String(body.sort_order ?? "").trim();
  const sortOrder = sortOrderRaw ? parseInt(sortOrderRaw, 10) : null;
  return {
    product_name: body.product_name,
    category_id: normalizeId(body.category_id),
    alias_name: body.alias_name || null,
    product_code: body.code || null,
    product_type: body.product_type || "Product",
    sort_order: Number.isInteger(sortOrder) && sortOrder >= 1 ? sortOrder : 0,
  };
}

// p_trust_id is only enforced by the RPC for the `upsert_category` and
// `upsert_variants_bulk` actions; every other product/price/subscription/image/
// attribute-value action ignores it, so those callers leave trustId null and
// skip the extra lookup query.
async function callCatalogRpc(action, payload, trustId = null) {
  const { data, error } = await supabaseAdmin.rpc(CATALOG_RPC, {
    p_trust_id: trustId,
    p_action: action,
    p_payload: payload ?? null,
  });
  if (error) return { data: null, error };
  if (data?.success === false) return { data: null, error: new Error(data.error || `Failed action: ${action}`) };
  return { data, error: null };
}

async function fetchProductRow(productId) {
  return supabaseAdmin.from("product_catalog").select(PRODUCT_COLUMNS).eq("id", productId).single();
}

async function countActiveProductImages(productId, excludedImageIds = []) {
  let query = supabaseAdmin
    .from("product_images")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId)
    .eq("status", "active");

  if (excludedImageIds.length > 0) {
    query = query.not("id", "in", `(${excludedImageIds.join(",")})`);
  }

  return query;
}

async function ensureProductHasActiveImage(productId) {
  const { count, error } = await countActiveProductImages(productId);
  if (error) return { ok: false, error };
  if (!count) {
    return {
      ok: false,
      status: 400,
      message: "At least one product image is required before activating this product.",
    };
  }
  return { ok: true };
}

async function ensureProductHasPrice(productId) {
  const { count, error } = await supabaseAdmin
    .from("product_price")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);

  if (error) return { ok: false, error };
  if (!count) {
    return {
      ok: false,
      status: 400,
      message: "Product pricing is required before activating this product.",
    };
  }
  return { ok: true };
}

async function ensureProductCanActivate(productId) {
  const imageCheck = await ensureProductHasActiveImage(productId);
  if (!imageCheck.ok || imageCheck.error) return imageCheck;
  return ensureProductHasPrice(productId);
}

async function fetchCreatedAtByProductId(productIds) {
  const ids = [...new Set(productIds.map((id) => normalizeId(id)).filter(Boolean))];
  if (ids.length === 0) return new Map();

  const { data, error } = await supabaseAdmin
    .from("product_catalog")
    .select("id, created_at")
    .in("id", ids);
  if (error) throw error;
  return new Map((data || []).map((row) => [String(row.id), row.created_at ?? null]));
}

// Looks up the trust that owns an existing product (via its category) and
// verifies the logged-in user is allowed to touch that trust. Sends the
// 403/404 response itself when access should be denied.
async function ensureProductAccess(req, res, productId) {
  const { trustId, error } = await getProductTrustId(productId);
  if (error) {
    res.status(500).json({ ok: false, message: error.message });
    return false;
  }
  if (!trustId) {
    res.status(404).json({ ok: false, message: "Product not found." });
    return false;
  }
  return ensureTrustAccess(req, res, trustId);
}

async function uploadProductImages(productId, files) {
  const { count: existingCount } = await supabaseAdmin
    .from("product_images")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);

  const urls = [];
  const uploadErrors = [];
  let nextSortOrder = existingCount || 0;

  for (const file of files) {
    let processed;
    try {
      processed = await processImage(file);
    } catch (processError) {
      uploadErrors.push(`${file.originalname}: ${processError.message || "Could not process image."}`);
      continue;
    }
    const path = `products/${productId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${processed.ext}`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from("product-images")
      .upload(path, processed.buffer, { contentType: processed.mimetype, upsert: true });
    if (uploadError) {
      uploadErrors.push(`${file.originalname}: ${uploadError.message}`);
      continue;
    }
    const { data } = supabaseAdmin.storage.from("product-images").getPublicUrl(path);
    if (data?.publicUrl) {
      const { error: insertError } = await callCatalogRpc("upsert_image", {
        product_id: normalizeId(productId),
        image_url: data.publicUrl,
        sort_order: nextSortOrder,
        size: processed.sizeKb,
      });
      if (insertError) {
        uploadErrors.push(`${file.originalname}: ${insertError.message}`);
        continue;
      }
      urls.push(data.publicUrl);
      nextSortOrder += 1;
    }
  }

  if (files.length > 0 && urls.length === 0) {
    const reason = uploadErrors.length > 0 ? uploadErrors.join(" | ") : "No image URL generated.";
    return { urls: [], error: `Image upload failed: ${reason}` };
  }

  if (uploadErrors.length > 0) {
    return { urls, error: `Some images failed to upload: ${uploadErrors.join(" | ")}` };
  }

  return { urls, error: null };
}

// Shapes one product for the detail endpoints. Returns { product } or { error }.
async function loadProductDetail(productId) {
  const { data: product, error: productError } = await fetchProductRow(productId);
  if (productError) return { error: productError };

  const { data: imageRows, error: imageError } = await supabaseAdmin
    .from("product_images")
    .select("id, image_url, sort_order, size")
    .eq("product_id", productId)
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });
  if (imageError) return { error: imageError };

  const { data: specRows, error: specError } = await supabaseAdmin
    .from("product_attribute_values")
    .select("id, attribute_id, value")
    .eq("product_id", productId)
    .eq("status", "active");
  if (specError) return { error: specError };

  const { data: priceRows, error: priceError } = await supabaseAdmin
    .from("product_price")
    .select("id, mrp, discount_pct, transport_fee, gst_pct, member_price, billing_type")
    .eq("product_id", productId)
    .limit(1);
  if (priceError) return { error: priceError };

  let subscription = null;
  if (priceRows?.[0]?.id) {
    // Only the active row should be treated as "the" subscription — a switch to
    // Product type deactivates rather than deletes the old row (see the
    // /subscription/deactivate route), so a stale inactive row must not resurface
    // here as if it were still live.
    const { data: subscriptionRows, error: subscriptionError } = await supabaseAdmin
      .from("product_subscription")
      .select("id, auto_renewal, duration, duration_unit, custom_duration_days, max_renewal_count")
      .eq("price_id", priceRows[0].id)
      .eq("status", "active")
      .limit(1);
    if (subscriptionError) return { error: subscriptionError };
    subscription = subscriptionRows?.[0] || null;
  }

  return {
    product: {
      id: product.id,
      product_name: product.product_name,
      category_id: product.category_id,
      alias_name: product.alias_name ?? null,
      code: product.product_code ?? null,
      product_type: product.product_type ?? "Product",
      sort_order: product.sort_order ?? 0,
      status: product.status ?? null,
      root_product_id: product.root_product_id ?? null,
      specs: (specRows || []).map((row) => ({
        id: row.id,
        attribute_id: row.attribute_id,
        value: row.value,
      })),
      pricing: priceRows?.[0]
        ? {
            mrp: priceRows[0].mrp ?? "",
            discount_pct: priceRows[0].discount_pct ?? "",
            transport_fee: priceRows[0].transport_fee ?? "",
            gst_pct: priceRows[0].gst_pct ?? "",
            member_price: priceRows[0].member_price ?? "",
            billing_type: priceRows[0].billing_type ?? "one_time",
          }
        : null,
      images: (imageRows || []).map((row) => ({
        id: row.id,
        image_url: row.image_url,
        sort_order: row.sort_order ?? 0,
        imageSizeKb: row.size ?? null,
      })),
      subscription: subscription
        ? {
            id: subscription.id,
            auto_renewal: subscription.auto_renewal ?? false,
            duration: subscription.duration ?? null,
            duration_unit: subscription.duration_unit ?? null,
            custom_duration_days: subscription.custom_duration_days ?? null,
            max_renewal_count: subscription.max_renewal_count ?? null,
          }
        : null,
    },
  };
}

function parseRemovedImageIds(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(normalizeId).filter(Boolean))];
  } catch {
    return [];
  }
}

function parsePositiveIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(normalizeId).filter(Boolean))];
}

function getActiveProductImages(product = {}) {
  return (product.images || [])
    .filter((image) => image?.status !== "inactive")
    .sort(
      (left, right) =>
        Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0) ||
        String(left.id ?? "").localeCompare(String(right.id ?? "")),
    );
}

function compareCreatedAtDesc(left, right) {
  const leftTime = Date.parse(left.created_at || left.createdAt || "");
  const rightTime = Date.parse(right.created_at || right.createdAt || "");
  const safeLeftTime = Number.isNaN(leftTime) ? 0 : leftTime;
  const safeRightTime = Number.isNaN(rightTime) ? 0 : rightTime;
  return safeRightTime - safeLeftTime || String(right.id ?? "").localeCompare(String(left.id ?? ""));
}

router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json([]);
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureModuleEnabledForTrust(req, res, trustId, "products", "Products"))) return;
  if (!(await ensureProductPermission(req, res, "view"))) return;

  const { data, error } = await supabaseAdmin.rpc(CATALOG_RPC, { p_trust_id: trustId, p_action: "get" });
  if (error) return res.status(500).json({ message: error.message });
  if (!data?.success) return res.status(500).json({ message: data?.error || "Failed to load products." });

  const products = [];
  for (const category of data.categories || []) {
    for (const product of category.products || []) {
      const activeImages = getActiveProductImages(product);
      products.push({
        id: product.id,
        name: product.product_name,
        categoryId: category.id,
        aliasName: product.alias_name ?? null,
        productCode: product.product_code ?? null,
        productType: product.product_type ?? null,
        attributes: product.attributes ?? {},
        status: product.status ?? null,
        sortOrder: product.sort_order ?? 0,
        rootProductId: product.root_product_id ?? null,
        created_at: product.created_at ?? null,
        imageUrl: activeImages[0]?.image_url ?? null,
        imageSizeKb: activeImages[0]?.size ?? null,
      });
    }
  }

  try {
    const createdAtById = await fetchCreatedAtByProductId(products.map((product) => product.id));
    for (const product of products) {
      product.created_at = product.created_at ?? createdAtById.get(String(product.id)) ?? null;
    }
  } catch (createdAtError) {
    return res.status(500).json({ message: createdAtError.message });
  }

  products.sort(compareCreatedAtDesc);

  res.json(products);
});

router.get("/tab-visibility", async (req, res) => {
  const trustId = String(req.query?.trustId || "").trim();
  if (!trustId) return res.status(400).json({ success: false, message: "trustId is required" });

  const featureId = await resolveFeatureId("Product");
  if (!featureId) return res.json({ success: true, visible: false });

  const { data, error } = await supabaseAdmin
    .from(process.env.FEATURE_FLAGS_TABLE || "feature_flags")
    .select("is_enabled")
    .eq("trust_id", trustId)
    .eq("tier", "general")
    .eq("features_id", featureId)
    .maybeSingle();

  if (error) return res.status(500).json({ success: false, message: error.message });
  res.json({ success: true, visible: Boolean(data?.is_enabled) });
});

router.get("/catalog/list", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.status(400).json({ ok: false, message: "trustId is required." });
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureModuleEnabledForTrust(req, res, trustId, "products", "Products"))) return;
  if (!(await ensureProductPermission(req, res, "view"))) return;

  const { data, error } = await supabaseAdmin.rpc(CATALOG_RPC, { p_trust_id: trustId, p_action: "get" });
  if (error) return res.status(500).json({ ok: false, message: error.message });
  if (!data?.success) return res.status(500).json({ ok: false, message: data?.error || "Failed to load products." });

  res.json({ ok: true, categories: data?.categories || [] });
});

router.get("/:id", async (req, res) => {
  const productId = req.params.id;
  if (!(await ensureProductAccess(req, res, productId))) return;
  if (!(await ensureProductPermission(req, res, "view"))) return;

  const detail = await loadProductDetail(productId);
  if (detail.error) return res.status(500).json({ message: detail.error.message });
  res.json({ ok: true, product: detail.product });
});

// ---------------------------------------------------------------------------
// Product variants (child products where product_catalog.root_product_id = parent)
// ---------------------------------------------------------------------------

const PRODUCT_IMAGE_BUCKET = "product-images";
const VARIANT_IMAGE_FIELD_PREFIX = "variantImages__";

// Like ensureProductAccess, but hands back the owning trust id so the bulk RPC
// can be called with the parent product's real trust.
async function resolveAccessibleProductTrust(req, res, productId) {
  const { trustId, error } = await getProductTrustId(productId);
  if (error) {
    res.status(500).json({ ok: false, message: error.message });
    return null;
  }
  if (!trustId) {
    res.status(404).json({ ok: false, message: "Product not found." });
    return null;
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return null;
  return trustId;
}

function parseOptionalNumber(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function safePathSegment(value) {
  return String(value).replace(/[^A-Za-z0-9_-]/g, "_");
}

function parseVariantRows(raw) {
  if (!raw) return { error: "variants is required." };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "variants must be valid JSON." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return { error: "At least one variant is required." };
  return { rows: parsed };
}

function variantRowKey(row) {
  return normalizeId(row?.variant_id) || normalizeId(row?.tempId);
}

// Structural / critical-field validation. Frontend validation is UX only, so
// this re-checks what the RPC and storage layout depend on.
function validateVariantRows(rows) {
  const rowKeys = new Set();
  const codes = new Set();
  const combos = new Set();
  for (const [index, row] of rows.entries()) {
    const label = `Variant ${index + 1}`;
    if (!row || typeof row !== "object") return `${label}: invalid row.`;
    const rowKey = variantRowKey(row);
    if (!rowKey) return `${label}: variant_id or tempId is required.`;
    if (rowKeys.has(rowKey)) return `${label}: duplicate row identity.`;
    rowKeys.add(rowKey);

    if (!String(row.product_name ?? "").trim()) return `${label}: name is required.`;
    const code = String(row.product_code ?? "").trim().toLowerCase();
    if (!code) return `${label}: product code is required.`;
    if (codes.has(code)) return `${label}: product code "${row.product_code}" is used by another variant.`;
    codes.add(code);

    const specs = Array.isArray(row.specs) ? row.specs : [];
    for (const spec of specs) {
      if (!normalizeId(spec?.attribute_id)) return `${label}: specification attribute is missing.`;
      if (!String(spec?.value ?? "").trim()) return `${label}: all specification values are required.`;
    }
    const combo = specs
      .map((spec) => `${spec.attribute_id}=${String(spec.value).trim().toLowerCase()}`)
      .sort()
      .join("|");
    if (combo) {
      if (combos.has(combo)) return `${label}: the same specification combination is used by another variant.`;
      combos.add(combo);
    }

    const pricing = row.pricing || {};
    for (const [field, name] of [
      ["mrp", "MRP"],
      ["discount_pct", "Discount"],
      ["transport_fee", "Transport fee"],
      ["gst_pct", "GST"],
      ["member_price", "Member price"],
    ]) {
      const provided = pricing[field] !== null && pricing[field] !== undefined && String(pricing[field]).trim() !== "";
      const value = parseOptionalNumber(pricing[field]);
      if (provided && value === null) return `${label}: ${name} must be a number.`;
      if (value !== null && value < 0) return `${label}: ${name} cannot be negative.`;
    }
    if (parseOptionalNumber(pricing.mrp) === null) return `${label}: MRP is required.`;
    if (parseOptionalNumber(pricing.gst_pct) === null) return `${label}: GST is required.`;
  }
  return null;
}

async function removeStoragePaths(paths) {
  if (paths.length === 0) return;
  try {
    const { error } = await supabaseAdmin.storage.from(PRODUCT_IMAGE_BUCKET).remove(paths);
    if (error) console.error("Variant image cleanup failed:", error.message);
  } catch (cleanupError) {
    console.error("Variant image cleanup failed:", cleanupError);
  }
}

function uploadVariantImageFiles(req, res, next) {
  upload.any()(req, res, (error) => {
    if (!error) return next();
    const message = error.code === "LIMIT_FILE_SIZE" ? "Each image must be 5MB or smaller." : error.message || "Invalid upload.";
    res.status(400).json({ ok: false, message });
  });
}

function collectRowImageIds(row) {
  return [
    ...(Array.isArray(row.existingImages) ? row.existingImages : []).map((image) => normalizeId(image?.id)),
    ...parsePositiveIds(row.removedImageIds),
  ].filter(Boolean);
}

function collectInheritedImageIds(row) {
  return (Array.isArray(row.inheritedImages) ? row.inheritedImages : []).map((image) => normalizeId(image?.source_image_id)).filter(Boolean);
}

// Confirms the submitted existing variants belong to this parent and that every
// retained / removed image id belongs to its own variant. Returns the stored
// image rows keyed by id so retained images are rebuilt from stored values.
async function verifyVariantOwnership(parentId, rows) {
  const variantIds = rows.map((row) => normalizeId(row.variant_id)).filter(Boolean);
  if (variantIds.length > 0) {
    const { data, error } = await supabaseAdmin
      .from("product_catalog")
      .select("id")
      .eq("root_product_id", parentId)
      .in("id", variantIds);
    if (error) return { error: error.message };
    if ((data || []).length !== new Set(variantIds).size) {
      return { status: 400, error: "One or more variants do not belong to this product." };
    }
  }

  const imageIds = [...new Set(rows.flatMap(collectRowImageIds))];
  const imagesById = new Map();
  if (imageIds.length > 0) {
    const { data, error } = await supabaseAdmin
      .from("product_images")
      .select("id, product_id, image_url, size")
      .in("id", imageIds);
    if (error) return { error: error.message };
    for (const image of data || []) imagesById.set(String(image.id), image);
  }

  for (const row of rows) {
    const variantId = normalizeId(row.variant_id);
    for (const id of collectRowImageIds(row)) {
      const image = imagesById.get(String(id));
      if (!variantId || !image || String(image.product_id) !== String(variantId)) {
        return { status: 400, error: "One or more image ids do not belong to their variant." };
      }
    }
  }

  // Images copied from the parent product: each source image must be one of the parent's own.
  const sourceIds = [...new Set(rows.flatMap((row) => collectInheritedImageIds(row)))];
  const parentImagesById = new Map();
  if (sourceIds.length > 0) {
    const { data, error } = await supabaseAdmin
      .from("product_images")
      .select("id, image_url, size")
      .eq("product_id", parentId)
      .eq("status", "active")
      .in("id", sourceIds);
    if (error) return { error: error.message };
    for (const image of data || []) parentImagesById.set(String(image.id), image);
    if (parentImagesById.size !== sourceIds.length) {
      return { status: 400, error: "One or more copied images do not belong to the parent product." };
    }
  }
  return { imagesById, parentImagesById };
}

router.post("/:parentId/variants/bulk", uploadVariantImageFiles, async (req, res) => {
  const parentId = normalizeId(req.params.parentId);
  const uploadedPaths = [];
  try {
    const trustId = await resolveAccessibleProductTrust(req, res, parentId);
    if (!trustId) return;
    if (!(await ensureProductPermission(req, res, "edit"))) return;

    const { data: parentRow, error: parentError } = await supabaseAdmin
      .from("product_catalog")
      .select("id, root_product_id")
      .eq("id", parentId)
      .maybeSingle();
    if (parentError) return res.status(500).json({ ok: false, message: parentError.message });
    if (!parentRow) return res.status(404).json({ ok: false, message: "Product not found." });
    if (parentRow.root_product_id) {
      return res.status(400).json({ ok: false, message: "Variants can only be added to a parent product." });
    }

    const { rows, error: parseError } = parseVariantRows(req.body?.variants);
    if (parseError) return res.status(400).json({ ok: false, message: parseError });
    const validationError = validateVariantRows(rows);
    if (validationError) return res.status(400).json({ ok: false, message: validationError });

    const ownership = await verifyVariantOwnership(parentId, rows);
    if (ownership.error) return res.status(ownership.status || 500).json({ ok: false, message: ownership.error });

    // Map each uploaded file to its row via the field name variantImages__<rowKey>.
    const filesByRowKey = new Map();
    const rowKeys = new Set(rows.map(variantRowKey));
    for (const file of req.files || []) {
      if (!file.fieldname.startsWith(VARIANT_IMAGE_FIELD_PREFIX)) continue;
      const rowKey = file.fieldname.slice(VARIANT_IMAGE_FIELD_PREFIX.length);
      if (!rowKeys.has(rowKey)) {
        return res.status(400).json({ ok: false, message: `Image uploaded for an unknown variant row (${rowKey}).` });
      }
      if (!filesByRowKey.has(rowKey)) filesByRowKey.set(rowKey, []);
      filesByRowKey.get(rowKey).push(file);
    }

    const rpcVariants = [];
    for (const row of rows) {
      const rowKey = variantRowKey(row);
      const retained = (Array.isArray(row.existingImages) ? row.existingImages : [])
        .map((image) => {
          const stored = ownership.imagesById.get(String(image?.id));
          if (!stored) return null;
          const sortOrder = parseInt(image.sort_order, 10);
          return {
            id: stored.id,
            image_url: stored.image_url,
            size: stored.size ?? null,
            sort_order: Number.isInteger(sortOrder) ? sortOrder : 0,
            status: "active",
          };
        })
        .filter(Boolean);

      // Parent images copied onto a new variant become new image rows that point at the same files.
      const inherited = (Array.isArray(row.inheritedImages) ? row.inheritedImages : []).map((image, index) => {
        const source = ownership.parentImagesById.get(String(normalizeId(image?.source_image_id)));
        const sortOrder = parseInt(image.sort_order, 10);
        return { image_url: source.image_url, size: source.size ?? null, sort_order: Number.isInteger(sortOrder) ? sortOrder : index, status: "active" };
      });
      retained.push(...inherited);

      let nextSortOrder = retained.reduce((max, image) => Math.max(max, image.sort_order + 1), 0);
      const uploadedImages = [];
      const rowFiles = filesByRowKey.get(rowKey) || [];
      // The client may send an explicit order per new file (e.g. when a new photo is made the cover).
      const fileOrders =
        Array.isArray(row.newImageOrders) && row.newImageOrders.length === rowFiles.length
          ? row.newImageOrders.map((order) => parseInt(order, 10))
          : null;
      for (const [fileIndex, file] of rowFiles.entries()) {
        let processed;
        try {
          processed = await processImage(file);
        } catch (processError) {
          await removeStoragePaths(uploadedPaths);
          return res.status(400).json({
            ok: false,
            message: `${file.originalname}: ${processError.message || "Could not process image."}`,
          });
        }
        const path = `variants/${parentId}/${safePathSegment(rowKey)}/${Date.now()}-${Math.random().toString(36).slice(2)}.${processed.ext}`;
        const { error: uploadError } = await supabaseAdmin.storage
          .from(PRODUCT_IMAGE_BUCKET)
          .upload(path, processed.buffer, { contentType: processed.mimetype, upsert: false });
        if (uploadError) {
          await removeStoragePaths(uploadedPaths);
          return res.status(500).json({ ok: false, message: `${file.originalname}: ${uploadError.message}` });
        }
        uploadedPaths.push(path);
        const { data: urlData } = supabaseAdmin.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(path);
        const explicitOrder = fileOrders?.[fileIndex];
        uploadedImages.push({
          image_url: urlData?.publicUrl,
          size: processed.sizeKb,
          sort_order: Number.isInteger(explicitOrder) ? explicitOrder : nextSortOrder,
          status: "active",
        });
        nextSortOrder += 1;
      }

      const pricing = row.pricing || {};
      const sortOrder = parseInt(row.sort_order, 10);
      rpcVariants.push({
        variant_id: normalizeId(row.variant_id),
        product_name: String(row.product_name).trim(),
        product_code: String(row.product_code).trim(),
        status: row.status || "active",
        sort_order: Number.isInteger(sortOrder) ? sortOrder : 0,
        attribute_values: (Array.isArray(row.specs) ? row.specs : []).map((spec) => ({
          id: normalizeId(spec.id),
          attribute_id: spec.attribute_id,
          value: String(spec.value).trim(),
          status: spec.status || "active",
        })),
        pricing: {
          id: normalizeId(pricing.id),
          mrp: parseOptionalNumber(pricing.mrp),
          discount_pct: parseOptionalNumber(pricing.discount_pct) ?? 0,
          transport_fee: parseOptionalNumber(pricing.transport_fee) ?? 0,
          gst_pct: parseOptionalNumber(pricing.gst_pct),
          member_price: parseOptionalNumber(pricing.member_price) ?? 0,
          billing_type: pricing.billing_type || "one_time",
          status: pricing.status || "active",
          platform_fee: parseOptionalNumber(pricing.platform_fee),
        },
        images: [...retained, ...uploadedImages],
        removed_image_ids: parsePositiveIds(row.removedImageIds),
      });
    }

    // The single RPC call for the whole Save.
    const { data, error } = await callCatalogRpc(
      "upsert_variants_bulk",
      { parent_id: parentId, variants: rpcVariants },
      trustId,
    );
    if (error) {
      await removeStoragePaths(uploadedPaths);
      const duplicate = isDuplicateCodeMessage(error.message);
      return res.status(duplicate ? 409 : 500).json({
        ok: false,
        message: duplicate ? "A product code is already in use." : error.message,
      });
    }

    res.json({ ...(data && typeof data === "object" ? data : {}), ok: true });
  } catch (error) {
    await removeStoragePaths(uploadedPaths);
    console.error(`Bulk variant save failed for product ${parentId}:`, error);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, message: error.message || "Failed to save variants." });
    }
  }
});

// ---------------------------------------------------------------------------
// Bulk create of standalone products: POST /api/products/bulk (multipart)
//   products                 JSON array of product rows, each with a unique tempId
//   productImages__<tempId>  that product's images, primary first
// ---------------------------------------------------------------------------

// Same 5MB-per-image limit and image/* rule as `upload`, but a non-image is rejected
// instead of silently dropped, and the total file count is capped.
const bulkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: MAX_BULK_FILES },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith("image/")) return cb(null, true);
    cb(Object.assign(new Error(`${file.originalname}: only image files are allowed.`), { code: "INVALID_IMAGE_TYPE" }));
  },
});

function uploadBulkProductFiles(req, res, next) {
  bulkUpload.any()(req, res, (error) => {
    if (!error) return next();
    const message =
      error.code === "LIMIT_FILE_SIZE" ? "Each image must be 5MB or smaller."
      : error.code === "LIMIT_FILE_COUNT" ? `Too many images (at most ${MAX_BULK_FILES} per request).`
      : error.message || "Invalid upload.";
    res.status(400).json({ ok: false, success: false, message });
  });
}

// The trust comes from the products' categories (same source the single-product create route
// uses): every category must exist and belong to one trust the user can access.
async function resolveBulkTrust(req, res, rows) {
  const categoryIds = [...new Set(rows.map((row) => normalizeId(row.category_id)))];
  const { data, error } = await supabaseAdmin.from("product_categories").select("id, trust_id").in("id", categoryIds);
  if (error) {
    res.status(500).json({ ok: false, success: false, message: error.message });
    return null;
  }
  if ((data || []).length !== categoryIds.length) {
    res.status(400).json({ ok: false, success: false, message: "One or more categories do not exist." });
    return null;
  }
  const trustIds = [...new Set(data.map((category) => String(category.trust_id)))];
  if (trustIds.length !== 1) {
    res.status(400).json({ ok: false, success: false, message: "All products must belong to the same trust." });
    return null;
  }
  if (!(await ensureTrustAccess(req, res, trustIds[0]))) return null;
  return trustIds[0];
}

router.post("/bulk", uploadBulkProductFiles, async (req, res) => {
  const fail = (status, message, extra = {}) => res.status(status).json({ ok: false, success: false, message, ...extra });
  const pathsByTempId = new Map();
  const allPaths = () => [...pathsByTempId.values()].flat();
  try {
    // Permission first: nothing is uploaded or sent to the RPC for a user who can't add products.
    if (!(await ensureProductPermission(req, res, "add"))) return;

    const { rows, error: parseError } = parseBulkProducts(req.body?.products);
    if (parseError) return fail(400, parseError);
    const validationError = validateBulkProducts(rows);
    if (validationError) return fail(400, validationError);

    const trustId = await resolveBulkTrust(req, res, rows);
    if (!trustId) return;

    const { filesByTempId, error: fileError } = groupBulkFiles(req.files, rows);
    if (fileError) return fail(400, fileError);

    console.log(
      `Bulk product save: ${rows.length} product(s)`,
      rows.map((row) => `${row.tempId.trim()}:${filesByTempId.get(row.tempId.trim()).length} image(s)`).join(", "),
    );

    const rpcProducts = [];
    for (const [index, row] of rows.entries()) {
      const tempId = row.tempId.trim();
      const images = [];
      pathsByTempId.set(tempId, []);
      for (const [fileIndex, file] of filesByTempId.get(tempId).entries()) {
        let processed;
        try {
          processed = await processImage(file);
        } catch (processError) {
          await removeStoragePaths(allPaths());
          return fail(400, `${file.originalname}: ${processError.message || "Could not process image."}`);
        }
        const path = `products/bulk/${safePathSegment(tempId)}/${Date.now()}-${Math.random().toString(36).slice(2)}.${processed.ext}`;
        const { error: uploadError } = await supabaseAdmin.storage
          .from(PRODUCT_IMAGE_BUCKET)
          .upload(path, processed.buffer, { contentType: processed.mimetype, upsert: false });
        if (uploadError) {
          await removeStoragePaths(allPaths());
          return fail(500, `${file.originalname}: ${uploadError.message}`);
        }
        pathsByTempId.get(tempId).push(path);
        const { data: urlData } = supabaseAdmin.storage.from(PRODUCT_IMAGE_BUCKET).getPublicUrl(path);
        images.push({ image_url: urlData?.publicUrl, size: processed.sizeKb, sort_order: fileIndex, status: "active" });
      }
      rpcProducts.push(toRpcProduct(row, index, images));
    }

    // The single RPC call for the whole batch. No per-product fallback: if the function is
    // missing or fails, that error is returned as is. Both a transport `error` and a logical
    // `data.success === false` are failures and trigger the same cleanup.
    const { data, error } = await supabaseAdmin.rpc(BULK_RPC_NAME, { p_trust_id: trustId, p_payload: { products: rpcProducts } });
    if (error || data?.success === false) {
      await removeStoragePaths(allPaths());
      const detail = data?.error || error?.message;
      console.error(`Bulk product save failed (${rows.length} product(s)): ${detail || data?.message}`);
      const duplicate = isDuplicateCodeMessage(`${detail || ""} ${data?.message || ""}`);
      return fail(duplicate ? 409 : 500, duplicate ? "A product code is already in use." : data?.message || detail || "Unable to save products", { error: detail });
    }

    const mapped = mapBulkRpcResult(data, rows);
    if (mapped.failedCount > 0) {
      // Only the images of products that did not save are orphaned.
      await removeStoragePaths(mapped.results.filter((r) => r.status === "failed").flatMap((r) => pathsByTempId.get(r.tempId) || []));
      return fail(422, "Some products could not be saved.", { savedCount: mapped.savedCount, failedCount: mapped.failedCount, results: mapped.results });
    }
    res.json({ ok: true, success: true, savedCount: mapped.savedCount, results: mapped.results });
  } catch (error) {
    await removeStoragePaths(allPaths());
    console.error("Bulk product save failed:", error);
    if (!res.headersSent) fail(500, error.message || "Unable to save products.");
  }
});

router.get("/:parentId/variants", async (req, res) => {
  const parentId = normalizeId(req.params.parentId);
  const trustId = await resolveAccessibleProductTrust(req, res, parentId);
  if (!trustId) return;
  if (!(await ensureProductPermission(req, res, "view"))) return;

  const detail = await loadProductDetail(parentId);
  if (detail.error) return res.status(500).json({ ok: false, message: detail.error.message });

  const { data: parentRow, error: parentError } = await supabaseAdmin
    .from("product_catalog")
    .select("root_product_id")
    .eq("id", parentId)
    .maybeSingle();
  if (parentError) return res.status(500).json({ ok: false, message: parentError.message });
  if (parentRow?.root_product_id) {
    return res.status(400).json({ ok: false, message: "This product is a variant, not a parent product." });
  }

  const { data: catalog, error: catalogError } = await supabaseAdmin.rpc(CATALOG_RPC, {
    p_trust_id: trustId,
    p_action: "get",
  });
  if (catalogError) return res.status(500).json({ ok: false, message: catalogError.message });
  if (!catalog?.success) return res.status(500).json({ ok: false, message: catalog?.error || "Failed to load attributes." });
  // Spec values can point at attributes defined on any category in the hierarchy, so
  // resolve names from every category, not just the product's own.
  const attributes = (catalog.categories || []).flatMap((category) =>
    (category.attributes_schema || []).map((attr) => ({
      id: attr.id,
      category_id: category.id,
      attribute_name: attr.attribute_name,
      status: attr.status ?? "active",
      attribute_type: attr.attribute_type ?? "display",
    })),
  );

  const { data: children, error: childrenError } = await supabaseAdmin
    .from("product_catalog")
    .select(`${PRODUCT_COLUMNS}, root_product_id`)
    .eq("root_product_id", parentId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (childrenError) return res.status(500).json({ ok: false, message: childrenError.message });

  const childIds = (children || []).map((child) => child.id);
  const specsByChild = new Map();
  const priceByChild = new Map();
  const imagesByChild = new Map();
  if (childIds.length > 0) {
    const [specResult, priceResult, imageResult] = await Promise.all([
      supabaseAdmin
        .from("product_attribute_values")
        .select("id, product_id, attribute_id, value, status")
        .in("product_id", childIds)
        .eq("status", "active"),
      supabaseAdmin.from("product_price").select("*").in("product_id", childIds),
      supabaseAdmin
        .from("product_images")
        .select("id, product_id, image_url, sort_order, size, status")
        .in("product_id", childIds)
        .eq("status", "active")
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true }),
    ]);
    const failure = specResult.error || priceResult.error || imageResult.error;
    if (failure) return res.status(500).json({ ok: false, message: failure.message });

    for (const row of specResult.data || []) {
      const key = String(row.product_id);
      if (!specsByChild.has(key)) specsByChild.set(key, []);
      specsByChild.get(key).push({ id: row.id, attribute_id: row.attribute_id, value: row.value, status: row.status ?? "active" });
    }
    for (const row of priceResult.data || []) {
      const key = String(row.product_id);
      if (!priceByChild.has(key)) priceByChild.set(key, row);
    }
    for (const row of imageResult.data || []) {
      const key = String(row.product_id);
      if (!imagesByChild.has(key)) imagesByChild.set(key, []);
      imagesByChild.get(key).push({
        id: row.id,
        image_url: row.image_url,
        sort_order: row.sort_order ?? 0,
        size: row.size ?? null,
        status: row.status ?? "active",
      });
    }
  }

  const variants = (children || []).map((child) => {
    const price = priceByChild.get(String(child.id));
    return {
      variant_id: child.id,
      product_name: child.product_name,
      product_code: child.product_code ?? null,
      status: child.status ?? null,
      sort_order: child.sort_order ?? 0,
      specs: specsByChild.get(String(child.id)) || [],
      pricing: price
        ? {
            id: price.id,
            mrp: price.mrp ?? 0,
            discount_pct: price.discount_pct ?? 0,
            transport_fee: price.transport_fee ?? 0,
            gst_pct: price.gst_pct ?? 0,
            member_price: price.member_price ?? 0,
            billing_type: price.billing_type ?? "one_time",
            status: price.status ?? "active",
            platform_fee: price.platform_fee ?? null,
          }
        : null,
      images: imagesByChild.get(String(child.id)) || [],
    };
  });

  res.json({ ok: true, parent: detail.product, attributes, variants });
});

// Light check used by the product editor to show "View variants" without loading every variant.
router.get("/:parentId/variants/count", async (req, res) => {
  const parentId = normalizeId(req.params.parentId);
  const trustId = await resolveAccessibleProductTrust(req, res, parentId);
  if (!trustId) return;
  if (!(await ensureProductPermission(req, res, "view"))) return;

  const { count, error } = await supabaseAdmin
    .from("product_catalog")
    .select("id", { count: "exact", head: true })
    .eq("root_product_id", parentId);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, count: count ?? 0 });
});

router.post("/draft", async (req, res) => {
  const basic = normalizeBasicPayload(req.body);
  if (!basic.product_name || !basic.category_id) {
    return res.status(400).json({ ok: false, message: "Product name and category are required." });
  }

  const { trustId: categoryTrustId, error: categoryLookupError } = await getCategoryTrustId(basic.category_id);
  if (categoryLookupError) return res.status(500).json({ ok: false, message: categoryLookupError.message });
  if (!(await ensureTrustAccess(req, res, categoryTrustId))) return;
  if (!(await ensureProductPermission(req, res, "add"))) return;

  const { data, error } = await callCatalogRpc("upsert_product", { ...basic, status: "draft" });
  if (error) {
    if (isDuplicateCodeMessage(error.message)) {
      return res.status(409).json({
        ok: false,
        code: "DUPLICATE_PRODUCT_CODE",
        message: "This product code already exists. Please try a different product code.",
      });
    }
    return res.status(500).json({ ok: false, message: error.message });
  }

  const { data: product, error: fetchError } = await fetchProductRow(data.id);
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  res.json({ ok: true, product });
});

router.patch("/:id", async (req, res) => {
  if (!(await ensureProductAccess(req, res, req.params.id))) return;
  if (!(await ensureProductPermission(req, res, "edit"))) return;

  const basic = normalizeBasicPayload(req.body);
  if (!basic.product_name || !basic.category_id) {
    return res.status(400).json({ ok: false, message: "Product name and category are required." });
  }

  // If the product is being moved to a different category, that category must
  // also belong to a trust the user has access to.
  const { trustId: newCategoryTrustId, error: categoryLookupError } = await getCategoryTrustId(basic.category_id);
  if (categoryLookupError) return res.status(500).json({ ok: false, message: categoryLookupError.message });
  if (!(await ensureTrustAccess(req, res, newCategoryTrustId))) return;

  const { error } = await callCatalogRpc("upsert_product", { id: normalizeId(req.params.id), ...basic });
  if (error) {
    if (isDuplicateCodeMessage(error.message)) {
      return res.status(409).json({
        ok: false,
        code: "DUPLICATE_PRODUCT_CODE",
        message: "This product code already exists. Please try a different product code.",
      });
    }
    return res.status(500).json({ ok: false, message: error.message });
  }

  const { data: product, error: fetchError } = await fetchProductRow(req.params.id);
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  res.json({ ok: true, product });
});

router.patch("/:id/status", async (req, res) => {
  if (!(await ensureProductAccess(req, res, req.params.id))) return;
  if (!(await ensureProductPermission(req, res, "edit"))) return;

  const status = String(req.body?.status || "").trim().toLowerCase();
  if (!["active", "inactive", "draft"].includes(status)) {
    return res.status(400).json({ ok: false, message: "Invalid status." });
  }

  if (status === "active") {
    const activationCheck = await ensureProductCanActivate(req.params.id);
    if (activationCheck.error) return res.status(500).json({ ok: false, message: activationCheck.error.message });
    if (!activationCheck.ok) return res.status(activationCheck.status).json({ ok: false, message: activationCheck.message });
  }

  const { error } = await callCatalogRpc("upsert_product", { id: normalizeId(req.params.id), status });
  if (error) return res.status(500).json({ ok: false, message: error.message });

  const { data: product, error: fetchError } = await fetchProductRow(req.params.id);
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  res.json({ ok: true, product });
});

router.patch("/:id/specs", async (req, res) => {
  const productId = req.params.id;
  if (!(await ensureProductAccess(req, res, productId))) return;
  if (!(await ensureProductPermission(req, res, "edit"))) return;

  const specs = Array.isArray(req.body.specs) ? req.body.specs : [];
  const removedSpecIds = parsePositiveIds(req.body.removedSpecIds);
  const commaSeparatedSpec = specs.find((spec) => String(spec?.value || "").includes(","));
  if (commaSeparatedSpec) {
    return res.status(400).json({
      ok: false,
      message: "Commas are not allowed in specification values. Add each value separately.",
    });
  }

  for (const specId of removedSpecIds) {
    const { error } = await callCatalogRpc("delete_attribute_value", { id: specId });
    if (error) return res.status(500).json({ ok: false, message: `Specification delete failed: ${error.message}` });
  }

  const specRows = specs
    .filter((spec) => spec.attribute_id && String(spec.value || "").trim())
    .map((spec) => ({
      ...(normalizeId(spec.id) ? { id: normalizeId(spec.id) } : {}),
      product_id: normalizeId(productId),
      attribute_id: normalizeId(spec.attribute_id),
      value: String(spec.value).trim(),
    }));

  for (const spec of specRows) {
    const { error } = await callCatalogRpc("upsert_attribute_value", spec);
    if (error) return res.status(500).json({ ok: false, message: `Specification save failed: ${error.message}` });
  }

  res.json({ ok: true, removedSpecIds });
});

router.patch("/:id/images", upload.array("images"), async (req, res) => {
  const productId = req.params.id;
  try {
    if (!(await ensureProductAccess(req, res, productId))) return;
    if (!(await ensureProductPermission(req, res, "edit"))) return;

    const files = req.files || [];
    const removedImageIds = parseRemovedImageIds(req.body?.removedImageIds);

    const { data: product, error: productError } = await fetchProductRow(productId);
    if (productError) return res.status(500).json({ ok: false, message: productError.message });

    if (removedImageIds.length > 0) {
      const { data: ownedImageRows, error: ownershipError } = await supabaseAdmin
        .from("product_images")
        .select("id")
        .eq("product_id", productId)
        .in("id", removedImageIds);
      if (ownershipError) return res.status(500).json({ ok: false, message: ownershipError.message });

      const ownedImageIds = new Set((ownedImageRows || []).map((row) => String(row.id)));
      if (ownedImageIds.size !== removedImageIds.length) {
        return res.status(400).json({ ok: false, message: "One or more image ids do not belong to this product." });
      }
    }

    if (String(product?.status || "").toLowerCase() === "active") {
      const { count: remainingImageCount, error: imageCountError } = await countActiveProductImages(productId, removedImageIds);
      if (imageCountError) return res.status(500).json({ ok: false, message: imageCountError.message });
      if ((remainingImageCount || 0) + files.length === 0) {
        return res.status(400).json({
          ok: false,
          message: "Active products must keep at least one image. Add a replacement image before removing the last one.",
        });
      }
    }

    const uploadResult = files.length > 0 ? await uploadProductImages(productId, files) : { urls: [], error: null };
    if (uploadResult.error && uploadResult.urls.length === 0) {
      return res.status(500).json({ ok: false, message: uploadResult.error });
    }

    for (const imageId of removedImageIds) {
      const { error } = await callCatalogRpc("delete_image", { id: imageId });
      if (error) return res.status(500).json({ ok: false, message: `Image delete failed: ${error.message}` });
    }

    if (uploadResult.error) {
      return res.json({ ok: false, message: uploadResult.error, urls: uploadResult.urls, removedImageIds });
    }
    res.json({ ok: true, urls: uploadResult.urls, removedImageIds });
  } catch (error) {
    console.error(`Product image upload failed for product ${productId}:`, error);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, message: error.message || "Failed to process product images." });
    }
  }
});

router.patch("/:id/pricing", async (req, res) => {
  const productId = req.params.id;
  if (!(await ensureProductAccess(req, res, productId))) return;
  if (!(await ensureProductPermission(req, res, "edit"))) return;

  const pricing = req.body || {};

  // Updates the existing product_price row in place instead of delete-then-insert —
  // product_subscription.price_id (RESTRICT) and product_purchases.product_price_id
  // (NO ACTION) both reference this row, so keeping its id stable means neither ever
  // needs to be touched or re-pointed by a pricing save.
  const { data: existingPriceRows, error: existingPriceError } = await supabaseAdmin
    .from("product_price")
    .select("id")
    .eq("product_id", productId)
    .limit(1);
  if (existingPriceError) return res.status(500).json({ ok: false, message: existingPriceError.message });
  const existingPriceId = existingPriceRows?.[0]?.id ?? null;

  const { data: rpcData, error } = await callCatalogRpc("upsert_price", {
    ...(existingPriceId ? { id: existingPriceId } : {}),
    product_id: normalizeId(productId),
    mrp: pricing.mrp ?? 0,
    discount_pct: pricing.discount_pct ?? 0,
    transport_fee: pricing.transport_fee ?? 0,
    gst_pct: pricing.gst_pct ?? 18,
    member_price: pricing.member_price ?? null,
    billing_type: pricing.billing_type ?? "one_time",
  });
  if (error) return res.status(500).json({ ok: false, message: `Price save failed: ${error.message}` });

  // The RPC's UPDATE branch uses coalesce(), which can't null out member_price once
  // set — a direct update clears it when the caller explicitly sent an empty value,
  // same pattern as category image removal below.
  if (existingPriceId && (pricing.member_price === "" || pricing.member_price == null)) {
    const { error: clearError } = await supabaseAdmin
      .from("product_price")
      .update({ member_price: null })
      .eq("id", rpcData.id);
    if (clearError) return res.status(500).json({ ok: false, message: clearError.message });
  }

  const { data, error: fetchError } = await supabaseAdmin
    .from("product_price")
    .select("id, product_id, mrp, discount_pct, transport_fee, gst_pct, member_price, billing_type")
    .eq("id", rpcData.id)
    .single();
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  res.json({ ok: true, price: data });
});

router.post("/:id/subscription", async (req, res) => {
  const productId = req.params.id;
  if (!(await ensureProductAccess(req, res, productId))) return;
  if (!(await ensureProductPermission(req, res, "edit"))) return;

  const payload = req.body || {};

  const priceId = normalizeId(payload.price_id);
  if (!priceId) {
    return res.status(400).json({ ok: false, message: "Price is required for subscription." });
  }

  const duration = payload.duration != null && payload.duration !== "" ? Number(payload.duration) : null;
  const customDurationDays =
    payload.custom_duration_days != null && payload.custom_duration_days !== ""
      ? Number(payload.custom_duration_days)
      : null;
  const autoRenewal = Boolean(payload.auto_renewal);
  const durationUnit = payload.duration_unit || null;
  const maxRenewalCount =
    payload.max_renewal_count != null && payload.max_renewal_count !== "" ? Number(payload.max_renewal_count) : null;

  // Delete-then-insert (like pricing) instead of a plain upsert: the RPC's UPDATE
  // branch uses coalesce(), which can't null out duration/custom_duration_days when
  // duration_unit changes, so a fresh row is used on every save instead.
  const { error: deleteError } = await supabaseAdmin.from("product_subscription").delete().eq("price_id", priceId);
  if (deleteError) return res.status(500).json({ ok: false, message: deleteError.message });

  const { data: rpcData, error } = await callCatalogRpc("upsert_subscription", {
    product_id: normalizeId(productId),
    price_id: priceId,
    duration,
    duration_unit: durationUnit,
    custom_duration_days: customDurationDays,
    auto_renewal: autoRenewal,
    max_renewal_count: maxRenewalCount,
  });
  if (error) return res.status(500).json({ ok: false, message: `Subscription save failed: ${error.message}` });

  const { data, error: fetchError } = await supabaseAdmin
    .from("product_subscription")
    .select("id, product_id, price_id, duration, duration_unit, custom_duration_days, auto_renewal, max_renewal_count")
    .eq("id", rpcData.id)
    .single();
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  res.json({ ok: true, subscription: data });
});

// Switching an existing Subscription product to Product type must not delete its
// subscription history — it's soft-deactivated (status -> inactive) instead, same
// pattern as category/attribute soft-delete elsewhere in this app.
router.patch("/:id/subscription/deactivate", async (req, res) => {
  const productId = req.params.id;
  if (!(await ensureProductAccess(req, res, productId))) return;
  if (!(await ensureProductPermission(req, res, "edit"))) return;

  const subscriptionId = req.body?.id;
  if (!subscriptionId) {
    return res.status(400).json({ ok: false, message: "Subscription id is required." });
  }

  const { error } = await callCatalogRpc("upsert_subscription", {
    id: subscriptionId,
    status: "inactive",
  });
  if (error) return res.status(500).json({ ok: false, message: `Failed to deactivate subscription: ${error.message}` });

  res.json({ ok: true });
});

router.patch("/:id/finalize", async (req, res) => {
  const productId = req.params.id;
  if (!(await ensureProductAccess(req, res, productId))) return;
  if (!(await ensureProductPermission(req, res, "edit"))) return;

  const activationCheck = await ensureProductCanActivate(productId);
  if (activationCheck.error) return res.status(500).json({ ok: false, message: activationCheck.error.message });
  if (!activationCheck.ok) return res.status(activationCheck.status).json({ ok: false, message: activationCheck.message });

  const { error } = await callCatalogRpc("upsert_product", { id: normalizeId(productId), status: "active" });
  if (error) return res.status(500).json({ ok: false, message: error.message });

  const { data, error: fetchError } = await fetchProductRow(productId);
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  const { data: imageRows } = await supabaseAdmin
    .from("product_images")
    .select("image_url")
    .eq("product_id", productId)
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true })
    .limit(1);

  res.json({
    ok: true,
    product: {
      id: data.id,
      name: data.product_name,
      categoryId: data.category_id,
      aliasName: data.alias_name ?? null,
      productCode: data.product_code ?? null,
      productType: data.product_type ?? null,
      status: data.status,
      sortOrder: data.sort_order ?? 0,
      created_at: data.created_at ?? null,
      imageUrl: imageRows?.[0]?.image_url ?? null,
    },
  });
});

router.delete("/:id", async (req, res) => {
  const productId = req.params.id;
  if (!(await ensureProductAccess(req, res, productId))) return;
  if (!(await ensureProductPermission(req, res, "delete"))) return;

  const { error: imageDeleteError } = await supabaseAdmin.from("product_images").delete().eq("product_id", productId);
  if (imageDeleteError) return res.status(500).json({ ok: false, message: imageDeleteError.message });

  const { error: specDeleteError } = await supabaseAdmin
    .from("product_attribute_values")
    .delete()
    .eq("product_id", productId);
  if (specDeleteError) return res.status(500).json({ ok: false, message: specDeleteError.message });

  const { error: priceDeleteError } = await supabaseAdmin.from("product_price").delete().eq("product_id", productId);
  if (priceDeleteError) return res.status(500).json({ ok: false, message: priceDeleteError.message });

  const { error: productDeleteError } = await supabaseAdmin.from("product_catalog").delete().eq("id", productId);
  if (productDeleteError) return res.status(500).json({ ok: false, message: productDeleteError.message });

  res.json({ ok: true });
});

export default router;
