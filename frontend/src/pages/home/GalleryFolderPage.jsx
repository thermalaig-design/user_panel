import { ArrowLeft, Camera, Image as ImageIcon, Menu, Pencil, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import FolderNameModal from "../../components/common/FolderNameModal";
import {
  createPhoto,
  deleteFolder,
  deletePhoto,
  fetchFolders,
  fetchPhotos,
  uploadGalleryPhoto,
  updateFolder
} from "../../services/galleryService";
import { readModuleCache, writeModuleCache } from "../../utils/moduleCache";
import "./GalleryPage.css";
import { goBack } from "../../utils/navigation";

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return { id: "", name: "" };
    const trust = JSON.parse(raw);
    return { id: trust?.id || "", name: trust?.name || "" };
  } catch {
    return { id: "", name: "" };
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function GalleryFolderPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { folderId } = useParams();
  const trust = useMemo(() => getSelectedTrust(), []);
  const userId = useMemo(() => getUserId(), []);
  const initialFolder = location.state?.folder || null;
  const initialPermissions = location.state?.permissions || {
    can_view: false,
    can_add: false,
    can_edit: false,
    can_delete: false
  };
  const photosCacheKey = useMemo(() => `gallery:photos:${folderId}:${userId}`, [folderId, userId]);

  const [folder, setFolder] = useState(initialFolder);
  const [photos, setPhotos] = useState(() => {
    const cached = readModuleCache(photosCacheKey);
    return cached?.data || [];
  });
  const [permissions, setPermissions] = useState(initialPermissions);
  const [addedCount, setAddedCount] = useState(0);
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [uploadNote, setUploadNote] = useState("");
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameBusy, setRenameBusy] = useState(false);

  const MAX_BYTES = 100 * 1024;
  const MAX_FILES = 5;

  const load = async () => {
    const [foldersPayload, photosPayload] = await Promise.all([
      fetchFolders(trust.id, userId),
      fetchPhotos(folderId, userId)
    ]);
    const folderRows = foldersPayload.data || [];
    const photoRows = photosPayload.data || [];
    setFolder(folderRows.find((f) => f.id === folderId) || null);
    setPhotos(photoRows);
    setPermissions(foldersPayload.permissions || photosPayload.permissions || initialPermissions);
    writeModuleCache(photosCacheKey, {
      data: photoRows,
      permissions: foldersPayload.permissions || photosPayload.permissions || initialPermissions
    });
  };

  useEffect(() => {
    const cachedPhotos = readModuleCache(photosCacheKey);
    if (cachedPhotos) {
      setPhotos(cachedPhotos.data || []);
      setPermissions(cachedPhotos.permissions || initialPermissions);
    }
    if (location.state?.folder) setFolder(location.state.folder);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId, photosCacheKey, userId]);

  const doRename = () => {
    if (!folder) return;
    setRenameOpen(true);
  };

  const confirmRename = async (name) => {
    if (!folder || name === folder.name) {
      setRenameOpen(false);
      return;
    }
    setRenameBusy(true);
    try {
      await updateFolder(folder.id, {
        userId,
        name,
        description: folder.description || null,
        size: folder.size || null
      });
      await load();
      setRenameOpen(false);
    } finally {
      setRenameBusy(false);
    }
  };

  const doDeleteFolder = async () => {
    if (!window.confirm(`Delete album "${folder?.name || "this album"}" and all its photos?`)) return;
    await deleteFolder(folderId, userId);
    navigate("/home/gallery");
  };

  const loadImage = (file) =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Invalid image file"));
      };
      img.src = url;
    });

  const blobToDataUrl = (blob) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  const canvasToBlob = (canvas, quality) =>
    new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
    });

  const compressToRange = async (file) => {
    if (file.size <= MAX_BYTES) {
      return {
        blob: file,
        width: null,
        height: null,
        compressed: false
      };
    }

    const img = await loadImage(file);
    let width = img.width;
    let height = img.height;
    let bestBlob = null;
    let scale = Math.min(1, Math.sqrt(MAX_BYTES / file.size) * 1.5);

    for (let scaleStep = 0; scaleStep < 6; scaleStep += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      let lowQuality = 0.35;
      let highQuality = 0.9;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const quality = (lowQuality + highQuality) / 2;
        const blob = await canvasToBlob(canvas, quality);
        if (!blob) break;
        if (blob.size <= MAX_BYTES) {
          bestBlob = blob;
          lowQuality = quality;
        } else {
          highQuality = quality;
        }
      }

      if (bestBlob) {
        return {
          blob: bestBlob,
          width: canvas.width,
          height: canvas.height,
          compressed: true
        };
      }

      scale *= 0.75;
    }

    return {
      blob: bestBlob || file,
      width: img.width,
      height: img.height,
      compressed: true
    };
  };

  const uploadFiles = async (fileList) => {
    if (!permissions.can_add) {
      setUploadNote("You do not have add access for gallery.");
      return;
    }
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    if (files.length > MAX_FILES) {
      setUploadNote(`You can upload up to ${MAX_FILES} photos at once.`);
      return;
    }

    setUploading(true);
    setAddedCount(0);
    setUploadNote("Uploading...");
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const compressed = await compressToRange(file);
        const dataUrl = await blobToDataUrl(compressed.blob);
        const aspect =
          compressed.width && compressed.height ? `${compressed.width}:${compressed.height}` : null;

        const uploaded = await uploadGalleryPhoto(dataUrl, {
          trustId: trust.id,
          folderId,
          userId,
          name: file.name
        });

        await createPhoto({
          storage_path: uploaded.storagePath,
          public_url: uploaded.url,
          userId,
          uploaded_by: null,
          folder_id: folderId,
          aspect_ratio: aspect,
          size: uploaded.sizeKb
        });
      }

      await load();
      setAddedCount(files.length);
      setUploadNote(`Upload complete. ${files.length} ${files.length === 1 ? "photo" : "photos"} added.`);
    } catch (err) {
      setUploadNote(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  // Arriving from "Add photos" on an album card: bring the upload box into view.
  useEffect(() => {
    if (!location.state?.focusUpload) return undefined;
    const timer = window.setTimeout(() => {
      const panel = document.getElementById("gallery-upload-panel");
      if (!panel) return;
      panel.scrollIntoView({ behavior: "smooth", block: "center" });
      panel.classList.add("upload-panel-pulse");
      window.setTimeout(() => panel.classList.remove("upload-panel-pulse"), 1800);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [location.state?.focusUpload]);

  const onDrop = async (event) => {
    event.preventDefault();
    if (!permissions.can_add || uploading) return;
    await uploadFiles(event.dataTransfer.files);
  };

  const onPickFiles = async (event) => {
    if (!permissions.can_add || uploading) {
      event.target.value = "";
      return;
    }
    await uploadFiles(event.target.files);
    event.target.value = "";
  };

  const removePhoto = async (id) => {
    await deletePhoto(id, userId);
    await load();
  };

  const coverPhoto = photos.length > 0 ? photos[photos.length - 1] : null;
  const totalFolderSizeKb = photos.reduce((sum, photo) => sum + Number(photo.size || 0), 0);
  const totalFolderSizeLabel =
    totalFolderSizeKb > 1024
      ? `${(totalFolderSizeKb / 1024).toFixed(1)} MB`
      : `${totalFolderSizeKb.toFixed(0)} KB`;

  return (
    <PageShell
      title="Gallery"
      headerContent={({ openMobileSidebar }) => (
        <div className="gallery-topbar module-page-header">
          <button
            type="button"
            className="gallery-back-btn module-page-back"
            aria-label="Go back"
            onClick={() => goBack(navigate, "/home/gallery")}
          >
            <ArrowLeft size={18} />
          </button>
          <div className="module-page-copy">
            <h2>Gallery</h2>
            <p>Upload and manage photo albums</p>
          </div>
          <button type="button" className="gallery-home-menu" onClick={openMobileSidebar} aria-label="Open sidebar">
            <Menu size={18} />
          </button>
        </div>
      )}
    >
      <section className="gallery-page gf2">
        <article className="gf2-card gf2-album">
          <div className={coverPhoto?.public_url ? "gf2-cover has-image" : "gf2-cover"}>
            {coverPhoto?.public_url ? (
              <img src={coverPhoto.public_url} alt="Album cover" />
            ) : (
              <div className="gf2-cover-empty">
                <span className="gf2-cover-icon" aria-hidden="true">
                  <ImageIcon size={24} />
                </span>
                <span>No cover photo yet</span>
              </div>
            )}
            {permissions.can_add ? (
              <button
                type="button"
                className="gf2-set-cover"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                <Camera size={14} />
                Set cover
              </button>
            ) : null}
          </div>

          <div className="gf2-album-body">
            <div className="gf2-album-title">
              <div>
                <h3>{folder?.name || "Folder"}</h3>
                <p>
                  {photos.length} {photos.length === 1 ? "photo" : "photos"} · {totalFolderSizeLabel} used
                </p>
              </div>
              <span className="gf2-badge">Album</span>
            </div>

            <div className="gf2-album-actions">
              <button type="button" className="gf2-btn" onClick={doRename} disabled={!permissions.can_edit}>
                <Pencil size={15} />
                Edit album
              </button>
              <button type="button" className="gf2-btn danger" onClick={doDeleteFolder} disabled={!permissions.can_delete}>
                <Trash2 size={15} />
                Delete
              </button>
            </div>
          </div>
        </article>

        <article className="gf2-card upload-panel" id="gallery-upload-panel">
          <div className="gf2-card-head">
            <h4>Add photos</h4>
            <span>
              {addedCount} of {MAX_FILES} added
            </span>
          </div>
          <label
            className={`gf2-drop ${!permissions.can_add ? "disabled" : ""} ${uploading ? "busy" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              if (!permissions.can_add || uploading) {
                e.dataTransfer.dropEffect = "none";
                return;
              }
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={onDrop}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={onPickFiles}
              style={{ display: "none" }}
              disabled={!permissions.can_add || uploading}
            />
            <span className="gf2-drop-icon" aria-hidden="true">
              <Upload size={22} />
            </span>
            <strong>
              {!permissions.can_add ? "Upload disabled" : uploading ? "Uploading…" : "Tap to upload photos"}
            </strong>
            <span>
              {permissions.can_add ? "or drag and drop them here" : "You do not have add access for gallery"}
            </span>
          </label>
          <div className="gf2-chips">
            <span>Up to {MAX_FILES} photos</span>
            <span>{MAX_BYTES / 1024} KB each</span>
            <span>JPG or PNG</span>
          </div>
          {uploadNote ? <p className="gf2-note">{uploadNote}</p> : null}
        </article>

        <article className="gf2-card">
          <div className="gf2-card-head">
            <h4>
              Photos <em className="gf2-count">{photos.length}</em>
            </h4>
            <span>{totalFolderSizeLabel}</span>
          </div>

          <div className="gf2-photos">
            {photos.length === 0
              ? [0, 1, 2].map((index) => <span key={index} className="gf2-photo placeholder" aria-hidden="true" />)
              : photos.map((photo, idx) => (
                  <figure key={photo.id} className="gf2-photo">
                    {photo.public_url ? (
                      <img src={photo.public_url} alt={`Photo ${idx + 1}`} loading="lazy" decoding="async" />
                    ) : (
                      <span className="gf2-photo-missing">No preview</span>
                    )}
                    {permissions.can_delete ? (
                      <button type="button" className="gf2-photo-delete" onClick={() => removePhoto(photo.id)} aria-label={`Delete photo ${idx + 1}`}>
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </figure>
                ))}
          </div>
          {photos.length === 0 ? <p className="gf2-empty-note">No photos yet. Uploaded photos will appear here.</p> : null}
        </article>
      </section>

      <FolderNameModal
        open={renameOpen}
        title="Rename folder"
        initialValue={folder?.name || ""}
        confirmLabel="Rename"
        busy={renameBusy}
        onCancel={() => !renameBusy && setRenameOpen(false)}
        onConfirm={confirmRename}
      />
    </PageShell>
  );
}

export default GalleryFolderPage;
