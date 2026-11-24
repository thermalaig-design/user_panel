import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";
import { AabError, getStatus, isAabConfigured, requestBuild, streamDownload } from "../services/aabService.js";

const router = Router();
router.use(requireAuth);

router.use((req, res, next) => {
  if (!isAabConfigured()) {
    return res.status(503).json({ ok: false, message: "AAB service not configured" });
  }
  next();
});

function handleError(res, error) {
  if (error instanceof AabError) {
    return res.status(error.status).json({ ok: false, ...(error.code ? { code: error.code } : {}), message: error.message });
  }
  console.error("[aab] unexpected error:", error?.message);
  return res.status(500).json({ ok: false, message: "Something went wrong. Please try again." });
}

router.post("/request", async (req, res) => {
  try {
    const trustId = req.body?.trustId;
    if (!(await ensureTrustAccess(req, res, trustId))) return;
    const result = await requestBuild({ trustId });
    return res.json({ ok: true, ...result });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get("/status/:jobId", async (req, res) => {
  try {
    const trustId = req.query.trustId;
    if (!(await ensureTrustAccess(req, res, trustId))) return;
    const result = await getStatus(req.params.jobId, String(trustId).trim());
    return res.json({ ok: true, ...result });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get("/download/:jobId", async (req, res) => {
  try {
    const trustId = req.query.trustId;
    if (!(await ensureTrustAccess(req, res, trustId))) return;
    await streamDownload(req.params.jobId, String(trustId).trim(), res);
  } catch (error) {
    if (res.headersSent) return res.end();
    return handleError(res, error);
  }
});

export default router;
