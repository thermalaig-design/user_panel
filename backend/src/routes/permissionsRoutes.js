import { Router } from "express";
import { fetchMyPermissions } from "../controllers/permissionsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/me", fetchMyPermissions);

export default router;
