import { Router } from "express";
import { createExecutiveRole, fetchExecutiveBody, updateExecutiveRole } from "../controllers/executiveBodyController.js";

const router = Router();

router.get("/", fetchExecutiveBody);
router.post("/", createExecutiveRole);
router.put("/:id", updateExecutiveRole);

export default router;
