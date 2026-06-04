import { Router } from "express";
import {
  createAchievement,
  deleteAchievement,
  fetchAchievementById,
  fetchAchievements,
  updateAchievement,
  updateAchievementStatus
} from "../controllers/achievementsController.js";

const router = Router();

router.get("/", fetchAchievements);
router.get("/:id", fetchAchievementById);
router.post("/", createAchievement);
router.put("/:id", updateAchievement);
router.patch("/:id/status", updateAchievementStatus);
router.delete("/:id", deleteAchievement);

export default router;
