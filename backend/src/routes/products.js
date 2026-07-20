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

const PRODUCT_COLUMNS = "id, product_name, category_id, alias_name, product_code, product_type, attributes, status, sort_order";

function isDuplicateCodeError(error) {
  return error.code === "23505" || /product_catalog_code_unique/i.test(error.message || "");
}

function normalizeBasicPayload(body) {
  const sortOrderRaw = String(body.sort_order ?? "").trim();
  const sortOrder = sortOrderRaw ? parseInt(sortOrderRaw, 10) : null;
  return {
    product_name: body.product_name,
    category_id: body.category_id != null && body.category_id !== "" ? Number(body.category_id) : null,
    alias_name: body.alias_name || null,
    product_code: body.code || null,
    product_type: body.product_type || "Product",
    sort_order: Number.isInteger(sortOrder) && sortOrder >= 1 ? sortOrder : 0,
  };
}

async function uploadProductImages(productId, files) {
  const { count: existingCount } = await supabaseAdmin
    .from("product_images")
    .select("id", { count: "exact", head: true })
    .eq("product_id", productId);

  const urls = [];
  const rows = [];
  const uploadErrors = [];

  for (const file of files) {
    const processed = await processImage(file);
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
      urls.push(data.publicUrl);
      rows.push({
        product_id: productId,
        image_url: data.publicUrl,
        sort_order: (existingCount || 0) + rows.length,
        size: processed.sizeKb,
      });
    }
  }

  if (rows.length > 0) {
    const { error: imageInsertError } = await supabaseAdmin.from("product_images").insert(rows);
    if (imageInsertError) {
      return { urls: [], error: `Image DB save failed: ${imageInsertError.message}` };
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

router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json([]);

  const { data: categoryRows, error: categoryError } = await supabaseAdmin
    .from("product_categories")
    .select("id")
    .eq("trust_id", trustId);
  if (categoryError) {
    return res.status(500).json({ message: categoryError.message });
  }

  const categoryIds = (categoryRows || []).map((row) => row.id);
  if (categoryIds.length === 0) return res.json([]);

  const result = await supabaseAdmin
    .from("product_catalog")
    .select(PRODUCT_COLUMNS)
    .eq("status", "active")
    .in("category_id", categoryIds)
    .order("id", { ascending: false });

  if (result.error) {
    return res.status(500).json({ message: result.error.message });
  }

  const data = result.data || [];
  const productIds = data.map((row) => row.id);
  let imageByProductId = new Map();
  if (productIds.length > 0) {
    const { data: imageRows } = await supabaseAdmin
      .from("product_images")
      .select("product_id, image_url, sort_order, id")
      .in("product_id", productIds)
      .order("sort_order", { ascending: true })
      .order("id", { ascending: true });

    imageByProductId = (imageRows || []).reduce((acc, row) => {
      if (!acc.has(row.product_id)) acc.set(row.product_id, row.image_url);
      return acc;
    }, new Map());
  }

  const products = data.map((row) => ({
    id: row.id,
    name: row.product_name,
    categoryId: row.category_id,
    aliasName: row.alias_name ?? null,
    productCode: row.product_code ?? null,
    productType: row.product_type ?? null,
    attributes: row.attributes ?? {},
    status: row.status ?? null,
    sortOrder: row.sort_order ?? 0,
    imageUrl: imageByProductId.get(row.id) ?? null,
  }));

  res.json(products);
});

router.get("/:id", async (req, res) => {
  const productId = req.params.id;

  const { data: product, error: productError } = await supabaseAdmin
    .from("product_catalog")
    .select(PRODUCT_COLUMNS)
    .eq("id", productId)
    .single();
  if (productError) return res.status(500).json({ message: productError.message });

  const { data: imageRows, error: imageError } = await supabaseAdmin
    .from("product_images")
    .select("id, image_url, sort_order")
    .eq("product_id", productId)
    .order("sort_order", { ascending: true })
    .order("id", { ascending: true });
  if (imageError) return res.status(500).json({ message: imageError.message });

  const { data: specRows, error: specError } = await supabaseAdmin
    .from("product_attribute_values")
    .select("attribute_id, value")
    .eq("product_id", productId);
  if (specError) return res.status(500).json({ message: specError.message });

  const { data: priceRows, error: priceError } = await supabaseAdmin
    .from("product_price")
    .select("mrp, discount_pct, transport_fee, gst_pct, member_price, billing_type")
    .eq("product_id", productId)
    .limit(1);
  if (priceError) return res.status(500).json({ message: priceError.message });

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
      })),
    },
  });
});

router.post("/draft", async (req, res) => {
  const basic = normalizeBasicPayload(req.body);
  if (!basic.product_name || !basic.category_id) {
    return res.status(400).json({ ok: false, message: "Product name and category are required." });
  }

  console.log("[products][draft] create request", {
    product_name: basic.product_name,
    category_id: basic.category_id,
    alias_name: basic.alias_name,
    product_code: basic.product_code,
    product_type: basic.product_type,
    sort_order: basic.sort_order,
  });

  const { data, error } = await supabaseAdmin
    .from("product_catalog")
    .insert({ ...basic, status: "draft" })
    .select(PRODUCT_COLUMNS)
    .single();

  if (error) {
    console.error("[products][draft] insert failed", {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    });
    if (isDuplicateCodeError(error)) {
      return res.status(409).json({
        ok: false,
        code: "DUPLICATE_PRODUCT_CODE",
        message: "This product code already exists. Please try a different product code.",
      });
    }
    return res.status(500).json({ ok: false, message: error.message });
  }

  res.json({ ok: true, product: data });
});

