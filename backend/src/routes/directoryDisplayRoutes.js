import { Router } from "express";
import {
  createDirectoryDisplayRole,
  deleteDirectoryDisplayRole,
  fetchDirectoryDisplayRoles,
  updateDirectoryDisplayRole
} from "../controllers/directoryDisplayController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchDirectoryDisplayRoles);
router.post("/", createDirectoryDisplayRole);
router.put("/:id", updateDirectoryDisplayRole);
router.delete("/:id", deleteDirectoryDisplayRole);

export default router;
