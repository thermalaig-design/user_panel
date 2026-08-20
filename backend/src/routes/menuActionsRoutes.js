import { Router } from "express";
import { fetchMenuActions } from "../controllers/menuActionsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchMenuActions);

export default router;
