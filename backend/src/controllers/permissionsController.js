import { getAllUserFeaturePermissions } from "../services/permissionService.js";

export async function fetchMyPermissions(req, res) {
  try {
    // The JWT carries the userId captured at login, but user_roles rows are
    // keyed to the trust-specific id SelectTrustPage stores after a trust is
    // picked (see SelectTrustPage.jsx handleTrustSelect) — so prefer whatever
    // current id the frontend sends, matching every other feature endpoint.
    const userId = req.query?.userId || req.query?.user_id || req.auth?.userId;
    const permissions = await getAllUserFeaturePermissions(userId);
    return res.status(200).json({ success: true, permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
