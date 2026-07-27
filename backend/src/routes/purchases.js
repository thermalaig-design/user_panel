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

// Catalog list for the Add/Edit Purchase product picker — same RPC buildPriceLookup
// already consumes, exposed raw here so the frontend can read product/price/subscription
// options directly.
router.get("/catalog/list", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.status(400).json({ ok: false, message: "trustId is required." });
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data: catalogData, error: catalogError } = await callCatalogRpc(trustId, "get");
  if (catalogError) return res.status(500).json({ ok: false, message: catalogError.message });

  res.json({ ok: true, categories: catalogData?.categories || [] });
});

// Default (pre-search) view on the Purchase Details page: every purchase for every
// member in the trust, so the page has something to show before a phone search narrows
// it down. manage_purchase_by_member only takes one member at a time, so this fetches
// the trust's member list directly and fans out an RPC call per member.
router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.status(400).json({ ok: false, message: "trustId is required." });
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data: members, error: membersError } = await supabaseAdmin
    .from("Members")
    .select("members_id, Name, Mobile, Email")
    .eq("trust_id", trustId);
  if (membersError) return res.status(500).json({ ok: false, message: membersError.message });

  const { data: catalogData, error: catalogError } = await callCatalogRpc(trustId, "get");
  if (catalogError) return res.status(500).json({ ok: false, message: catalogError.message });
  const priceLookup = buildPriceLookup(catalogData);

  const perMember = await Promise.all(
    (members || []).map(async (member) => {
      const { data: purchaseData, error: purchaseError } = await callPurchaseRpc(member.members_id, trustId, "get");
      if (purchaseError) return [];
      return (purchaseData?.purchases || []).map((purchase) => {
        const extra = priceLookup.get(purchase.product_price_id) || null;
        return {
          ...purchase,
          product_id: extra?.productId ?? null,
          product_name: extra?.productName ?? null,
          subscription_plan: extra?.subscription ?? null,
          member_id: member.members_id,
          member_name: member.Name,
          member_mobile: member.Mobile,
        };
      });
    }),
  );

  res.json({ ok: true, purchases: perMember.flat() });
});

router.post("/", async (req, res) => {
  const { memberId, trustId, purchase } = req.body || {};
  if (!memberId || !trustId || !purchase) {
    return res.status(400).json({ ok: false, message: "memberId, trustId and purchase are required." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data, error } = await callPurchaseRpc(memberId, trustId, "upsert_purchase", purchase);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, id: data.id });
});

router.post("/invoice", async (req, res) => {
  const { memberId, trustId, invoice } = req.body || {};
  if (!memberId || !trustId || !invoice) {
    return res.status(400).json({ ok: false, message: "memberId, trustId and invoice are required." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data, error } = await callPurchaseRpc(memberId, trustId, "upsert_invoice", invoice);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, id: data.id });
});

router.post("/payment", async (req, res) => {
  const { memberId, trustId, payment } = req.body || {};
  if (!memberId || !trustId || !payment) {
    return res.status(400).json({ ok: false, message: "memberId, trustId and payment are required." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data, error } = await callPurchaseRpc(memberId, trustId, "upsert_payment", payment);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, id: data.id });
});

router.post("/renewal", async (req, res) => {
  const { memberId, trustId, renewal } = req.body || {};
  if (!memberId || !trustId || !renewal) {
    return res.status(400).json({ ok: false, message: "memberId, trustId and renewal are required." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data, error } = await callPurchaseRpc(memberId, trustId, "upsert_renewal", renewal);
  if (error) return res.status(500).json({ ok: false, message: error.message });

  res.json({ ok: true, id: data.id });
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
