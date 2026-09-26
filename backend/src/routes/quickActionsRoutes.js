import { Router } from "express";
import { fetchQuickActions } from "../controllers/quickActionsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchQuickActions);

export default router;
