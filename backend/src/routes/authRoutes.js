import { Router } from "express";
import {
  changePassword,
  developerLogin,
  requestPasswordResetOtp,
  requestOtp,
  resetDeveloperSecretCode,
  verifyOtp
} from "../controllers/authController.js";

const router = Router();

router.post("/request-otp", requestOtp);
router.post("/verify-otp", verifyOtp);
router.post("/developer-login", developerLogin);
router.post("/request-password-reset-otp", requestPasswordResetOtp);
router.post("/reset-developer-secret-code", resetDeveloperSecretCode);
router.post("/change-password", changePassword);

export default router;
