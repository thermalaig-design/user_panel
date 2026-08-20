import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureFeatureAccess, ensureModuleEnabledForTrust } from "../services/permissionService.js";

const router = Router();
router.use(requireAuth);
const PRODUCT_FEATURE_KEY = "Product";

function flattenCatalogSnapshot(snapshot, { categorySizeById, productSizeById }) {
  const categoriesList = snapshot?.categories || [];

  const categories = categoriesList.map((cat) => ({
    id: cat.id,
    name: cat.name,
    parent_id: cat.parent_id,
    image_url: cat.image_url ?? null,
    status: cat.status ?? null,
    imageSizeKb: categorySizeById.has(cat.id) ? categorySizeById.get(cat.id) : null,
  }));

  const attributes = categoriesList.flatMap((cat) =>
    (cat.attributes_schema || []).map((attr) => ({
      id: attr.id,
      category_id: cat.id,
      attribute_name: attr.attribute_name,
      status: attr.status ?? "active",
      attribute_type: attr.attribute_type ?? "display",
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
      imageSizeKb: productSizeById.has(product.id) ? productSizeById.get(product.id) : null,
    })),
  );

  return { categories, attributes, products };
}

router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.json({ categories: [], attributes: [], products: [] });
  if (!(await ensureModuleEnabledForTrust(req, res, trustId, "products", "Products"))) return;
  if (!(await ensureFeatureAccess(req, res, PRODUCT_FEATURE_KEY, "view", "products"))) return;

  const { data, error } = await supabaseAdmin.rpc("get_products_by_trust_id", { p_trust_id: trustId });
  if (error) {
    return res.status(500).json({ message: error.message });
  }

  const categoriesList = data?.categories || [];
  const categoryIds = categoriesList.map((cat) => cat.id);
  const productIds = categoriesList.flatMap((cat) => (cat.products || []).map((product) => product.id));

  const { data: sizeRows, error: sizeError } = await supabaseAdmin
    .from("product_categories")
    .select("id, img_size")
    .in("id", categoryIds.length ? categoryIds : [0]);
  if (sizeError) {
    return res.status(500).json({ message: sizeError.message });
  }

  const { data: imageSizeRows, error: imageSizeError } = await supabaseAdmin
    .from("product_images")
    .select("product_id, size, sort_order")
    .in("product_id", productIds.length ? productIds : [0])
    .order("sort_order", { ascending: true });
  if (imageSizeError) {
    return res.status(500).json({ message: imageSizeError.message });
  }

  const categorySizeById = new Map((sizeRows || []).map((row) => [row.id, row.img_size]));
  const productSizeById = new Map();
  for (const row of imageSizeRows || []) {
    if (!productSizeById.has(row.product_id)) {
      productSizeById.set(row.product_id, row.size);
    }
  }

  res.json(flattenCatalogSnapshot(data, { categorySizeById, productSizeById }));
});

export default router;
