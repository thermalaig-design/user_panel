import { Router } from "express";
import multer from "multer";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { processImage } from "../lib/imageProcessor.js";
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

const PRODUCT_COLUMNS = "id, product_name, category_id, alias_name, product_code, product_type, attributes, status, sort_order, created_at";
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

// p_trust_id is only enforced by the RPC for the `upsert_category` action; every
// product/price/subscription/image/attribute-value action below ignores it, so
// passing null here avoids an extra lookup query with no functional benefit.
async function callCatalogRpc(action, payload) {
  const { data, error } = await supabaseAdmin.rpc(CATALOG_RPC, {
    p_trust_id: null,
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

  const { data: product, error: productError } = await fetchProductRow(productId);
  if (productError) return res.status(500).json({ message: productError.message });

  const { data: imageRows, error: imageError } = await supabaseAdmin
    .from("product_images")
    .select("id, image_url, sort_order, size")
    .eq("product_id", productId)
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });
  if (imageError) return res.status(500).json({ message: imageError.message });

  const { data: specRows, error: specError } = await supabaseAdmin
    .from("product_attribute_values")
    .select("id, attribute_id, value")
    .eq("product_id", productId)
    .eq("status", "active");
  if (specError) return res.status(500).json({ message: specError.message });

  const { data: priceRows, error: priceError } = await supabaseAdmin
    .from("product_price")
    .select("id, mrp, discount_pct, transport_fee, gst_pct, member_price, billing_type")
    .eq("product_id", productId)
    .limit(1);
  if (priceError) return res.status(500).json({ message: priceError.message });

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
    if (subscriptionError) return res.status(500).json({ message: subscriptionError.message });
    subscription = subscriptionRows?.[0] || null;
  }

  res.json({
    ok: true,
    product: {
      id: product.id,
      product_name: product.product_name,
      category_id: product.category_id,
      alias_name: product.alias_name ?? null,
      code: product.product_code ?? null,
      product_type: product.product_type ?? "Product",
      sort_order: product.sort_order ?? 0,
      status: product.status ?? null,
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
  });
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
