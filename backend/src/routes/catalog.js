import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";

const router = Router();

function flattenCatalogSnapshot(snapshot) {
  const categoriesList = snapshot?.categories || [];

  const categories = categoriesList.map((cat) => ({
    id: cat.id,
    name: cat.name,
    parent_id: cat.parent_id,
    image_url: cat.image_url ?? null,
    status: cat.status ?? null,
  }));

  const attributes = categoriesList.flatMap((cat) =>
    (cat.attributes_schema || []).map((attr) => ({
      id: attr.id,
      category_id: cat.id,
      attribute_name: attr.attribute_name,
    })),
  );

  const products = categoriesList.flatMap((cat) =>
    (cat.products || []).map((product) => ({
      id: product.id,
      name: product.product_name,
      categoryId: cat.id,
      aliasName: product.alias_name ?? null,
      productCode: product.product_code ?? null,
      productType: product.product_type ?? null,
      attributes: product.attributes ?? {},
      status: product.status ?? null,
      sortOrder: product.sort_order ?? 0,
      imageUrl: product.images?.[0]?.image_url ?? null,
    })),
  );

  return { categories, attributes, products };
}

router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json({ categories: [], attributes: [], products: [] });

  const { data, error } = await supabaseAdmin.rpc("get_products_by_trust_id", { p_trust_id: trustId });
  if (error) {
    return res.status(500).json({ message: error.message });
  }

  res.json(flattenCatalogSnapshot(data));
});

export default router;
