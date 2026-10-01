import { Router } from "express";
import { handlePageTracking } from "../controllers/pageTrackingController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.post("/", handlePageTracking);

export default router;
