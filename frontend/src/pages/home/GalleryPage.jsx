import { ArrowLeft, Menu, Pencil } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import FolderNameModal from "../../components/common/FolderNameModal";
import { createFolder, deleteFolder, fetchFolders, updateFolder } from "../../services/galleryService";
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

function GalleryPage() {
  const navigate = useNavigate();
  const trust = useMemo(() => getSelectedTrust(), []);
  const trustId = trust.id;
  const userId = useMemo(() => getUserId(), []);

  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [permissions, setPermissions] = useState({
    can_view: false,
    can_add: false,
    can_edit: false,
    can_delete: false
  });
  const [permissionsLoaded, setPermissionsLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("name_asc");
  const [openMenuId, setOpenMenuId] = useState("");
  const [folderModal, setFolderModal] = useState(null);
  const [folderModalBusy, setFolderModalBusy] = useState(false);
  const cacheKey = useMemo(() => `gallery:folders:${trustId}:${userId}`, [trustId, userId]);

  const loadFolders = async (silent = false) => {
    if (!trustId) {
      setLoading(false);
      setError("No trust selected.");
      return;
    }
    if (!silent) setLoading(true);
    setError("");
    try {
      const payload = await fetchFolders(trustId, userId);
      const data = payload.data || [];
      setFolders(data);
      setPermissions(payload.permissions || {
        can_view: false,
        can_add: false,
        can_edit: false,
        can_delete: false
      });
      setPermissionsLoaded(true);
      writeModuleCache(cacheKey, payload);
    } catch (err) {
      setError(err.message || "Failed to fetch folders");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const cached = readModuleCache(cacheKey);
    if (cached) {
      setFolders(cached.data || []);
      setPermissions(cached.permissions || {
        can_view: false,
        can_add: false,
        can_edit: false,
        can_delete: false
      });
      setPermissionsLoaded(Boolean(cached.permissions));
      setLoading(false);
    }
    loadFolders(Boolean(cached));
  }, [trustId, userId, cacheKey]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    let list = folders.filter((f) => f.name.toLowerCase().includes(term));
    if (sortBy === "name_asc") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sortBy === "name_desc") list = [...list].sort((a, b) => b.name.localeCompare(a.name));
    if (sortBy === "newest")
      list = [...list].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return list;
  }, [folders, search, sortBy]);

  const createFolderFromPrompt = () => {
    setFolderModal({ mode: "create" });
  };

  const renameFolder = (folder) => {
    setFolderModal({ mode: "rename", folder });
  };

  const closeFolderModal = () => {
    if (folderModalBusy) return;
    setFolderModal(null);
  };

  const handleFolderModalConfirm = async (name) => {
    if (!folderModal) return;
    setFolderModalBusy(true);
    try {
      if (folderModal.mode === "create") {
        const created = await createFolder({
          trust_id: trustId,
          userId,
          name,
          description: null,
          size: null
        });
        setFolderModal(null);
        const createdId = created?.id;
        if (createdId) {
          navigate(`/home/gallery/${createdId}`, { state: { folder: created } });
          return;
        }
        await loadFolders();
      } else {
        const folder = folderModal.folder;
        if (name !== folder.name) {
          await updateFolder(folder.id, {
            userId,
            name,
            description: folder.description || null,
            size: folder.size || null
          });
          await loadFolders();
        }
        setOpenMenuId("");
        setFolderModal(null);
      }
    } catch (err) {
      setError(err.message || "Failed to save folder");
    } finally {
      setFolderModalBusy(false);
    }
  };

  const removeFolder = async (folderId) => {
    await deleteFolder(folderId, userId);
    setOpenMenuId("");
    await loadFolders();
  };

  const totalPhotos = folders.reduce((sum, f) => sum + Number(f.photos_count || 0), 0);
  const totalSpaceKb = folders.reduce((sum, f) => sum + Number(f.photos_size_kb || 0), 0);
  const totalSpaceLabel =
    totalSpaceKb > 1024
      ? `${(totalSpaceKb / 1024).toFixed(1)} MB`
      : `${totalSpaceKb.toFixed(0)} KB`;

  return (
    <PageShell
      title="Gallery"
      headerContent={({ openMobileSidebar }) => (
        <div className="gallery-topbar module-page-header">
          <button type="button" className="gallery-back-btn module-page-back" aria-label="Go back" onClick={() => navigate("/home")}>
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
        <div className="gallery-hero">
          <div>
            <p className="gallery-tag">VISUAL ARCHIVE</p>
            <h3>Build a gallery that feels curated, not cluttered.</h3>
          </div>
          <div className="gallery-stats">
            <article>
              <p>Albums</p>
              <strong>{folders.length}</strong>
            </article>
            <article>
              <p>Photos</p>
              <strong>{totalPhotos}</strong>
            </article>
            <article className="gallery-space-card">
              <p>Total Space</p>
              <strong>{totalSpaceLabel}</strong>
            </article>
          </div>
        </div>

        <div className="panel">
          <div className="albums-toolbar">
            <div className="albums-toolbar-title">
              <h4>Album cards</h4>
              <p>Only folders for the selected trust are shown here.</p>
            </div>
            <input
              className="albums-toolbar-search"
              placeholder="Search folder..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button
              type="button"
              className="new-btn albums-toolbar-new"
              onClick={createFolderFromPrompt}
              disabled={!permissions.can_add}
            >
              + New
            </button>
            <select
              className="albums-toolbar-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="name_asc">Folder Name A-Z</option>
              <option value="name_desc">Folder Name Z-A</option>
              <option value="newest">Newest</option>
            </select>
          </div>

          {!error && permissionsLoaded && !permissions.can_view && !loading ? (
            <p className="error-line">You do not have view access for gallery.</p>
          ) : null}

          {error ? <p className="error-line">{error}</p> : null}

          <div className="album-grid">
            {filtered.map((folder) => (
              <article key={folder.id} className="album-card">
                <button
                  type="button"
                  className="album-open"
                  onClick={() => navigate(`/home/gallery/${folder.id}`, { state: { folder, permissions } })}
                >
                  <div className={folder.cover_url ? "album-cover has-image" : "album-cover"}>
                    {folder.cover_url ? <img src={folder.cover_url} alt={folder.name} /> : null}
                  </div>
                  <h5>{folder.name}</h5>
                  <p>{folder.photos_count || 0} photos</p>
                </button>

                <button
                  type="button"
                  className="edit-icon-btn"
                  onClick={() => setOpenMenuId((id) => (id === folder.id ? "" : folder.id))}
                  disabled={!permissions.can_edit && !permissions.can_delete}
                >
                  <Pencil size={16} />
                </button>

                {openMenuId === folder.id ? (
                  <div className="card-menu">
                    <button type="button" onClick={() => renameFolder(folder)} disabled={!permissions.can_edit}>
                      Rename folder
                    </button>
                    <button type="button" className="danger" onClick={() => removeFolder(folder.id)} disabled={!permissions.can_delete}>
                      Delete folder
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </div>
      </section>

      <FolderNameModal
        open={Boolean(folderModal)}
        title={folderModal?.mode === "rename" ? "Rename folder" : "New folder"}
        initialValue={folderModal?.mode === "rename" ? folderModal.folder.name : ""}
        confirmLabel={folderModal?.mode === "rename" ? "Rename" : "Create"}
        busy={folderModalBusy}
        onCancel={closeFolderModal}
        onConfirm={handleFolderModalConfirm}
      />
    </PageShell>
  );
}

export default GalleryPage;
