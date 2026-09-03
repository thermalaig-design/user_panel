import { Router } from "express";
import { fetchTrusts, updateTrustTheme } from "../controllers/trustController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", fetchTrusts);
router.patch("/:id/theme", requireAuth, updateTrustTheme);

export default router;
