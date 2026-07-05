import { Router } from "express";
import {
  createSponsor,
  fetchSponsors,
  removeSponsorFlash,
  uploadSponsorImage,
  updateSponsor,
  updateSponsorFlash
} from "../controllers/sponsorController.js";

const router = Router();

router.get("/", fetchSponsors);
router.post("/upload", uploadSponsorImage);
router.post("/", createSponsor);
router.put("/:id", updateSponsor);
router.patch("/:id/flash", updateSponsorFlash);
router.delete("/:id/flash", removeSponsorFlash);

export default router;
