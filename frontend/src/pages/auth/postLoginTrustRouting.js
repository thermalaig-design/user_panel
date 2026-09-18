import { fetchAppDownloadsSummary, fetchDashboard } from "../../services/dashboardService";
import { fetchModuleFlags } from "../../services/moduleFlagsService";
import { fetchMyPermissions } from "../../services/permissionsService";
import { fetchTrustPanelDetails, fetchTrusts } from "../../services/trustService";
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

export async function selectTrustAndNavigate({
  trust,
  navigate,
  fallbackUserId = "",
  loginIdentifier = ""
}) {
  const effectiveUserId = String(trust?.userId || "").trim() || fallbackUserId;

  console.info("[trust][select] selected", {
    trustId: trust?.id || null,
    trustName: trust?.name || null,
    userId: effectiveUserId,
    loginIdentifier
  });

  safeSetItem("selectedTrust", JSON.stringify(trust));
  safeSetItem("trustId", trust?.id || "");
  if (effectiveUserId) {
    safeSetItem("userId", effectiveUserId);
  }

  fetchTrustPanelDetails(trust.id).catch(() => {
    // Keep routing fast; Dashboard can still fetch trust panel details later.
  });

  if (await canLandOnProductList(trust.id)) {
    console.info("[trust][select] routing to product list", {
      trustId: trust?.id || null
    });
    navigate("/products/list", { state: { trust } });
    return;
  }

  try {
    const [dashboardPayload, appDownloadsPayload] = await Promise.all([
      fetchDashboard(trust.id, effectiveUserId),
      fetchAppDownloadsSummary(trust.id)
    ]);

    console.info("[trust][select] post-select fetch success", {
      trustId: trust?.id || null,
      dashboardLoaded: Boolean(dashboardPayload?.data),
      appDownloadsLoaded: Boolean(appDownloadsPayload?.data)
    });

    navigate("/dashboard", {
      state: {
        trust,
        dashboard: dashboardPayload?.data || null,
        appDownloads: appDownloadsPayload?.data || null
      }
    });
  } catch {
    console.warn("[trust][select] post-select fetch failed, navigating with trust only", {
      trustId: trust?.id || null
    });
    navigate("/dashboard", { state: { trust } });
  }
}

export async function routeAfterLoginTrust({ userId = "", identifier = "", navigate }) {
  try {
    const trusts = await fetchTrusts("", "", userId, identifier);
    if (!Array.isArray(trusts) || trusts.length !== 1 || !trusts[0]?.id) {
      return false;
    }

    await selectTrustAndNavigate({
      trust: trusts[0],
      navigate,
      fallbackUserId: userId,
      loginIdentifier: identifier
    });
    return true;
  } catch (err) {
    console.warn("[auth] trust auto-route failed, falling back to select trust", err);
    return false;
  }
}
