import { Router } from "express";
import multer from "multer";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { processImage } from "../lib/imageProcessor.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";
import { ensureFeatureAccess, ensureModuleEnabledForTrust } from "../services/permissionService.js";

const MAX_UPLOAD_MB = 5;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith("image/")),
});
const router = Router();
router.use(requireAuth);
const CATEGORY_BUCKET = "category-images";
const CATALOG_RPC = "get_products_by_trust_id";
const PRODUCT_FEATURE_KEY = "Products";

// Categories/attributes/app-display are all part of "Manage Products" and
// "App Display" on the frontend, which are both gated under the "products"
// moduleId — so they all share this one "Product" feature permission.
async function ensureCategoryPermission(req, res, action = "view") {
  return Boolean(await ensureFeatureAccess(req, res, PRODUCT_FEATURE_KEY, action, "products"));
}

// Catches errors multer throws before the route handler runs (e.g. oversized
// files) and turns them into a JSON response instead of Express's default
// non-JSON error page, which the frontend can't parse a message out of.
function handleUploadError(err, req, res, next) {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ ok: false, message: `Image is too large. Maximum allowed size is ${MAX_UPLOAD_MB}MB.` });
  }
  if (err) {
    return res.status(400).json({ ok: false, message: err.message || "Image upload failed." });
  }
  next();
}

function normalizeCategoryId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

async function callCatalogRpc(trustId, action, payload) {
  const { data, error } = await supabaseAdmin.rpc(CATALOG_RPC, {
    p_trust_id: trustId ?? null,
    p_action: action,
    p_payload: payload ?? null,
  });
  if (error) return { data: null, error };
  if (data?.success === false) return { data: null, error: new Error(data.error || `Failed action: ${action}`) };
  return { data, error: null };
}

async function uploadCategoryImage(name, file) {
  if (!file) return { imageUrl: null, size: null, error: null };
  const processed = await processImage(file);
  const safeName = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const path = `categories/${safeName}-${Date.now()}.${processed.ext}`;

  const { error: uploadError } = await supabaseAdmin.storage
    .from(CATEGORY_BUCKET)
    .upload(path, processed.buffer, { contentType: processed.mimetype, upsert: true });
  if (uploadError) {
    return { imageUrl: null, size: null, error: uploadError.message || uploadError.error || "Storage upload failed." };
  }

  const { data } = supabaseAdmin.storage.from(CATEGORY_BUCKET).getPublicUrl(path);
  return { imageUrl: data?.publicUrl ?? null, size: processed.sizeKb, error: null };
}

async function getCategoryById(categoryId) {
  const { data, error } = await supabaseAdmin
    .from("product_categories")
    .select("id, name, parent_id, image_url, trust_id")
    .eq("id", categoryId)
    .maybeSingle();
  if (error) return { data: null, error };
  return { data, error: null };
}

async function getCategoryDescendants(categoryId) {
  const { data: allRows, error } = await supabaseAdmin
    .from("product_categories")
    .select("id, parent_id")
    .order("id", { ascending: true });
  if (error) return { rows: [], error };

  const byParent = new Map();
  for (const row of allRows || []) {
    const key = normalizeCategoryId(row.parent_id);
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(normalizeCategoryId(row.id));
  }

  const descendants = [];
  const rootId = normalizeCategoryId(categoryId);
  const stack = [rootId];
  const visited = new Set([rootId]);

  while (stack.length > 0) {
    const current = stack.pop();
    const children = byParent.get(current) || [];
    for (const childId of children) {
      if (visited.has(childId)) continue;
      visited.add(childId);
      descendants.push(childId);
      stack.push(childId);
    }
  }

  return { rows: descendants, error: null };
}

async function deleteCategoryImageByUrl(imageUrl) {
  if (!imageUrl) return;
  const bucketMarker = `${CATEGORY_BUCKET}/`;
  const idx = imageUrl.indexOf(bucketMarker);
  if (idx === -1) return;
  const pathStart = idx + bucketMarker.length;
  const path = imageUrl.slice(pathStart).split("?")[0];
  if (!path) return;
  await supabaseAdmin.storage.from(CATEGORY_BUCKET).remove([path]);
}

