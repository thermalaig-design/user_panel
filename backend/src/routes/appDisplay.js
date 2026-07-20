import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";

const router = Router();
const DISPLAY_TYPES = ["slider", "cards"];

function normalizeDisplayType(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeOrder(value) {
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json([]);

  const { data: categoryRows, error: categoryError } = await supabaseAdmin
    .from("product_categories")
    .select("id")
    .eq("trust_id", trustId);
  if (categoryError) return res.status(500).json({ message: categoryError.message });

  const categoryIds = (categoryRows || []).map((row) => row.id);
  if (categoryIds.length === 0) return res.json([]);

  const { data, error } = await supabaseAdmin
    .from("product_category_display_order")
    .select("id, category_id, display_type, order")
    .in("category_id", categoryIds);
  if (error) return res.status(500).json({ message: error.message });

  res.json(data || []);
});

router.post("/", async (req, res) => {
  const categoryId = Number(req.body?.category_id);
  const displayType = normalizeDisplayType(req.body?.display_type);
  const displayName = String(req.body?.display_name || "").trim() || null;
  const order = normalizeOrder(req.body?.order);

  if (!Number.isFinite(categoryId)) {
    return res.status(400).json({ ok: false, message: "Category is required." });
  }
  if (!DISPLAY_TYPES.includes(displayType)) {
    return res.status(400).json({ ok: false, message: "Invalid display type." });
  }
  if (order == null || order < 0) {
    return res.status(400).json({ ok: false, message: "Order is required." });
  }

  const { data, error } = await supabaseAdmin
    .from("product_category_display_order")
    .insert({
      category_id: categoryId,
      display_type: displayType,
      order,
      display_name: displayName,
    })
    .select("id, category_id, display_type, order, display_name")
    .single();

  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, item: data });
});

router.patch("/:id", async (req, res) => {
  const updates = {};

  if (req.body?.category_id != null && req.body?.category_id !== "") {
    const categoryId = Number(req.body.category_id);
    if (!Number.isFinite(categoryId)) {
      return res.status(400).json({ ok: false, message: "Invalid category." });
    }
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

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ ok: false, message: "No updates provided." });
  }

  const { data, error } = await supabaseAdmin
    .from("product_category_display_order")
    .update(updates)
    .eq("id", req.params.id)
    .select("id, category_id, display_type, order, display_name")
    .single();

  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, item: data });
});

router.delete("/:id", async (req, res) => {
  const { error } = await supabaseAdmin.from("product_category_display_order").delete().eq("id", req.params.id);
  if (error) return res.status(500).json({ ok: false, message: error.message });
  res.json({ ok: true });
});

router.patch("/", async (req, res) => {
  const { updates } = req.body;
  if (!Array.isArray(updates) || updates.length === 0) {
    return res.status(400).json({ ok: false, message: "No updates provided." });
  }

  for (const update of updates) {
    const categoryId = Number(update.category_id);
    const displayType = update.display_type;
    if (!Number.isFinite(categoryId) || !DISPLAY_TYPES.includes(displayType)) continue;

    const { error: deleteError } = await supabaseAdmin
      .from("product_category_display_order")
      .delete()
      .eq("category_id", categoryId)
      .eq("display_type", displayType);
    if (deleteError) return res.status(500).json({ ok: false, message: deleteError.message });

    if (update.order != null && update.order !== "") {
      const { error: insertError } = await supabaseAdmin
        .from("product_category_display_order")
        .insert({ category_id: categoryId, display_type: displayType, order: Number(update.order) });
      if (insertError) return res.status(500).json({ ok: false, message: insertError.message });
    }
  }

  res.json({ ok: true });
});

export default router;
