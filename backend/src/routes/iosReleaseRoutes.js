import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import {
  IosReleaseError,
  approveRelease,
  getStatus,
  isIosReleaseAdmin,
  isIosReleaseConfigured,
  rejectRelease,
  requestRelease,
  retryRelease
} from "../services/iosReleaseService.js";

const router = Router();
router.use(requireAuth);

// Authorization lives here, not in the UI. Deny by default when the allowlist env is empty.
function requireIosReleaseAdmin(req, res, next) {
  if (!isIosReleaseAdmin(req.auth?.userId)) {
    return res.status(403).json({ ok: false, message: "You do not have permission to release the iOS app." });
  }
  next();
}

function requireConfigured(req, res, next) {
  if (!isIosReleaseConfigured()) {
    return res.status(503).json({ ok: false, message: "iOS release not configured" });
  }
  next();
}

function handleError(res, error) {
  if (error instanceof IosReleaseError) {
    return res.status(error.status).json({ ok: false, message: error.message });
  }
  console.error("[ios-release] unexpected error:", error?.message);
  return res.status(500).json({ ok: false, message: "Something went wrong. Please try again." });
}

const guard = [requireIosReleaseAdmin, requireConfigured];

router.get("/eligibility", (req, res) => {
  res.json({ ok: true, allowed: isIosReleaseAdmin(req.auth?.userId) });
});

router.get("/status", ...guard, async (req, res) => {
  try {
    return res.json({ ok: true, ...(await getStatus()) });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post("/request", ...guard, async (req, res) => {
  try {
    return res.json({ ok: true, ...(await requestRelease(req.body || {})) });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post("/approve", ...guard, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await approveRelease({ runId: body.runId, buildNumber: body.buildNumber, tested: body.tested, userId: req.auth?.userId });
    return res.json({ ok: true, ...result });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post("/reject", ...guard, async (req, res) => {
  try {
    const body = req.body || {};
    const result = await rejectRelease({ runId: body.runId, buildNumber: body.buildNumber, userId: req.auth?.userId });
    return res.json({ ok: true, ...result });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post("/retry", ...guard, async (req, res) => {
  try {
    return res.json({ ok: true, ...(await retryRelease({ runId: req.body?.runId })) });
  } catch (error) {
    return handleError(res, error);
  }
});

export default router;
