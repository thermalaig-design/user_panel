import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";

const router = Router();

router.get("/", async (req, res) => {
  let result = await supabaseAdmin
    .from("product_attributes")
    .select("id, category_id, attribute_name")
    .order("id", { ascending: true });

  if (result.error) {
    result = await supabaseAdmin
      .from("product_attributes")
      .select("id, category_id, name")
      .order("id", { ascending: true });
  }

  if (result.error) {
    return res.status(500).json({ message: result.error.message });
  }

  const rows = (result.data || []).map((row) => ({
    id: row.id,
    category_id: row.category_id,
    attribute_name: row.attribute_name ?? row.name ?? `Attribute ${row.id}`,
  }));

  res.json(rows);
});

router.get("/values", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json([]);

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
  const name = String(req.body.attribute_name || "").trim();
  if (!name) {
    return res.status(400).json({ ok: false, message: "Attribute name is required." });
  }

  const { data, error } = await supabaseAdmin
    .from("product_attributes")
    .update({ attribute_name: name })
    .eq("id", req.params.id)
    .select("id, category_id, attribute_name")
    .single();

  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, attribute: data });
});

router.delete("/:id", async (req, res) => {
  const attributeId = req.params.id;

  const { count, error: countError } = await supabaseAdmin
    .from("product_attribute_values")
    .select("id", { count: "exact", head: true })
    .eq("attribute_id", attributeId);
  if (countError) return res.status(500).json({ ok: false, message: countError.message });

  if ((count || 0) > 0) {
    return res.status(409).json({
      ok: false,
      message: `This attribute is used by ${count} product${count === 1 ? "" : "s"} and can't be deleted. Remove those values first.`,
    });
  }

  const { error } = await supabaseAdmin.from("product_attributes").delete().eq("id", attributeId);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true });
});

router.post("/", async (req, res) => {
  const { category_id, attribute_name } = req.body;
  const name = String(attribute_name || "").trim();
  const categoryId = category_id != null ? Number(category_id) : null;

  if (!name || !Number.isFinite(categoryId)) {
    return res.status(400).json({ ok: false, message: "Category and attribute name are required." });
  }

  const { data, error } = await supabaseAdmin
    .from("product_attributes")
    .insert({ category_id: categoryId, attribute_name: name })
    .select("id, category_id, attribute_name")
    .single();

  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, attribute: data });
});

export default router;
