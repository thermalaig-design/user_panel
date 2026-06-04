import { Router } from "express";
import {
  createNotice,
  deleteNotice,
  fetchNoticeById,
  fetchNotices,
  updateNotice,
  updateNoticeStatus
} from "../controllers/noticeboardController.js";

const router = Router();

router.get("/", fetchNotices);
router.get("/:id", fetchNoticeById);
router.post("/", createNotice);
router.put("/:id", updateNotice);
router.patch("/:id/status", updateNoticeStatus);
router.delete("/:id", deleteNotice);

export default router;
