import { Router } from "express";
import { fetchModuleFlags } from "../controllers/moduleFlagsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/me", fetchModuleFlags);

export default router;
