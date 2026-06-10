import { Router } from "express";
import { fetchDashboard } from "../controllers/dashboardController.js";

const router = Router();

router.get("/", fetchDashboard);

export default router;
