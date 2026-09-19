import { Router } from "express";
import {
  changePassword,
  developerLogin,
  logoutSession,
  requestOtp,
  verifyOtp
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.post("/request-otp", requestOtp);
router.post("/verify-otp", verifyOtp);
router.post("/developer-login", developerLogin);
router.post("/change-password", changePassword);
router.post("/logout", requireAuth, logoutSession);

export default router;