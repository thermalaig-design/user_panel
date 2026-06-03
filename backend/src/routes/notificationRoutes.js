import { Router } from "express";
import { createNotification, fetchNotifications } from "../controllers/notificationController.js";

const router = Router();

router.get("/", fetchNotifications);
router.post("/", createNotification);

export default router;
