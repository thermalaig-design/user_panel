import { Router } from "express";
import { fetchTrusts } from "../controllers/trustController.js";

const router = Router();

router.get("/", fetchTrusts);

export default router;
