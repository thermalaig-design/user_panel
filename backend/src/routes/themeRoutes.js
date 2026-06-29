import { Router } from "express";
import { fetchThemes } from "../controllers/themeController.js";

const router = Router();

router.get("/", fetchThemes);

export default router;
