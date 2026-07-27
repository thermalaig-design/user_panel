import { Router } from "express";
import { fetchThemes } from "../controllers/themeController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchThemes);

export default router;
