import { Router } from "express";
import {
  changePassword,
  developerLogin,
  requestOtp,
  verifyOtp
} from "../controllers/authController.js";

const router = Router();

router.post("/request-otp", requestOtp);
router.post("/verify-otp", verifyOtp);
router.post("/developer-login", developerLogin);
router.post("/change-password", changePassword);

export default router;
