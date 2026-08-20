import { Router } from "express";
import {
  createMarqueeUpdate,
  deleteMarqueeUpdate,
  fetchMarqueeUpdates,
  toggleMarqueeUpdateStatus,
  updateMarqueeUpdate
} from "../controllers/marqueeController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchMarqueeUpdates);
router.post("/", createMarqueeUpdate);
router.put("/:id", updateMarqueeUpdate);
router.patch("/:id/status", toggleMarqueeUpdateStatus);
router.delete("/:id", deleteMarqueeUpdate);

export default router;
