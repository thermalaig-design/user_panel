import { Router } from "express";
import {
  createNotice,
  deleteNotice,
  fetchNoticeById,
  fetchNotices,
  updateNotice,
  updateNoticeStatus
} from "../controllers/noticeboardController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchNotices);
router.get("/:id", fetchNoticeById);
router.post("/", createNotice);
router.put("/:id", updateNotice);
router.patch("/:id/status", updateNoticeStatus);
router.delete("/:id", deleteNotice);

export default router;
