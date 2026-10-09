import { Router } from "express";
import {
  activateTrust,
  changePassword,
  developerLogin,
  getTrustOptions,
  loginBypass,
  logoutSession,
  requestOtp,
  selectLoginBypassTrust,
  selectTrust,
  verifyOtp
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.post("/request-otp", requestOtp);
router.post("/verify-otp", verifyOtp);
router.post("/developer-login", developerLogin);
router.post("/select-trust", selectTrust);
// No requireAuth: these establish the session. Proof is the SETU-signed
// short-lived token / the User Panel-signed bypass trust challenge.
router.post("/login-bypass", loginBypass);
router.post("/login-bypass/select-trust", selectLoginBypassTrust);
router.post("/change-password", changePassword);
router.post("/logout", requireAuth, logoutSession);
router.post("/activate-trust", requireAuth, activateTrust);
router.get("/trust-options", requireAuth, getTrustOptions);

export default router;