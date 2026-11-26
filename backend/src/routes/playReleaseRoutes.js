import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  PlayReleaseError,
  getStatus,
  isPlayReleaseAdmin,
  isPlayReleaseConfigured,
  requestRelease
} from "../services/playReleaseService.js";

const router = Router();
router.use(requireAuth);

// Authorization lives here, not in the UI. Deny by default when the allowlist env is empty.
function requirePlayReleaseAdmin(req, res, next) {
  if (!isPlayReleaseAdmin(req.auth?.userId)) {
    return res.status(403).json({ ok: false, message: "You do not have permission to release the app." });
  }
  next();
}

function requireConfigured(req, res, next) {
  if (!isPlayReleaseConfigured()) {
    return res.status(503).json({ ok: false, message: "Play release not configured" });
  }
  next();
}

function handleError(res, error) {
  if (error instanceof PlayReleaseError) {
    return res.status(error.status).json({ ok: false, message: error.message });
  }
  console.error("[play-release] unexpected error:", error?.message);
  return res.status(500).json({ ok: false, message: "Something went wrong. Please try again." });
}

router.get("/eligibility", (req, res) => {
  res.json({ ok: true, allowed: isPlayReleaseAdmin(req.auth?.userId) });
});

router.post("/request", requirePlayReleaseAdmin, requireConfigured, async (req, res) => {
  try {
    const result = await requestRelease({ userFraction: req.body?.userFraction });
    return res.json({ ok: true, ...result });
  } catch (error) {
    return handleError(res, error);
  }
});

router.get("/status", requirePlayReleaseAdmin, requireConfigured, async (req, res) => {
  try {
    const result = await getStatus();
    return res.json({ ok: true, ...result });
  } catch (error) {
    return handleError(res, error);
  }
});

export default router;
