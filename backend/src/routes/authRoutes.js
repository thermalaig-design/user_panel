import { Router } from "express";
import {
  changePassword,
  developerLogin,
  requestPasswordResetOtp,
  requestOtp,
  resetDeveloperSecretCode,
  verifyPasswordResetOtp,
  verifyOtp
} from "../controllers/authController.js";

const router = Router();

router.post("/request-otp", requestOtp);
router.post("/verify-otp", verifyOtp);
router.post("/developer-login", developerLogin);
router.post("/request-password-reset-otp", requestPasswordResetOtp);
router.post("/verify-password-reset-otp", verifyPasswordResetOtp);
router.post("/reset-developer-secret-code", resetDeveloperSecretCode);
router.post("/change-password", changePassword);

export default router;
