import { getAllModuleFlagsForTrust } from "../services/permissionService.js";

export async function fetchModuleFlags(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const flags = await getAllModuleFlagsForTrust(trustId);
    return res.status(200).json({ success: true, flags });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
