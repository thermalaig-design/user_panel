import { Router } from "express";
import {
  createEvent,
  deleteEvent,
  fetchEventById,
  fetchEvents,
  updateEvent,
  updateEventStatus,
  uploadEventImage
} from "../controllers/eventsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchEvents);
router.get("/:id", fetchEventById);
router.post("/", createEvent);
router.post("/upload", uploadEventImage);
router.put("/:id", updateEvent);
router.patch("/:id/status", updateEventStatus);
router.delete("/:id", deleteEvent);

export default router;