router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json([]);
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureModuleEnabledForTrust(req, res, trustId, "products", "Products"))) return;
  if (!(await ensureCategoryPermission(req, res, "view"))) return;

  const { data, error } = await callCatalogRpc(trustId, "get");
  if (error) return res.status(500).json({ message: error.message });

  const categoryIds = (data.categories || []).map((row) => normalizeCategoryId(row.id)).filter(Boolean);
  let sizeRows = [];
  if (categoryIds.length > 0) {
    const { data: fetchedSizeRows, error: sizeError } = await supabaseAdmin
      .from("product_categories")
      .select("id, img_size")
      .in("id", categoryIds);
    if (sizeError) return res.status(500).json({ message: sizeError.message });
    sizeRows = fetchedSizeRows || [];
  }
  const sizeById = new Map((sizeRows || []).map((row) => [String(row.id), row.img_size]));

  const rows = (data.categories || []).map((row) => ({
    id: normalizeCategoryId(row.id),
    name: row.name ?? `Category ${row.id}`,
    parent_id: normalizeCategoryId(row.parent_id),
    image_url: row.image_url ?? null,
    status: row.status ?? null,
    imageSizeKb: sizeById.has(String(row.id)) ? sizeById.get(String(row.id)) : null,
  }));

  res.json(rows);
});

router.post("/", upload.single("image"), handleUploadError, async (req, res) => {
  const { name, parentId, trustId } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ ok: false, message: "Category name is required." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureCategoryPermission(req, res, "add"))) return;

  const { imageUrl, size, error: imageError } = await uploadCategoryImage(name, req.file);
  if (imageError) {
    return res.status(500).json({ ok: false, message: `Category image upload failed: ${imageError}` });
  }

  const normalizedParentId = normalizeCategoryId(parentId);

  const { data, error } = await callCatalogRpc(trustId || null, "upsert_category", {
    name: name.trim(),
    parent_id: normalizedParentId,
    image_url: imageUrl,
    img_size: size,
    status: "active",
  });
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, id: data.id });
});

router.patch("/:id/image", upload.single("image"), handleUploadError, async (req, res) => {
  const categoryId = req.params.id;
  const shouldRemove = String(req.body.remove || "").toLowerCase() === "true";

  const { data: existingCategory, error: existingError } = await getCategoryById(categoryId);
  if (existingError) return res.status(500).json({ ok: false, message: existingError.message });
  if (!existingCategory) return res.status(404).json({ ok: false, message: "Category not found." });
  if (!(await ensureTrustAccess(req, res, existingCategory.trust_id))) return;
  if (!(await ensureCategoryPermission(req, res, "edit"))) return;

  // Removing an image means setting image_url to NULL. The RPC's upsert_category
  // uses coalesce() internally, so it can never clear a field to NULL — a direct
  // table update is used for this specific case instead.
  if (shouldRemove) {
    const { data, error } = await supabaseAdmin
      .from("product_categories")
      .update({ image_url: null, img_size: null })
      .eq("id", categoryId)
      .select("id, name, parent_id, image_url")
      .single();
    if (error) return res.status(500).json({ ok: false, message: error.message });
    return res.json({ ok: true, category: data });
  }

  if (!req.file) {
    return res.status(400).json({ ok: false, message: "No image file provided." });
  }

  const existing = existingCategory;
  const { imageUrl, size, error: imageError } = await uploadCategoryImage(existing.name, req.file);
  if (imageError) {
    return res.status(500).json({ ok: false, message: `Category image upload failed: ${imageError}` });
  }

  const { error } = await callCatalogRpc(existing.trust_id, "upsert_category", {
    id: normalizeCategoryId(categoryId),
    image_url: imageUrl,
    img_size: size,
  });
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({
    ok: true,
    category: { id: existing.id, name: existing.name, parent_id: existing.parent_id, image_url: imageUrl },
  });
});

