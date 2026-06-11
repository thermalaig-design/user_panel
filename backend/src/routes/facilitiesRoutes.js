import { Router } from "express";
import {
  createFacility,
  deleteFacility,
  fetchFacilities,
  fetchFacilityById,
  updateFacility,
  updateFacilityStatus
} from "../controllers/facilitiesController.js";

const router = Router();

router.get("/", fetchFacilities);
router.get("/:id", fetchFacilityById);
router.post("/", createFacility);
router.put("/:id", updateFacility);
router.patch("/:id/status", updateFacilityStatus);
router.delete("/:id", deleteFacility);

export default router;
