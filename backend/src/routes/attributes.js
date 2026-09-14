import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess, getCategoryTrustId } from "../middleware/trustAccess.js";
import { ensureFeatureAccess, ensureModuleEnabledForTrust } from "../services/permissionService.js";

const router = Router();
router.use(requireAuth);
const ATTRIBUTE_TYPE_OPTIONS = new Set(["display", "select", "multiselect"]);
const PRODUCT_FEATURE_KEY = "Products";

// Attributes are part of "Manage Products", gated under the same "products"
// moduleId/feature as categories and the catalog snapshot.
async function ensureAttributePermission(req, res, action = "view") {
  return Boolean(await ensureFeatureAccess(req, res, PRODUCT_FEATURE_KEY, action, "products"));
}

function normalizeAttributeType(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return ATTRIBUTE_TYPE_OPTIONS.has(normalized) ? normalized : null;
}

function normalizeId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function isDuplicateAttributeError(error) {
  return /duplicate key/i.test(error?.message || "") || error?.code === "23505";
}

function handleAttributeWriteError(res, error, fallbackMessage = "Failed to save attribute.") {
  if (isDuplicateAttributeError(error)) {
    return res.status(409).json({
      ok: false,
      code: "DUPLICATE_ATTRIBUTE",
      message: "This attribute already exists for the selected category.",
    });
  }
  return res.status(500).json({ ok: false, message: error?.message || fallbackMessage });
}

async function getAttributeCategoryId(attributeId) {
  const { data, error } = await supabaseAdmin
    .from("product_category_attributes")
    .select("category_id")
    .eq("id", attributeId)
    .maybeSingle();
  if (error) return { categoryId: null, error };
  return { categoryId: data?.category_id ?? null, error: null };
}

// Looks up the trust that owns an existing category attribute (via its
// category) and verifies the logged-in user is allowed to touch that trust.
async function ensureAttributeAccess(req, res, attributeId) {
  const { categoryId, error: lookupError } = await getAttributeCategoryId(attributeId);
  if (lookupError) {
    res.status(500).json({ ok: false, message: lookupError.message });
    return false;
  }
  if (!categoryId) {
    res.status(404).json({ ok: false, message: "Attribute not found." });
    return false;
  }
  const { trustId, error: trustError } = await getCategoryTrustId(categoryId);
  if (trustError) {
    res.status(500).json({ ok: false, message: trustError.message });
    return false;
  }
  return ensureTrustAccess(req, res, trustId);
}

// NOTE: this endpoint doesn't take a trustId (existing contract, used as a
// global lookup) so it's only gated by login, not by trust membership.
router.get("/", async (req, res) => {
  if (!(await ensureAttributePermission(req, res, "view"))) return;

  const { data, error } = await supabaseAdmin
    .from("product_category_attributes")
    .select("id, category_id, attribute_name, status, attribute_type")
    .order("id", { ascending: true });

  if (error) {
    return res.status(500).json({ message: error.message });
  }

  const rows = (data || []).map((row) => ({
    id: row.id,
    category_id: row.category_id,
    attribute_name: row.attribute_name ?? `Attribute ${row.id}`,
    status: row.status || "active",
    attribute_type: normalizeAttributeType(row.attribute_type) || "display",
  }));

  res.json(rows);
});

