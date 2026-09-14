import { Router } from "express";
import { fetchDashboard, fetchProductsOverview } from "../controllers/dashboardController.js";
import { appDownloadsAuth, exportAppDownloadsCsv, fetchAppDownloads } from "../controllers/appDownloadsController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchDashboard);
router.get("/products-overview", fetchProductsOverview);
router.get("/app-downloads", appDownloadsAuth, fetchAppDownloads);
router.get("/app-downloads/export", appDownloadsAuth, exportAppDownloadsCsv);

export default router;
