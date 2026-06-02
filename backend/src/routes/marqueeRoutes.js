import { Router } from "express";
import {
  createMarqueeUpdate,
  deleteMarqueeUpdate,
  fetchMarqueeUpdates,
  toggleMarqueeUpdateStatus,
  updateMarqueeUpdate
} from "../controllers/marqueeController.js";

const router = Router();

router.get("/", fetchMarqueeUpdates);
router.post("/", createMarqueeUpdate);
router.put("/:id", updateMarqueeUpdate);
router.patch("/:id/status", toggleMarqueeUpdateStatus);
router.delete("/:id", deleteMarqueeUpdate);

export default router;