router.patch("/:id", async (req, res) => {
  const categoryId = req.params.id;
  const name = String(req.body.name || "").trim();
  const parentIdRaw = req.body.parentId;
  const normalizedParentId = parentIdRaw === "" || parentIdRaw == null ? null : normalizeCategoryId(parentIdRaw);

  if (!name) {
    return res.status(400).json({ ok: false, message: "Category name is required." });
  }

  if (normalizedParentId !== null && normalizedParentId === normalizeCategoryId(categoryId)) {
    return res.status(400).json({ ok: false, message: "A category cannot be its own parent." });
  }

  const { data: currentCategory, error: currentError } = await getCategoryById(categoryId);
  if (currentError) return res.status(500).json({ ok: false, message: currentError.message });
  if (!currentCategory) return res.status(404).json({ ok: false, message: "Category not found." });
  if (!(await ensureTrustAccess(req, res, currentCategory.trust_id))) return;
  if (!(await ensureCategoryPermission(req, res, "edit"))) return;

  if (normalizedParentId !== null) {
    const { data: parentCategory, error: parentError } = await getCategoryById(normalizedParentId);
    if (parentError) return res.status(500).json({ ok: false, message: parentError.message });
    if (!parentCategory) {
      return res.status(400).json({ ok: false, message: "Selected parent category does not exist." });
    }

    const { rows: descendantIds, error: descendantError } = await getCategoryDescendants(normalizeCategoryId(categoryId));
    if (descendantError) return res.status(500).json({ ok: false, message: descendantError.message });
    if (descendantIds.includes(normalizedParentId)) {
      return res.status(400).json({ ok: false, message: "Category cannot be moved under its own descendant." });
    }
  }

  // Moving a category to root means clearing parent_id to NULL, which the RPC's
  // coalesce()-based upsert can't do — handled with a direct update instead.
  if (normalizedParentId === null) {
    const { data, error } = await supabaseAdmin
      .from("product_categories")
      .update({ name, parent_id: null })
      .eq("id", categoryId)
      .select("id, name, parent_id, image_url, trust_id")
      .single();
    if (error) return res.status(500).json({ ok: false, message: error.message });
    return res.json({ ok: true, category: data });
  }

  const { error: rpcError } = await callCatalogRpc(currentCategory.trust_id, "upsert_category", {
    id: normalizeCategoryId(categoryId),
    name,
    parent_id: normalizedParentId,
  });
  if (rpcError) return res.status(500).json({ ok: false, message: rpcError.message });

  res.json({
    ok: true,
    category: {
      id: normalizeCategoryId(categoryId),
      name,
      parent_id: normalizedParentId,
      image_url: currentCategory.image_url,
      trust_id: currentCategory.trust_id,
    },
  });
});

router.patch("/:id/status", async (req, res) => {
  const categoryId = normalizeCategoryId(req.params.id);
  const status = String(req.body?.status || "").trim().toLowerCase();

  if (!categoryId) {
    return res.status(400).json({ ok: false, message: "Invalid category id." });
  }

  if (!["active", "inactive"].includes(status)) {
    return res.status(400).json({ ok: false, message: "Invalid status." });
  }

  const { data: existing, error: fetchError } = await getCategoryById(categoryId);
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });
  if (!existing) return res.status(404).json({ ok: false, message: "Category not found." });
  if (!(await ensureTrustAccess(req, res, existing.trust_id))) return;
  if (!(await ensureCategoryPermission(req, res, "edit"))) return;

  const { error } = await callCatalogRpc(existing.trust_id, "upsert_category", {
    id: categoryId,
    status,
  });
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, category: { ...existing, status } });
});

