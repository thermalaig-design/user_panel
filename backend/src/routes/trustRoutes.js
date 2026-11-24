import { Router } from "express";
import {
  fetchTrusts,
  getTrustPanelDetails,
  updateTrustAppVisibility,
  updateTrustFeatures,
  updateTrustPanelDetails,
  updateTrustPrivacyPolicy,
  updateTrustTermsAndConditions,
  updateTrustTheme
} from "../controllers/trustController.js";
import {
  createTrustCustomTheme,
  fetchCustomTheme,
  fetchCustomThemes,
  updateTrustCustomTheme
} from "../controllers/customThemeController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", fetchTrusts);
router.get("/:id/panel-details", requireAuth, getTrustPanelDetails);
router.patch("/:id/panel-details", requireAuth, updateTrustPanelDetails);
router.patch("/:id/app-visibility", requireAuth, updateTrustAppVisibility);
router.patch("/:id/theme", requireAuth, updateTrustTheme);
router.patch("/:id/features", requireAuth, updateTrustFeatures);
router.patch("/:id/terms-and-conditions", requireAuth, updateTrustTermsAndConditions);
router.patch("/:id/privacy-policy", requireAuth, updateTrustPrivacyPolicy);
router.get("/:id/custom-themes", requireAuth, fetchCustomThemes);
router.post("/:id/custom-themes", requireAuth, createTrustCustomTheme);
router.get("/:id/custom-themes/:themeId", requireAuth, fetchCustomTheme);
router.patch("/:id/custom-themes/:themeId", requireAuth, updateTrustCustomTheme);

export default router;
