import { fetchAppDownloadsSummary, fetchDashboard } from "../../services/dashboardService";
import { fetchModuleFlags } from "../../services/moduleFlagsService";
import { fetchMyPermissions } from "../../services/permissionsService";
import { fetchTrustPanelDetails } from "../../services/trustService";
import { safeSetItem } from "../../utils/safeStorage";

async function canLandOnProductList(trustId) {
  try {
    const [flags, permissions] = await Promise.all([
      fetchModuleFlags(trustId),
      fetchMyPermissions()
    ]);

    return flags?.products === true && permissions?.products?.can_view === true;
  } catch (error) {
    console.warn("[trust][select] product landing check failed", {
      trustId,
      message: error?.message || error
    });
    return false;
  }
}

// Persists the final, RPC-authenticated session (single-Trust login, or the
// response from /select-trust) into the storage keys the rest of the app
// reads from. Only ever called once login_to_userpanel has actually created
// the user_session row and the backend has signed the final 7-day JWT.
function persistAuthenticatedSession(data) {
  safeSetItem("sessionToken", data.sessionToken || "");
  safeSetItem("loginIdentifier", data.identifier || "");
  safeSetItem("userId", data.userId || "");
  safeSetItem("userRegId", data.userRegId || "");
  safeSetItem("trustId", data.trustId || "");
  safeSetItem("sessionId", data.sessionId || "");
  if (data.sessionExpiresAt) safeSetItem("sessionExpiresAt", data.sessionExpiresAt);
  if (data.email) safeSetItem("userEmail", data.email);
  safeSetItem("selectedTrust", JSON.stringify({ id: data.trustId || "", name: data.trustName || "" }));
}

// Routes to the right landing page once a Trust is finally authenticated
// (single-Trust auto-selection at login, or after /select-trust). Does not
// re-fetch the Trust list — login_to_userpanel has already resolved it.
export async function completeLoginAndNavigate({ data, navigate }) {
  persistAuthenticatedSession(data);

  const trust = { id: data.trustId || "", name: data.trustName || "" };

  fetchTrustPanelDetails(trust.id).catch(() => {
    // Keep routing fast; Dashboard can still fetch trust panel details later.
  });

  if (await canLandOnProductList(trust.id)) {
    navigate("/products/list", { state: { trust } });
    return;
  }

  try {
    const [dashboardPayload, appDownloadsPayload] = await Promise.all([
      fetchDashboard(trust.id, data.userId || ""),
      fetchAppDownloadsSummary(trust.id)
    ]);

    navigate("/dashboard", {
      state: {
        trust,
        dashboard: dashboardPayload?.data || null,
        appDownloads: appDownloadsPayload?.data || null
      }
    });
  } catch {
    navigate("/dashboard", { state: { trust } });
  }
}
