import { Router } from "express";
import {
  createSponsor,
  fetchSponsors,
  removeSponsorFlash,
  uploadSponsorImage,
  updateSponsor,
  updateSponsorFlash
} from "../controllers/sponsorController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchSponsors);
router.post("/upload", uploadSponsorImage);
router.post("/", createSponsor);
router.put("/:id", updateSponsor);
router.patch("/:id/flash", updateSponsorFlash);
router.delete("/:id/flash", removeSponsorFlash);

export default router;
