import { supabaseAdmin } from "../supabaseAdmin.js";
import { getUserTrustIds } from "../services/trustService.js";

// Verifies the authenticated user (req.auth) is actually allowed to touch the
// given trustId — checked against every trust they're associated with (not just
// the single trustId baked into their JWT at login), so switching trusts via
// SelectTrustPage keeps working. Sends the 400/403 response itself when it
// returns false, so callers can just `if (!(await ensureTrustAccess(...))) return;`
export async function ensureTrustAccess(req, res, trustId) {
  const cleanTrustId = String(trustId || "").trim();
  if (!cleanTrustId) {
    res.status(400).json({ ok: false, message: "trustId is required." });
    return false;
  }

  const allowed = await getUserTrustIds(req.auth?.userId, req.auth?.trustId, req.auth?.identifier);
  if (!allowed.includes(cleanTrustId)) {
    res.status(403).json({ ok: false, message: "You do not have access to this trust." });
    return false;
  }

  return true;
}

export async function getCategoryTrustId(categoryId) {
  const { data, error } = await supabaseAdmin
    .from("product_categories")
    .select("trust_id")
    .eq("id", categoryId)
    .maybeSingle();
  if (error) return { trustId: null, error };
  return { trustId: data?.trust_id ?? null, error: null };
}

export async function getProductTrustId(productId) {
  const { data: product, error: productError } = await supabaseAdmin
    .from("product_catalog")
    .select("category_id")
    .eq("id", productId)
    .maybeSingle();

  if (productError) return { trustId: null, error: productError };
  if (!product?.category_id) return { trustId: null, error: null };

  const { data: category, error: categoryError } = await supabaseAdmin
    .from("product_categories")
    .select("trust_id")
    .eq("id", product.category_id)
    .maybeSingle();

  if (categoryError) return { trustId: null, error: categoryError };
  return { trustId: category?.trust_id ?? null, error: null };
}