router.delete("/:id", async (req, res) => {
  const categoryId = normalizeCategoryId(req.params.id);
  if (!categoryId) {
    return res.status(400).json({ ok: false, message: "Invalid category id." });
  }

  const { data: category, error: categoryError } = await getCategoryById(categoryId);
  if (categoryError) return res.status(500).json({ ok: false, message: categoryError.message });
  if (!category) return res.status(404).json({ ok: false, message: "Category not found." });
  if (!(await ensureTrustAccess(req, res, category.trust_id))) return;
  if (!(await ensureCategoryPermission(req, res, "delete"))) return;

  const { rows: descendantIds, error: descendantError } = await getCategoryDescendants(categoryId);
  if (descendantError) return res.status(500).json({ ok: false, message: descendantError.message });
  const categoryIds = [categoryId, ...descendantIds];

  const { data: productRows, error: productError } = await supabaseAdmin
    .from("product_catalog")
    .select("id, category_id")
    .in("category_id", categoryIds);
  if (productError) return res.status(500).json({ ok: false, message: productError.message });
  const productIds = (productRows || []).map((row) => row.id);

  const { data: attributeRows, error: attributeError } = await supabaseAdmin
    .from("product_category_attributes")
    .select("id, category_id")
    .in("category_id", categoryIds);
  if (attributeError) return res.status(500).json({ ok: false, message: attributeError.message });

  const attributeIds = (attributeRows || []).map((row) => row.id);

  const { data: appDisplayRows, error: appDisplayError } = await supabaseAdmin
    .from("product_category_display_order")
    .select("id")
    .in("category_id", categoryIds);
  if (appDisplayError) return res.status(500).json({ ok: false, message: appDisplayError.message });

  if (productIds.length > 0) {
    const { error: productValueDeleteError } = await supabaseAdmin
      .from("product_attribute_values")
      .delete()
      .in("product_id", productIds);
    if (productValueDeleteError) return res.status(500).json({ ok: false, message: productValueDeleteError.message });

    const { error: productPriceDeleteError } = await supabaseAdmin
      .from("product_price")
      .delete()
      .in("product_id", productIds);
    if (productPriceDeleteError) return res.status(500).json({ ok: false, message: productPriceDeleteError.message });

    const { error: productImageDeleteError } = await supabaseAdmin
      .from("product_images")
      .delete()
      .in("product_id", productIds);
    if (productImageDeleteError) return res.status(500).json({ ok: false, message: productImageDeleteError.message });

    const { error: productDeleteError } = await supabaseAdmin
      .from("product_catalog")
      .delete()
      .in("id", productIds);
    if (productDeleteError) return res.status(500).json({ ok: false, message: productDeleteError.message });
  }

  if (attributeIds.length > 0) {
    const { error: valueDeleteError } = await supabaseAdmin
      .from("product_attribute_values")
      .delete()
      .in("attribute_id", attributeIds);
    if (valueDeleteError) return res.status(500).json({ ok: false, message: valueDeleteError.message });

    const { error: attributeDeleteError } = await supabaseAdmin
      .from("product_category_attributes")
      .delete()
      .in("id", attributeIds);
    if (attributeDeleteError) return res.status(500).json({ ok: false, message: attributeDeleteError.message });
  }

  if ((appDisplayRows || []).length > 0) {
    const { error: appDisplayDeleteError } = await supabaseAdmin
      .from("product_category_display_order")
      .delete()
      .in("category_id", categoryIds);
    if (appDisplayDeleteError) return res.status(500).json({ ok: false, message: appDisplayDeleteError.message });
  }

  const { data: categoryImageRows, error: categoryImageError } = await supabaseAdmin
    .from("product_categories")
    .select("image_url")
    .in("id", categoryIds);
  if (categoryImageError) return res.status(500).json({ ok: false, message: categoryImageError.message });

  for (const row of categoryImageRows || []) {
    if (row.image_url) {
      await deleteCategoryImageByUrl(row.image_url);
    }
  }

  const { error: categoryDeleteError } = await supabaseAdmin
    .from("product_categories")
    .delete()
    .in("id", categoryIds);
  if (categoryDeleteError) return res.status(500).json({ ok: false, message: categoryDeleteError.message });

  res.json({ ok: true });
});

export default router;
