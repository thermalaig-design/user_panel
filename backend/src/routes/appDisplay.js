import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess, getCategoryTrustId } from "../middleware/trustAccess.js";
import { ensureFeatureAccess, ensureModuleEnabledForTrust } from "../services/permissionService.js";

const router = Router();
router.use(requireAuth);
const DISPLAY_TYPES = ["slider", "cards"];
const CATALOG_RPC = "get_products_by_trust_id";
const PRODUCT_FEATURE_KEY = "Products";

// App Display is gated under the same "products" moduleId/feature as
// categories, attributes, and the catalog snapshot.
async function ensureAppDisplayPermission(req, res, action = "view") {
  return Boolean(await ensureFeatureAccess(req, res, PRODUCT_FEATURE_KEY, action, "products"));
}

// p_trust_id isn't enforced by the RPC for display-order actions, so null is safe here.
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

function normalizeDisplayType(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function normalizeOrder(value) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

async function fetchDisplayOrderRow(id) {
  return supabaseAdmin
    .from("product_category_display_order")
    .select("id, category_id, display_type, order, display_name")
    .eq("id", id)
    .single();
}

async function ensureCategoryIsActive(req, res, categoryId) {
  const { data, error } = await supabaseAdmin
    .from("product_categories")
    .select("id, status")
    .eq("id", categoryId)
    .maybeSingle();

  if (error) {
    res.status(500).json({ ok: false, message: error.message });
    return false;
  }
  if (!data) {
    res.status(404).json({ ok: false, message: "Category not found." });
    return false;
  }
  if (String(data.status || "active").toLowerCase() !== "active") {
    res.status(400).json({
      ok: false,
      code: "CATEGORY_INACTIVE",
      message: "Activate the category first before assigning display settings.",
    });
    return false;
  }

  return true;
}

async function getDisplayOrderCategoryId(id) {
  const { data, error } = await supabaseAdmin
    .from("product_category_display_order")
    .select("category_id")
    .eq("id", id)
    .maybeSingle();
  if (error) return { categoryId: null, error };
  return { categoryId: data?.category_id ?? null, error: null };
}

// Looks up the trust that owns an existing display-order row (via its
// category) and verifies the logged-in user is allowed to touch that trust.
async function ensureDisplayOrderAccess(req, res, id) {
  const { categoryId, error: lookupError } = await getDisplayOrderCategoryId(id);
  if (lookupError) {
    res.status(500).json({ ok: false, message: lookupError.message });
    return false;
  }
  if (!categoryId) {
    res.status(404).json({ ok: false, message: "Display order row not found." });
    return false;
  }
  const { trustId, error: trustError } = await getCategoryTrustId(categoryId);
  if (trustError) {
    res.status(500).json({ ok: false, message: trustError.message });
    return false;
  }
  return ensureTrustAccess(req, res, trustId);
}

router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json([]);
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureModuleEnabledForTrust(req, res, trustId, "products", "Products"))) return;
  if (!(await ensureAppDisplayPermission(req, res, "view"))) return;

  const { data, error } = await supabaseAdmin.rpc(CATALOG_RPC, { p_trust_id: trustId, p_action: "get" });
  if (error) return res.status(500).json({ message: error.message });
  if (!data?.success) return res.status(500).json({ message: data?.error || "Failed to load app display order." });

  const rows = [];
  for (const category of data.categories || []) {
    for (const entry of category.display_orders || []) {
      if (entry.status === "inactive") continue;
      rows.push({
        id: entry.id,
        category_id: category.id,
        display_type: entry.display_type,
        order: entry.order,
        display_name: entry.display_name ?? null,
      });
    }
  }

  res.json(rows);
});

router.post("/", async (req, res) => {
  const categoryId = normalizeId(req.body?.category_id);
  const displayType = normalizeDisplayType(req.body?.display_type);
  const displayName = String(req.body?.display_name || "").trim() || null;
  const order = normalizeOrder(req.body?.order);

  if (!categoryId) {
    return res.status(400).json({ ok: false, message: "Category is required." });
  }
  if (!DISPLAY_TYPES.includes(displayType)) {
    return res.status(400).json({ ok: false, message: "Invalid display type." });
  }
  if (order == null || order < 0) {
    return res.status(400).json({ ok: false, message: "Order is required." });
  }

  const { trustId, error: trustLookupError } = await getCategoryTrustId(categoryId);
  if (trustLookupError) return res.status(500).json({ ok: false, message: trustLookupError.message });
  if (!(await ensureTrustAccess(req, res, trustId))) return;
  if (!(await ensureAppDisplayPermission(req, res, "add"))) return;
  if (!(await ensureCategoryIsActive(req, res, categoryId))) return;

  const { data: rpcData, error } = await callCatalogRpc("upsert_display_order", {
    category_id: categoryId,
    display_type: displayType,
    order,
    display_name: displayName,
  });
  if (error) return res.status(500).json({ ok: false, message: error.message });

  const { data, error: fetchError } = await fetchDisplayOrderRow(rpcData.id);
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  res.json({ ok: true, item: data });
});

