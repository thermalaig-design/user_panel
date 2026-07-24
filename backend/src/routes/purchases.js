import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";

const router = Router();
router.use(requireAuth);

const PURCHASE_RPC = "manage_purchase_by_member";
const CATALOG_RPC = "get_products_by_trust_id";

async function callPurchaseRpc(memberId, trustId, action, payload) {
  const { data, error } = await supabaseAdmin.rpc(PURCHASE_RPC, {
    p_member_id: memberId,
    p_trust_id: trustId,
    p_action: action,
    p_payload: payload ?? null,
  });
  if (error) return { data: null, error };
  if (data?.success === false) return { data: null, error: new Error(data.error || `Failed action: ${action}`) };
  return { data, error: null };
}

async function callCatalogRpc(trustId, action, payload) {
  const { data, error } = await supabaseAdmin.rpc(CATALOG_RPC, {
    p_trust_id: trustId,
    p_action: action,
    p_payload: payload ?? null,
  });
  if (error) return { data: null, error };
  if (data?.success === false) return { data: null, error: new Error(data.error || `Failed action: ${action}`) };
  return { data, error: null };
}

// manage_purchase_by_member only returns product_price_id on each purchase, not the
// product's name or its subscription plan — both live in get_products_by_trust_id's
// response, so the two RPCs are cross-referenced here by price id.
function buildPriceLookup(catalogData) {
  const map = new Map();
  for (const category of catalogData?.categories || []) {
    for (const product of category.products || []) {
      for (const price of product.prices || []) {
        map.set(price.id, {
          productId: product.id,
          productName: product.product_name,
          subscription: price.subscriptions?.[0] || null,
        });
      }
    }
  }
  return map;
}

// Member lookup is done as a direct, trust-filtered table query rather than the
// member_details RPC — that RPC takes no trust_id at all and would return the
// first match for a mobile number across every trust in the database.
router.get("/search", async (req, res) => {
  const { mobile, trustId } = req.query;
  if (!mobile || !trustId) {
    return res.status(400).json({ ok: false, message: "mobile and trustId are required." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data, error } = await supabaseAdmin
    .from("Members")
    .select("members_id, Name, Mobile, Email, trust_id")
    .eq("Mobile", mobile)
    .eq("trust_id", trustId)
    .maybeSingle();
  if (error) return res.status(500).json({ ok: false, message: error.message });
  if (!data) return res.json({ ok: true, member: null });

  res.json({
    ok: true,
    member: {
      id: data.members_id,
      name: data.Name,
      mobile: data.Mobile,
      email: data.Email,
    },
  });
});

router.get("/:memberId", async (req, res) => {
  const { memberId } = req.params;
  const { trustId } = req.query;
  if (!trustId) return res.status(400).json({ ok: false, message: "trustId is required." });
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data: purchaseData, error: purchaseError } = await callPurchaseRpc(memberId, trustId, "get");
  if (purchaseError) return res.status(500).json({ ok: false, message: purchaseError.message });

  const { data: catalogData, error: catalogError } = await callCatalogRpc(trustId, "get");
  if (catalogError) return res.status(500).json({ ok: false, message: catalogError.message });

  const priceLookup = buildPriceLookup(catalogData);

  const purchases = (purchaseData.purchases || []).map((purchase) => {
    const extra = priceLookup.get(purchase.product_price_id) || null;
    return {
      ...purchase,
      product_id: extra?.productId ?? null,
      product_name: extra?.productName ?? null,
      subscription_plan: extra?.subscription ?? null,
    };
  });

  res.json({ ok: true, purchases });
});

export default router;
