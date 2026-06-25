import { Router } from "express";
import { fetchDashboard } from "../controllers/dashboardController.js";
import { appDownloadsAuth, exportAppDownloadsCsv, fetchAppDownloads } from "../controllers/appDownloadsController.js";

const router = Router();

router.get("/", fetchDashboard);
router.get("/app-downloads", appDownloadsAuth, fetchAppDownloads);
router.get("/app-downloads/export", appDownloadsAuth, exportAppDownloadsCsv);

export default router;