router.patch("/:id", async (req, res) => {
  const displayOrderId = normalizeId(req.params.id);
  if (!(await ensureDisplayOrderAccess(req, res, displayOrderId))) return;
  if (!(await ensureAppDisplayPermission(req, res, "edit"))) return;

  const updates = { id: displayOrderId };

  if (req.body?.category_id != null && req.body?.category_id !== "") {
    const categoryId = normalizeId(req.body.category_id);
    if (!categoryId) {
      return res.status(400).json({ ok: false, message: "Invalid category." });
    }
    const { trustId, error: trustLookupError } = await getCategoryTrustId(categoryId);
    if (trustLookupError) return res.status(500).json({ ok: false, message: trustLookupError.message });
    if (!(await ensureTrustAccess(req, res, trustId))) return;
    updates.category_id = categoryId;
  }

  if (req.body?.display_type != null) {
    const displayType = normalizeDisplayType(req.body.display_type);
    if (!DISPLAY_TYPES.includes(displayType)) {
      return res.status(400).json({ ok: false, message: "Invalid display type." });
    }
    updates.display_type = displayType;
  }

  if (req.body?.order != null && req.body?.order !== "") {
    const order = normalizeOrder(req.body.order);
    if (order == null || order < 0) {
      return res.status(400).json({ ok: false, message: "Invalid order." });
    }
    updates.order = order;
  }

  if (req.body?.display_name != null) {
    updates.display_name = String(req.body.display_name).trim() || null;
  }
  const hasDisplayNameUpdate = Object.prototype.hasOwnProperty.call(updates, "display_name");

  if (Object.keys(updates).length === 1) {
    return res.status(400).json({ ok: false, message: "No updates provided." });
  }

  let displayCategoryId = updates.category_id;
  if (displayCategoryId == null) {
    const { categoryId, error: categoryLookupError } = await getDisplayOrderCategoryId(updates.id);
    if (categoryLookupError) return res.status(500).json({ ok: false, message: categoryLookupError.message });
    displayCategoryId = categoryId;
  }
  if (!(await ensureCategoryIsActive(req, res, displayCategoryId))) return;

  const { error } = await callCatalogRpc("upsert_display_order", updates);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  if (hasDisplayNameUpdate) {
    const { error: displayNameError } = await supabaseAdmin
      .from("product_category_display_order")
      .update({ display_name: updates.display_name })
      .eq("id", updates.id);
    if (displayNameError) return res.status(500).json({ ok: false, message: displayNameError.message });
  }

  const { data, error: fetchError } = await fetchDisplayOrderRow(updates.id);
  if (fetchError) return res.status(500).json({ ok: false, message: fetchError.message });

  res.json({ ok: true, item: data });
});

router.delete("/:id", async (req, res) => {
  const displayOrderId = normalizeId(req.params.id);
  if (!(await ensureDisplayOrderAccess(req, res, displayOrderId))) return;
  if (!(await ensureAppDisplayPermission(req, res, "delete"))) return;

  const { error } = await callCatalogRpc("upsert_display_order", {
    id: displayOrderId,
    status: "inactive",
  });
  if (error) return res.status(500).json({ ok: false, message: error.message });
  res.json({ ok: true });
});

router.patch("/", async (req, res) => {
  const { updates } = req.body;
  if (!Array.isArray(updates) || updates.length === 0) {
    return res.status(400).json({ ok: false, message: "No updates provided." });
  }
  if (!(await ensureAppDisplayPermission(req, res, "edit"))) return;

  for (const update of updates) {
    const categoryId = normalizeId(update.category_id);
    const displayType = update.display_type;
    if (!categoryId || !DISPLAY_TYPES.includes(displayType)) continue;

    const { trustId, error: trustLookupError } = await getCategoryTrustId(categoryId);
    if (trustLookupError) return res.status(500).json({ ok: false, message: trustLookupError.message });
    if (!(await ensureTrustAccess(req, res, trustId))) return;
    if (!(await ensureCategoryIsActive(req, res, categoryId))) return;

    const { data: existingRows, error: existingError } = await supabaseAdmin
      .from("product_category_display_order")
      .select("id")
      .eq("category_id", categoryId)
      .eq("display_type", displayType);
    if (existingError) return res.status(500).json({ ok: false, message: existingError.message });

    for (const row of existingRows || []) {
      const { error: deleteError } = await callCatalogRpc("delete_display_order", { id: row.id });
      if (deleteError) return res.status(500).json({ ok: false, message: deleteError.message });
    }

    if (update.order != null && update.order !== "") {
      const { error: insertError } = await callCatalogRpc("upsert_display_order", {
        category_id: categoryId,
        display_type: displayType,
        order: Number(update.order),
      });
      if (insertError) return res.status(500).json({ ok: false, message: insertError.message });
    }
  }

  res.json({ ok: true });
});

export default router;