router.patch("/:id", async (req, res) => {
  const basic = normalizeBasicPayload(req.body);
  if (!basic.product_name || !basic.category_id) {
    return res.status(400).json({ ok: false, message: "Product name and category are required." });
  }

  const { data, error } = await supabaseAdmin
    .from("product_catalog")
    .update(basic)
    .eq("id", req.params.id)
    .select(PRODUCT_COLUMNS)
    .single();

  if (error) {
    if (isDuplicateCodeError(error)) {
      return res.status(409).json({
        ok: false,
        code: "DUPLICATE_PRODUCT_CODE",
        message: "This product code already exists. Please try a different product code.",
      });
    }
    return res.status(500).json({ ok: false, message: error.message });
  }

  res.json({ ok: true, product: data });
});

router.patch("/:id/status", async (req, res) => {
  const status = String(req.body?.status || "").trim().toLowerCase();
  if (!["active", "inactive", "draft"].includes(status)) {
    return res.status(400).json({ ok: false, message: "Invalid status." });
  }

  const { data, error } = await supabaseAdmin
    .from("product_catalog")
    .update({ status })
    .eq("id", req.params.id)
    .select(PRODUCT_COLUMNS)
    .single();

  if (error) {
    return res.status(500).json({ ok: false, message: error.message });
  }

  res.json({ ok: true, product: data });
});

router.patch("/:id/specs", async (req, res) => {
  const productId = req.params.id;
  const specs = Array.isArray(req.body.specs) ? req.body.specs : [];

  const { error: deleteError } = await supabaseAdmin.from("product_attribute_values").delete().eq("product_id", productId);
  if (deleteError) return res.status(500).json({ ok: false, message: deleteError.message });

  const specRows = specs
    .filter((spec) => spec.attribute_id && String(spec.value || "").trim())
    .map((spec) => ({
      product_id: productId,
      attribute_id: spec.attribute_id,
      value: String(spec.value).trim(),
    }));

  if (specRows.length > 0) {
    const { error } = await supabaseAdmin.from("product_attribute_values").insert(specRows);
    if (error) return res.status(500).json({ ok: false, message: `Specification save failed: ${error.message}` });
  }

  res.json({ ok: true });
});

router.patch("/:id/images", upload.array("images"), async (req, res) => {
  const productId = req.params.id;
  const files = req.files || [];
  if (files.length === 0) return res.json({ ok: true, urls: [] });

  const { urls, error } = await uploadProductImages(productId, files);
  if (error && urls.length === 0) {
    return res.status(500).json({ ok: false, message: error });
  }
  if (error) {
    return res.json({ ok: false, message: error, urls });
  }
  res.json({ ok: true, urls });
});

router.patch("/:id/pricing", async (req, res) => {
  const productId = req.params.id;
  const pricing = req.body || {};

  const { error: deleteError } = await supabaseAdmin.from("product_price").delete().eq("product_id", productId);
  if (deleteError) return res.status(500).json({ ok: false, message: deleteError.message });

  const pricePayload = {
    product_id: productId,
    mrp: pricing.mrp ?? 0,
    discount_pct: pricing.discount_pct ?? 0,
    transport_fee: pricing.transport_fee ?? 0,
    gst_pct: pricing.gst_pct ?? 18,
    member_price: pricing.member_price ?? null,
    billing_type: pricing.billing_type ?? "one_time",
  };

  const { data, error } = await supabaseAdmin
    .from("product_price")
    .insert(pricePayload)
    .select("id, product_id, mrp, discount_pct, transport_fee, gst_pct, member_price, billing_type")
    .single();
  if (error) return res.status(500).json({ ok: false, message: `Price save failed: ${error.message}` });

  res.json({ ok: true, price: data });
});

router.post("/:id/subscription", async (req, res) => {
  const productId = req.params.id;
  const payload = req.body || {};

  const priceId = payload.price_id != null && payload.price_id !== "" ? Number(payload.price_id) : null;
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

  const { data, error } = await supabaseAdmin
    .from("product_subscription")
    .insert({
      product_id: productId,
      price_id: priceId,
      duration,
      duration_unit: durationUnit,
      custom_duration_days: customDurationDays,
      auto_renewal: autoRenewal,
    })
    .select("id, product_id, price_id, duration, duration_unit, custom_duration_days, auto_renewal")
    .single();

  if (error) return res.status(500).json({ ok: false, message: `Subscription save failed: ${error.message}` });

  res.json({ ok: true, subscription: data });
});

router.patch("/:id/finalize", async (req, res) => {
  const productId = req.params.id;

  const { data, error } = await supabaseAdmin
    .from("product_catalog")
    .update({ status: "active" })
    .eq("id", productId)
    .select(PRODUCT_COLUMNS)
    .single();

  if (error) return res.status(500).json({ ok: false, message: error.message });

  const { data: imageRows } = await supabaseAdmin
    .from("product_images")
    .select("image_url")
    .eq("product_id", productId)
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
      imageUrl: imageRows?.[0]?.image_url ?? null,
    },
  });
});

router.delete("/:id", async (req, res) => {
  const productId = req.params.id;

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
