import { getTrusts } from "../services/trustService.js";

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
