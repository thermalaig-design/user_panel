import { Router } from "express";
import {
  createContactTrust,
  deleteContactTrust,
  fetchContactTrust,
  updateContactTrust
} from "../controllers/contactTrustController.js";

const router = Router();

router.get("/", fetchContactTrust);
router.post("/", createContactTrust);
router.put("/:id", updateContactTrust);
router.delete("/:id", deleteContactTrust);

export default router;
