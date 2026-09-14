import { Router } from "express";
import {
  createGalleryFolder,
  createGalleryPhoto,
  deleteGalleryFolder,
  deleteGalleryPhoto,
  fetchGalleryFolders,
  fetchGalleryPhotos,
  uploadGalleryPhoto,
  updateGalleryFolder
} from "../controllers/galleryController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/folders", fetchGalleryFolders);
router.post("/folders", createGalleryFolder);
router.put("/folders/:id", updateGalleryFolder);
router.delete("/folders/:id", deleteGalleryFolder);
router.get("/photos", fetchGalleryPhotos);
router.post("/photos/upload", uploadGalleryPhoto);
router.post("/photos", createGalleryPhoto);
router.delete("/photos/:id", deleteGalleryPhoto);

export default router;
