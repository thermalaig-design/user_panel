import { Router } from "express";
import {
  createDirectoryDisplayRole,
  deleteDirectoryDisplayRole,
  fetchDirectoryDisplayRoles,
  updateDirectoryDisplayRole
} from "../controllers/directoryDisplayController.js";

const router = Router();

router.get("/", fetchDirectoryDisplayRoles);
router.post("/", createDirectoryDisplayRole);
router.put("/:id", updateDirectoryDisplayRole);
router.delete("/:id", deleteDirectoryDisplayRole);

export default router;
