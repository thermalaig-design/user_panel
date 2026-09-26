import { Router } from "express";
import {
  changePassword,
  developerLogin,
  getTrustOptions,
  logoutSession,
  requestOtp,
  selectTrust,
  verifyOtp
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.post("/request-otp", requestOtp);
router.post("/verify-otp", verifyOtp);
router.post("/developer-login", developerLogin);
router.post("/select-trust", selectTrust);
router.post("/change-password", changePassword);
router.post("/logout", requireAuth, logoutSession);
router.get("/trust-options", requireAuth, getTrustOptions);

export default router;