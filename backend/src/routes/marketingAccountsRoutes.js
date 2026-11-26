import { Router } from "express";
import { manageMarketing } from "../controllers/marketingAccountsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

// Single endpoint: body { trustId, action, payload } - see controller for the allowed actions.
router.post("/", manageMarketing);

export default router;
