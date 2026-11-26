// Marketing Accounts service. The RPC (manage_user_panel_by_trust_details) runs in the
// backend /api/marketing-accounts endpoint; the UI never talks to Supabase directly.
// Every call returns the full, updated array of accounts (tokens are never included).
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function callPanelRpc(trustId, action, payload = {}) {
  const res = await fetch(`${API_BASE_URL}/marketing-accounts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ trustId, action, payload })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) {
    throw new Error(body.message || "Something went wrong. Please try again.");
  }
  return Array.isArray(body.data) ? body.data : [];
}

export const listMarketingAccounts = (trustId) => callPanelRpc(trustId, "marketing_view");

/** payload: { platform, page_id?, ad_account_id, page_access_token?, ads_access_token, is_active } */
export const createMarketingAccount = (trustId, payload) => callPanelRpc(trustId, "marketing_create", payload);

/** payload: { id, ad_account_id?, page_id?, page_access_token?, ads_access_token?, is_active? } */
export const updateMarketingAccount = (trustId, payload) => callPanelRpc(trustId, "marketing_update", payload);

export const deleteMarketingAccount = (trustId, id) => callPanelRpc(trustId, "marketing_delete", { id });
