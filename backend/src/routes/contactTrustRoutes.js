import { Router } from "express";
import {
  createContactTrust,
  deleteContactTrust,
  fetchContactTrust,
  updateContactTrust
} from "../controllers/contactTrustController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchContactTrust);
router.post("/", createContactTrust);
router.put("/:id", updateContactTrust);
router.delete("/:id", deleteContactTrust);

export default router;
