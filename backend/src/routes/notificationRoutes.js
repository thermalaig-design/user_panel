import { Router } from "express";
import { createNotification, deleteNotification, fetchNotifications, updateNotification } from "../controllers/notificationController.js";

const router = Router();

router.get("/", fetchNotifications);
router.post("/", createNotification);
router.put("/:id", updateNotification);
router.delete("/:id", deleteNotification);

export default router;
