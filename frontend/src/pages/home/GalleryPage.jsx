import { ArrowLeft, ArrowUpDown, Image as ImageIcon, Menu, MoreVertical, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "../../components/layout/PageShell";
import PageLoader from "../../components/common/PageLoader";
import FolderNameModal from "../../components/common/FolderNameModal";
import { createFolder, deleteFolder, fetchFolders, updateFolder } from "../../services/galleryService";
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

  useEffect(() => {
    if (!openMenuId) return undefined;
    const closeMenu = (event) => {
      if (event.target.closest?.(".card-menu, .edit-icon-btn")) return;
      setOpenMenuId("");
    };
    document.addEventListener("pointerdown", closeMenu);
    return () => document.removeEventListener("pointerdown", closeMenu);
  }, [openMenuId]);

  const createFolderFromPrompt = () => {
    setFolderModal({ mode: "create" });
  };

  // Uploading (with its compression) lives on the album page; open it scrolled to the upload box.
  const openAlbumForUpload = (folder) => {
    setOpenMenuId("");
    navigate(`/home/gallery/${folder.id}`, { state: { folder, permissions, focusUpload: true } });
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
          <button type="button" className="gallery-back-btn module-page-back" aria-label="Go back" onClick={() => goBack(navigate, "/home")}>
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
      <section className="gallery-page gp2">
        <div className="gp2-header">
          <div className="gp2-header-top">
            <span className="gp2-header-icon" aria-hidden="true">
              <ImageIcon size={22} />
            </span>
            <div className="gp2-header-copy">
              <strong>Photo albums</strong>
              <span>Upload and manage photo albums</span>
            </div>
            <button type="button" className="gp2-new-btn" onClick={createFolderFromPrompt} disabled={!permissions.can_add}>
              <Plus size={16} />
              New
            </button>
          </div>
          <div className="gp2-stats">
            <article>
              <span>Albums</span>
              <strong>{folders.length}</strong>
            </article>
            <article>
              <span>Photos</span>
              <strong>{totalPhotos}</strong>
            </article>
            <article>
              <span>Space used</span>
              <strong>{totalSpaceLabel}</strong>
            </article>
          </div>
        </div>

        <div className="gp2-section-head">
          <h3>Your albums</h3>
          <p>Showing albums for {trust.name || "this app"} only</p>
        </div>

        <div className="gp2-tools">
          <label className="gp2-search">
            <Search size={16} aria-hidden="true" />
            <input placeholder="Search albums" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <label className="gp2-sort">
            <ArrowUpDown size={16} aria-hidden="true" />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort albums">
              <option value="name_asc">Name A–Z</option>
              <option value="name_desc">Name Z–A</option>
              <option value="newest">Newest</option>
            </select>
          </label>
        </div>

        {!error && permissionsLoaded && !permissions.can_view && !loading ? (
          <p className="error-line">You do not have view access for gallery.</p>
        ) : null}

        {error ? <p className="error-line">{error}</p> : null}

        {loading && !folders.length ? (
          <PageLoader />
        ) : filtered.length ? (
          <div className="album-grid">
            {filtered.map((folder) => (
              <article key={folder.id} className="album-card">
                <button
                  type="button"
                  className="album-open"
                  onClick={() => navigate(`/home/gallery/${folder.id}`, { state: { folder, permissions } })}
                >
                  <div className={folder.cover_url ? "album-cover has-image" : "album-cover"}>
                    {folder.cover_url ? (
                      <img src={folder.cover_url} alt={folder.name} loading="lazy" decoding="async" />
                    ) : (
                      <ImageIcon className="album-cover-icon" size={34} aria-hidden="true" />
                    )}
                    <span className="album-count-badge">
                      <ImageIcon size={12} aria-hidden="true" />
                      {folder.photos_count || 0}
                    </span>
                  </div>
                  <div className="album-meta">
                    <h5>{folder.name}</h5>
                    <p>
                      {folder.photos_count || 0} {Number(folder.photos_count || 0) === 1 ? "photo" : "photos"}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  className="edit-icon-btn"
                  aria-label={`Options for ${folder.name}`}
                  aria-haspopup="menu"
                  aria-expanded={openMenuId === folder.id}
                  onClick={() => setOpenMenuId((id) => (id === folder.id ? "" : folder.id))}
                  disabled={!permissions.can_edit && !permissions.can_delete}
                >
                  <MoreVertical size={18} />
                </button>

                {permissions.can_add ? (
                  <button
                    type="button"
                    className="album-add-btn"
                    onClick={() => openAlbumForUpload(folder)}
                    aria-label={`Add photos to ${folder.name}`}
                  >
                    <Plus size={14} />
                    Add photos
                  </button>
                ) : null}

                {openMenuId === folder.id ? (
                  <div className="card-menu" role="menu">
                    <button type="button" role="menuitem" onClick={() => openAlbumForUpload(folder)} disabled={!permissions.can_add}>
                      <Plus size={15} />
                      Add photos
                    </button>
                    <button type="button" role="menuitem" onClick={() => renameFolder(folder)} disabled={!permissions.can_edit}>
                      <Pencil size={15} />
                      Rename
                    </button>
                    <button type="button" role="menuitem" className="danger" onClick={() => removeFolder(folder.id)} disabled={!permissions.can_delete}>
                      <Trash2 size={15} />
                      Delete
                    </button>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        ) : folders.length ? (
          <p className="gp2-no-match">No albums match your search.</p>
        ) : (
          <div className="gp2-empty">
            <div className="gp2-empty-art" aria-hidden="true">
              <span className="back left" />
              <span className="back right" />
              <span className="front">
                <ImageIcon size={30} />
              </span>
            </div>
            <h4>No albums yet</h4>
            <p>Create an album for an event or occasion, then add photos your members can browse.</p>
            <button type="button" className="gp2-create-btn" onClick={createFolderFromPrompt} disabled={!permissions.can_add}>
              <Plus size={16} />
              Create first album
            </button>
          </div>
        )}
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
