import { getAllUserFeaturePermissions } from "../services/permissionService.js";

export async function fetchMyPermissions(req, res) {
  try {
    const userId = req.auth?.userId;
    const permissions = await getAllUserFeaturePermissions(userId);
    return res.status(200).json({ success: true, permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
