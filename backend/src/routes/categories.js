import { Router } from "express";
import multer from "multer";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { processImage } from "../lib/imageProcessor.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith("image/")),
});
const router = Router();
const CATEGORY_BUCKET = "category-images";

function normalizeCategoryId(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function uploadCategoryImage(name, file) {
  if (!file) return { imageUrl: null, size: null, error: null };
  const processed = await processImage(file);
  const safeName = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const path = `categories/${safeName}-${Date.now()}.${processed.ext}`;

  const { error: uploadError } = await supabaseAdmin.storage
    .from(CATEGORY_BUCKET)
    .upload(path, processed.buffer, { contentType: processed.mimetype, upsert: true });
  if (uploadError) return { imageUrl: null, size: null, error: uploadError.message };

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
    const key = row.parent_id ?? null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(row.id);
  }

  const descendants = [];
  const stack = [categoryId];
  const visited = new Set([categoryId]);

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

  let result = await supabaseAdmin
    .from("product_categories")
    .select("id, name, parent_id, image_url, trust_id, status")
    .eq("trust_id", trustId);

  if (result.error) {
    const message = String(result.error.message || "");
    if (message.toLowerCase().includes("trust_id")) {
      return res.status(422).json({
        message: "DB schema issue: `product_categories.trust_id` missing hai. Isliye trust-wise category filtering possible nahi hai.",
      });
    }
    return res.status(500).json({ message: message || "Failed to load categories." });
  }

  const rows = (result.data || []).map((row) => ({
    id: row.id,
    name: row.name ?? `Category ${row.id}`,
    parent_id: row.parent_id ?? null,
    image_url: row.image_url ?? null,
    status: row.status ?? null,
  }));

  res.json(rows);
});

router.post("/", upload.single("image"), async (req, res) => {
  const { name, parentId, trustId } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ ok: false, message: "Category name is required." });
  }

  const { imageUrl, size, error: imageError } = await uploadCategoryImage(name, req.file);
  if (imageError) {
    return res.status(500).json({ ok: false, message: `Category image upload failed: ${imageError}` });
  }

  const normalizedParentId = parentId ? Number(parentId) : null;
  const validParentId = Number.isFinite(normalizedParentId) ? normalizedParentId : null;

  const payload = {
    name: name.trim(),
    parent_id: validParentId,
    image_url: imageUrl,
    trust_id: trustId || null,
    size,
  };

  const { error } = await supabaseAdmin.from("product_categories").insert(payload);
  if (error?.message?.toLowerCase()?.includes("trust_id")) {
    return res.status(422).json({
      ok: false,
      message: "DB schema issue: `product_categories.trust_id` missing hai. Trust-specific category create nahi ho sakta jab tak migration na ho.",
    });
  }
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true });
});

router.patch("/:id/image", upload.single("image"), async (req, res) => {
  const categoryId = req.params.id;
  const shouldRemove = String(req.body.remove || "").toLowerCase() === "true";

  if (shouldRemove) {
    const { data, error } = await supabaseAdmin
      .from("product_categories")
      .update({ image_url: null, size: null })
      .eq("id", categoryId)
      .select("id, name, parent_id, image_url")
      .single();
    if (error) return res.status(500).json({ ok: false, message: error.message });
    return res.json({ ok: true, category: data });
  }

  if (!req.file) {
    return res.status(400).json({ ok: false, message: "No image file provided." });
  }

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from("product_categories")
    .select("id, name")
    .eq("id", categoryId)
    .single();
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  const { imageUrl, size, error: imageError } = await uploadCategoryImage(existing.name, req.file);
  if (imageError) {
    return res.status(500).json({ ok: false, message: `Category image upload failed: ${imageError}` });
  }

  const { data, error } = await supabaseAdmin
    .from("product_categories")
    .update({ image_url: imageUrl, size })
    .eq("id", categoryId)
    .select("id, name, parent_id, image_url")
    .single();
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, category: data });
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

  if (normalizedParentId !== null) {
    const { data: parentCategory, error: parentError } = await getCategoryById(normalizedParentId);
    if (parentError) return res.status(500).json({ ok: false, message: parentError.message });
    if (!parentCategory) {
      return res.status(400).json({ ok: false, message: "Selected parent category does not exist." });
    }

    const { rows: descendantIds, error: descendantError } = await getCategoryDescendants(normalizedParentId);
    if (descendantError) return res.status(500).json({ ok: false, message: descendantError.message });
    if (descendantIds.includes(Number(categoryId))) {
      return res.status(400).json({ ok: false, message: "Category cannot be moved under its own descendant." });
    }
  }

  const { data, error } = await supabaseAdmin
    .from("product_categories")
    .update({
      name,
      parent_id: normalizedParentId,
    })
    .eq("id", categoryId)
    .select("id, name, parent_id, image_url, trust_id")
    .single();

  if (error) return res.status(500).json({ ok: false, message: error.message });
  res.json({ ok: true, category: data });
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

  const { data, error } = await supabaseAdmin
    .from("product_categories")
    .update({ status })
    .eq("id", categoryId)
    .select("id, name, parent_id, image_url, trust_id, status")
    .single();

  if (error) return res.status(500).json({ ok: false, message: error.message });
  res.json({ ok: true, category: data });
});

router.delete("/:id", async (req, res) => {
  const categoryId = normalizeCategoryId(req.params.id);
  if (!categoryId) {
    return res.status(400).json({ ok: false, message: "Invalid category id." });
  }

  const { data: category, error: categoryError } = await getCategoryById(categoryId);
  if (categoryError) return res.status(500).json({ ok: false, message: categoryError.message });
  if (!category) return res.status(404).json({ ok: false, message: "Category not found." });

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
    .from("product_attributes")
    .select("id, category_id")
    .in("category_id", categoryIds);
  if (attributeError) return res.status(500).json({ ok: false, message: attributeError.message });

  const attributeIds = (attributeRows || []).map((row) => row.id);

  const { data: appDisplayRows, error: appDisplayError } = await supabaseAdmin
    .from("app_display")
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
      .from("product_attributes")
      .delete()
      .in("id", attributeIds);
    if (attributeDeleteError) return res.status(500).json({ ok: false, message: attributeDeleteError.message });
  }

  if ((appDisplayRows || []).length > 0) {
    const { error: appDisplayDeleteError } = await supabaseAdmin
      .from("app_display")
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