router.get("/values", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json([]);
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureModuleEnabledForTrust(req, res, trustId, "products", "Products"))) return;
  if (!(await ensureAttributePermission(req, res, "view"))) return;

  const { data: categoryRows, error: categoryError } = await supabaseAdmin
    .from("product_categories")
    .select("id")
    .eq("trust_id", trustId);
  if (categoryError) return res.status(500).json({ message: categoryError.message });

  const categoryIds = (categoryRows || []).map((row) => row.id);
  if (categoryIds.length === 0) return res.json([]);

  const { data: productRows, error: productError } = await supabaseAdmin
    .from("product_catalog")
    .select("id")
    .in("category_id", categoryIds);
  if (productError) return res.status(500).json({ message: productError.message });

  const productIds = (productRows || []).map((row) => row.id);
  if (productIds.length === 0) return res.json([]);

  const { data: valueRows, error: valueError } = await supabaseAdmin
    .from("product_attribute_values")
    .select("attribute_id, value")
    .in("product_id", productIds);
  if (valueError) return res.status(500).json({ message: valueError.message });

  const grouped = new Map();
  for (const row of valueRows || []) {
    const value = String(row.value ?? "").trim();
    if (!value) continue;
    if (!grouped.has(row.attribute_id)) grouped.set(row.attribute_id, new Set());
    grouped.get(row.attribute_id).add(value);
  }

  const result = Array.from(grouped.entries()).map(([attribute_id, values]) => ({
    attribute_id,
    values: Array.from(values),
  }));

  res.json(result);
});

router.patch("/:id", async (req, res) => {
  const attributeId = normalizeId(req.params.id);
  if (!(await ensureAttributeAccess(req, res, attributeId))) return;
  if (!(await ensureAttributePermission(req, res, "edit"))) return;

  const name = String(req.body.attribute_name || "").trim();
  if (!name) {
    return res.status(400).json({ ok: false, message: "Attribute name is required." });
  }

  const hasAttributeType = Object.prototype.hasOwnProperty.call(req.body || {}, "attribute_type");
  const attributeType = hasAttributeType ? normalizeAttributeType(req.body.attribute_type) : null;
  if (hasAttributeType && !attributeType) {
    return res.status(400).json({ ok: false, message: "Invalid attribute type." });
  }

  const { data, error } = await supabaseAdmin
    .from("product_category_attributes")
    .update({
      attribute_name: name,
      ...(attributeType ? { attribute_type: attributeType } : {}),
    })
    .eq("id", attributeId)
    .select("id, category_id, attribute_name, status, attribute_type")
    .single();
  if (error) return handleAttributeWriteError(res, error);

  res.json({
    ok: true,
    attribute: {
      id: data.id,
      category_id: data.category_id,
      attribute_name: data.attribute_name,
      status: data.status || "active",
      attribute_type: normalizeAttributeType(data.attribute_type) || "display",
    },
  });
});

router.delete("/:id", async (req, res) => {
  const attributeId = normalizeId(req.params.id);
  if (!(await ensureAttributeAccess(req, res, attributeId))) return;
  if (!(await ensureAttributePermission(req, res, "delete"))) return;

  const { error } = await supabaseAdmin
    .from("product_category_attributes")
    .update({ status: "inactive" })
    .eq("id", attributeId);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true });
});

router.post("/", async (req, res) => {
  const { category_id, attribute_name } = req.body;
  const name = String(attribute_name || "").trim();
  const categoryId = normalizeId(category_id);

  if (!name || !categoryId) {
    return res.status(400).json({ ok: false, message: "Category and attribute name are required." });
  }

  const hasAttributeType = Object.prototype.hasOwnProperty.call(req.body || {}, "attribute_type");
  const attributeType = hasAttributeType ? normalizeAttributeType(req.body.attribute_type) : "display";
  if (hasAttributeType && !attributeType) {
    return res.status(400).json({ ok: false, message: "Invalid attribute type." });
  }

  const { trustId, error: trustLookupError } = await getCategoryTrustId(categoryId);
  if (trustLookupError) return res.status(500).json({ ok: false, message: trustLookupError.message });
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureAttributePermission(req, res, "add"))) return;

  const { data, error } = await supabaseAdmin
    .from("product_category_attributes")
    .insert({
      category_id: categoryId,
      attribute_name: name,
      attribute_type: attributeType,
      status: "active",
    })
    .select("id, category_id, attribute_name, status, attribute_type")
    .single();
  if (error) return handleAttributeWriteError(res, error);

  res.json({
    ok: true,
    attribute: {
      id: data.id,
      category_id: data.category_id,
      attribute_name: data.attribute_name,
      status: data.status || "active",
      attribute_type: normalizeAttributeType(data.attribute_type) || "display",
    },
  });
});

export default router;
