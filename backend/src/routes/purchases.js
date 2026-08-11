import { Router } from "express";
import { supabaseAdmin } from "../supabaseAdmin.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";

const router = Router();
router.use(requireAuth);

const PURCHASE_RPC = "manage_purchase_by_member";
const CATALOG_RPC = "get_products_by_trust_id";
const REG_MEMBERS_TABLE = process.env.REG_MEMBERS_TABLE || "reg_members";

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
          productCode: product.product_code ?? product.productCode ?? null,
          productType: product.product_type ?? product.productType ?? null,
          subscription: price.subscriptions?.[0] || null,
        });
      }
    }
  }
  return map;
}

// Member lookup for the Add Order modal: partial mobile-number search scoped to this
// trust via the search_reg_members_by_purchase_details RPC, which matches both "My"
// members (home trust) and "Others" (registered here but their Members.trust_id points
// elsewhere) in one call — replaces the old two-query (Members + reg_members) lookup.
router.get("/search", async (req, res) => {
  const { mobile, trustId } = req.query;
  if (!mobile || !trustId) {
    return res.status(400).json({ ok: false, message: "mobile and trustId are required." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  // const { data: member, error: memberError } = await supabaseAdmin
  //   .from("Members")
  //   .select("members_id, Name, Mobile, Email, trust_id")
  //   .eq("Mobile", mobile)
  //   .maybeSingle();
  // if (memberError) return res.status(500).json({ ok: false, message: memberError.message });
  // if (!member) return res.json({ ok: true, member: null });
  //
  // const { data: regMember, error: regError } = await supabaseAdmin
  //   .from(REG_MEMBERS_TABLE)
  //   .select("id")
  //   .eq("members_id", member.members_id)
  //   .eq("trust_id", trustId)
  //   .maybeSingle();
  // if (regError) return res.status(500).json({ ok: false, message: regError.message });
  // if (!regMember) return res.json({ ok: true, member: null });
  //
  // res.json({
  //   ok: true,
  //   member: {
  //     id: member.members_id,
  //     name: member.Name,
  //     mobile: member.Mobile,
  //     email: member.Email,
  //   },
  // });

  const { data: members, error: searchError } = await supabaseAdmin.rpc(
    "search_reg_members_by_purchase_details",
    { p_trust_id: trustId, p_search: mobile },
  );
  if (searchError) return res.status(500).json({ ok: false, message: searchError.message });

  res.json({
    ok: true,
    members: (members || []).map((m) => ({
      id: m.members_id,
      name: m.name,
      mobile: m.mobile,
      email: m.email,
      isHomeTrust: Boolean(m.is_home_trust),
    })),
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

// Default (pre-search) view on the Purchase Details page: every purchase recorded
// against this trust, for both "My" members (home trust matches) and "Others"
// (registered elsewhere but purchased here) — driven off product_purchases.trust_id
// via get_all_by_trust, not off Members.trust_id, which would miss "Others" entirely.
// manage_purchase_by_member only returns nested invoice/payment/renewal data one
// member at a time, so that detail is fanned out per member that actually has a
// purchase here (not every member in the trust, unlike the old approach).
router.get("/", async (req, res) => {
  const { trustId } = req.query;
  if (!trustId) return res.status(400).json({ ok: false, message: "trustId is required." });
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data: allPurchases, error: allPurchasesError } = await callPurchaseRpc(null, trustId, "get_all_by_trust");
  if (allPurchasesError) return res.status(500).json({ ok: false, message: allPurchasesError.message });

  const memberIds = [...new Set((allPurchases?.purchases || []).map((p) => p.member_id).filter(Boolean))];
  if (memberIds.length === 0) return res.json({ ok: true, purchases: [] });

  const { data: members, error: membersError } = await supabaseAdmin
    .from("Members")
    .select("members_id, Name, Mobile, Email")
    .in("members_id", memberIds);
  if (membersError) return res.status(500).json({ ok: false, message: membersError.message });
  const memberById = new Map((members || []).map((member) => [member.members_id, member]));

  const { data: catalogData, error: catalogError } = await callCatalogRpc(trustId, "get");
  if (catalogError) return res.status(500).json({ ok: false, message: catalogError.message });
  const priceLookup = buildPriceLookup(catalogData);

  const perMember = await Promise.all(
    memberIds.map(async (memberId) => {
      const member = memberById.get(memberId);
      const { data: purchaseData, error: purchaseError } = await callPurchaseRpc(memberId, trustId, "get");
      if (purchaseError) return [];
      return (purchaseData?.purchases || []).map((purchase) => {
        const extra = priceLookup.get(purchase.product_price_id) || null;
        return {
          ...purchase,
          product_id: extra?.productId ?? null,
          product_name: extra?.productName ?? null,
          product_code: extra?.productCode ?? null,
          product_type: extra?.productType ?? null,
          subscription_plan: extra?.subscription ?? null,
          member_id: memberId,
          member_name: member?.Name ?? null,
          member_mobile: member?.Mobile ?? null,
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
      product_code: extra?.productCode ?? null,
      product_type: extra?.productType ?? null,
      subscription_plan: extra?.subscription ?? null,
    };
  });

  res.json({ ok: true, purchases });
});

export default router;
