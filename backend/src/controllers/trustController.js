import { getTrusts, updateTrustTemplate } from "../services/trustService.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";

export async function fetchTrusts(req, res) {
  try {
    const search = (req.query.search || "").trim();
    const trustId = (req.query.trustId || "").trim();
    const userId = (req.query.userId || "").trim();
    const identifier = (req.query.identifier || req.query.loginIdentifier || "").trim();
    const trusts = await getTrusts(search, trustId, userId, identifier);

    return res.status(200).json({ success: true, data: trusts });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateTrustTheme(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const templateId = String(req.body?.template_id || req.body?.templateId || "").trim();
    if (!templateId) {
      return res.status(400).json({ success: false, message: "Template id is required" });
    }
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const trust = await updateTrustTemplate(trustId, templateId);
    return res.status(200).json({ success: true, data: trust });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
