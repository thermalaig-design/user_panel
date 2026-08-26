import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureFeatureAccess, ensureModuleEnabledForTrust } from "../services/permissionService.js";

const router = Router();
router.use(requireAuth);
const PRODUCT_FEATURE_KEY = "Product";

function getActiveImages(product = {}) {
  return (product.images || [])
    .filter((image) => image?.status !== "inactive")
    .sort(
      (left, right) =>
        Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0) ||
        Number(left.id ?? 0) - Number(right.id ?? 0),
    );
}

function flattenCatalogSnapshot(snapshot) {
  const categoriesList = snapshot?.categories || [];

  const categories = categoriesList.map((cat) => ({
    id: cat.id,
    name: cat.name,
    parent_id: cat.parent_id,
    image_url: cat.image_url ?? null,
    status: cat.status ?? null,
    imageSizeKb: cat.size ?? cat.img_size ?? null,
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
    (cat.products || []).map((product) => {
      const activeImages = getActiveImages(product);

      return {
        id: product.id,
        name: product.product_name,
        categoryId: cat.id,
        aliasName: product.alias_name ?? null,
        productCode: product.product_code ?? null,
        productType: product.product_type ?? null,
        attributes: product.attributes ?? {},
        status: product.status ?? null,
        sortOrder: product.sort_order ?? 0,
        imageUrl: activeImages[0]?.image_url ?? null,
        imageSizeKb: activeImages[0]?.size ?? null,
      };
    }),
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

  res.json(flattenCatalogSnapshot(data));
});

export default router;
