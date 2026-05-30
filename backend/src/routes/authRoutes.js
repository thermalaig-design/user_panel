import { Router } from "express";
import { changePassword } from "../controllers/authController.js";

const router = Router();

router.post("/change-password", changePassword);

export default router;
