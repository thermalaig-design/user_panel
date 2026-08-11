import { Router } from "express";
import { fetchHomeActions } from "../controllers/homeActionsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchHomeActions);

export default router;
