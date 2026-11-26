import { supabaseAdmin } from "../supabaseAdmin.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";

// Thin pass-through to manage_user_panel_by_trust_details (Vault needs the service key,
// so this only ever runs here, never in the browser).
const RPC = "manage_user_panel_by_trust_details";

// action -> payload keys that may be forwarded. Anything else (e.g. a client-sent
// trust_id) is dropped; p_trust_id is always the access-checked trust.
const ACTIONS = {
  marketing_view: [],
  marketing_create: ["platform", "page_id", "ad_account_id", "page_access_token", "ads_access_token", "is_active"],
  marketing_update: ["id", "page_id", "ad_account_id", "page_access_token", "ads_access_token", "is_active"],
  marketing_delete: ["id"]
};

// The only fields ever returned to the browser - tokens can never leak through here.
const ACCOUNT_FIELDS = [
  "id", "platform", "page_id", "ad_account_id", "status", "is_active",
  "has_page_token", "has_ads_token", "created_at", "updated_at"
];

function pickPayload(action, body) {
  const out = {};
  for (const key of ACTIONS[action]) {
    if (body && body[key] !== undefined) out[key] = body[key];
  }
  return out;
}

function toAccounts(data) {
  const row = Array.isArray(data) ? data[0] : data;
  const roles = Array.isArray(row?.roles) ? row.roles : [];
  return roles.map((item) => Object.fromEntries(ACCOUNT_FIELDS.map((f) => [f, item?.[f] ?? null])));
}

export async function manageMarketing(req, res) {
  const action = String(req.body?.action || "").trim();
  const trustId = String(req.body?.trustId || "").trim();
  if (!Object.hasOwn(ACTIONS, action)) {
    return res.status(400).json({ success: false, message: "Unsupported action." });
  }
  if (!(await ensureTrustAccess(req, res, trustId))) return;

  const { data, error } = await supabaseAdmin.rpc(RPC, {
    p_action: action,
    p_trust_id: trustId,
    p_roles: pickPayload(action, req.body?.payload)
  });

  if (error) {
    // Never log the request body (it may hold tokens) - code and message only.
    console.error("[marketing]", action, error.code || "", error.message || "");
    // RAISE EXCEPTION messages from the RPC (P0001) are meant for the user; anything else is generic.
    const message = error.code === "P0001" && error.message
      ? error.message
      : "Something went wrong. Please try again.";
    const status = error.code === "P0001" ? 400 : 500;
    return res.status(status).json({ success: false, message });
  }
  return res.json({ success: true, data: toAccounts(data) });
}
