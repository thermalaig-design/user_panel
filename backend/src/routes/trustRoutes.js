import { Router } from "express";
import {
  fetchTrusts,
  getTrustPanelDetails,
  updateTrustAppVisibility,
  updateTrustPanelDetails,
  updateTrustTheme
} from "../controllers/trustController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", fetchTrusts);
router.get("/:id/panel-details", requireAuth, getTrustPanelDetails);
router.patch("/:id/panel-details", requireAuth, updateTrustPanelDetails);
router.patch("/:id/app-visibility", requireAuth, updateTrustAppVisibility);
router.patch("/:id/theme", requireAuth, updateTrustTheme);

export default router;
