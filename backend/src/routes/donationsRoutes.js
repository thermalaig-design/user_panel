import { Router } from "express";
import {
  createDonation,
  deleteDonation,
  fetchDonationById,
  fetchDonations,
  updateDonation
} from "../controllers/donationsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchDonations);
router.get("/:id", fetchDonationById);
router.post("/", createDonation);
router.put("/:id", updateDonation);
router.delete("/:id", deleteDonation);

export default router;
