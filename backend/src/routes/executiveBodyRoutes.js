import { Router } from "express";
import { createExecutiveRole, deleteExecutiveRole, fetchExecutiveBody, updateExecutiveRole } from "../controllers/executiveBodyController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchExecutiveBody);
router.post("/", createExecutiveRole);
router.put("/:id", updateExecutiveRole);
router.delete("/:id", deleteExecutiveRole);

export default router;
