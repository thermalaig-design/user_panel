import { ArrowLeft, Menu } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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
  const [editMode, setEditMode] = useState(false);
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
      setUploadNote(`Upload complete. ${files.length} photos added.`);
    } catch (err) {
      setUploadNote(err.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };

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
            onClick={() => navigate("/home/gallery")}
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
      <section className="gallery-page">
        <div className="panel">
          <div className="albums-head">
            <div>
              <h4>{folder?.name || "Folder"}</h4>
              <p>
                {folder?.description || "Album overview"}
                <span className="folder-size-meta"> · {photos.length} photos · {totalFolderSizeLabel}</span>
              </p>
            </div>
            <div className="folder-head-actions">
              <button
                type="button"
                className="new-btn"
                onClick={() => setEditMode((s) => !s)}
                disabled={!permissions.can_edit}
              >
                {editMode ? "Close Edit" : "Edit Folder"}
              </button>
              <button
                type="button"
                className="danger-btn"
                onClick={doDeleteFolder}
                disabled={!permissions.can_delete}
              >
                Delete Folder
              </button>
            </div>
          </div>

          {editMode ? (
            <div className="folder-edit-actions">
              <button type="button" className="ghost" onClick={doRename} disabled={!permissions.can_edit}>
                Rename Folder
              </button>
              <button type="button" className="done" onClick={() => setEditMode(false)}>
                Done
              </button>
            </div>
          ) : null}
        </div>

        <div className="gallery-grid">
          <div className="panel">
            <div className="showcase-card">
              <div className="showcase-top">
                <p className="gallery-tag">SELECTED ALBUM</p>
                <span className="count-pill">{photos.length} photos</span>
              </div>
              <h4>{folder?.name || "Folder"}</h4>
              <p>Cover</p>
              <div className="showcase-cover">
                {coverPhoto?.public_url ? (
                  <img src={coverPhoto.public_url} alt="cover" />
                ) : (
                  <div className="placeholder">No cover yet</div>
                )}
              </div>
            </div>
          </div>

          <div className="panel">
            <h4>Add Photos</h4>
            <label
              className={`drop-zone ${!permissions.can_add ? "disabled" : ""} ${uploading ? "busy" : ""}`}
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
                type="file"
                accept="image/*"
                multiple
                onChange={onPickFiles}
                style={{ display: "none" }}
                disabled={!permissions.can_add || uploading}
              />
              <strong>{permissions.can_add ? "Drag & drop images here" : "Upload disabled"}</strong>
              <span>
                {permissions.can_add ? "or click to upload multiple images" : "You do not have add access for gallery"}
              </span>
            </label>
            <p className="upload-help">Max {MAX_FILES} images | 100KB each | JPG/JPEG/PNG</p>
            {uploadNote ? <p className="upload-note">{uploadNote}</p> : null}
            {uploading ? <p className="upload-note">Please wait, processing images...</p> : null}
          </div>
        </div>

        <div className="panel">
          <div className="photos-head">
            <div>
              <h4>Photo cards</h4>
              <p>
                {folder?.name || "-"}
                <span className="folder-size-meta"> · {totalFolderSizeLabel}</span>
              </p>
            </div>
            <span className="count-pill soft">{photos.length}</span>
          </div>
          <div className="photo-cards">
            {photos.length === 0 ? <p>No photos yet.</p> : null}
            {photos.map((photo, idx) => (
              <article key={photo.id} className="photo-card">
                <div className="photo-preview">
                  <span className="photo-index">{String(idx + 1).padStart(2, "0")}</span>
                  <span className="photo-size-badge">
                    {Number(photo.size || 0) > 1024
                      ? `${(Number(photo.size || 0) / 1024).toFixed(1)} MB`
                      : `${Number(photo.size || 0).toFixed(0)} KB`}
                  </span>
                  {photo.public_url ? (
                    <img src={photo.public_url} alt={`photo-${idx + 1}`} />
                  ) : (
                    <div className="placeholder">No Preview</div>
                  )}
                  <div className="photo-name-overlay">{folder?.name || "Album"}</div>
                </div>
                <div className="photo-actions">
                  {editMode ? (
                    <button type="button" className="danger" onClick={() => removePhoto(photo.id)} disabled={!permissions.can_delete}>
                      Delete photo
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </div>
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
