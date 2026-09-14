import { ArrowLeft, Pencil, Search, UploadCloud, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import {
  createAchievementEntry,
  deleteAchievementEntry,
  fetchAchievementsByTrust,
  updateAchievementEntry,
  updateAchievementStatusEntry
} from "../../services/achievementsService";
import { parseAttachmentItem, readFileAsDataUrl, serializeAttachmentItem } from "../../utils/attachmentUtils";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./EventsWorkspace.css";
import "./NoticeboardWorkspace.css";

const initialForm = {
  name: "",
  description: "",
  type: "vip",
  status: "active",
  attachments: []
};

const MAX_ATTACHMENTS = 3;
const MAX_IMAGE_BYTES = 100 * 1024;
const ITEMS_PER_PAGE = 10;
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const ACHIEVEMENTS_CACHE_TTL_MS = 15 * 60 * 1000;

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function getTrustIdFromLocation(location) {
  return String(location.state?.trustId || location.state?.trust?.id || "").trim();
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function formatAttachmentSize(sizeKb) {
  const size = Number(sizeKb);
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size >= 1024) return `${(size / 1024).toFixed(2)} MB`;
  return `${size.toFixed(size >= 100 ? 0 : 2)} KB`;
}

function renderPreviewPortal(content) {
  if (typeof document === "undefined") return content;
  return createPortal(content, document.body);
}

function renameWithExtension(fileName, nextExtension) {
  const cleanName = String(fileName || "achievement").trim() || "achievement";
  const lastDot = cleanName.lastIndexOf(".");
  const baseName = lastDot > 0 ? cleanName.slice(0, lastDot) : cleanName;
  return `${baseName}.${String(nextExtension || "jpg").replace(/^\./, "")}`;
}

function isImageAttachment(item = {}) {
  const value = String(item?.value || item?.url || "").toLowerCase();
  const name = String(item?.name || "").toLowerCase();
  if (value.startsWith("data:image/")) return true;
  return /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?.*)?$/i.test(name) || /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?.*)?$/i.test(value);
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Invalid image file."));
    };
    image.src = objectUrl;
  });
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Image conversion failed."));
        return;
      }
      resolve(blob);
    }, "image/jpeg", quality);
  });
}

async function compressImageToLimit(file, maxBytes) {
  if ((file?.size || 0) <= maxBytes && String(file?.type || "").startsWith("image/")) {
    return file;
  }

  const image = await loadImage(file);
  let scale = Math.min(1, Math.sqrt(maxBytes / Math.max(file.size, 1)) * 1.35);

  for (let scaleStep = 0; scaleStep < 8; scaleStep += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(120, Math.round((image.naturalWidth || image.width || 1) * scale));
    canvas.height = Math.max(120, Math.round((image.naturalHeight || image.height || 1) * scale));
    const context = canvas.getContext("2d");
    if (!context) break;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (let quality = 0.86; quality >= 0.18; quality -= 0.08) {
      const blob = await canvasToBlob(canvas, Number(quality.toFixed(2)));
      if (blob.size <= maxBytes) {
        return new File([blob], renameWithExtension(file.name, "jpg"), { type: "image/jpeg" });
      }
    }

    scale *= 0.76;
  }

  throw new Error("Image could not be compressed near 25KB.");
}

function buildCounts(items) {
  return items.reduce(
    (acc, item) => {
      acc.all += 1;
      if (item.type === "vip") acc.vip += 1;
      else acc.general += 1;
      if (item.status === "paused" || item.status === "inactive") acc.paused += 1;
      else acc.active += 1;
      return acc;
    },
    { all: 0, active: 0, paused: 0, general: 0, vip: 0 }
  );
}

function getStatusTone(status) {
  return String(status || "").toLowerCase() === "active" ? "active" : "paused";
}

export default function AchievementsWorkspace({ trustId: providedTrustId = "" }) {
  const location = useLocation();
  const navigate = useNavigate();
  const trustId = useMemo(() => String(providedTrustId || getTrustIdFromLocation(location)).trim(), [location, providedTrustId]);
  const userId = useMemo(() => getUserId(), []);
  const isCreateRoute = location.pathname === "/achievements/create_achievement";
  const isEditRoute = location.pathname === "/achievements/edit_details";
  const isFormRoute = isCreateRoute || isEditRoute;
  const routeEditAchievementId = new URLSearchParams(location.search).get("id") || "";
  const selectedAchievementId = String(location.state?.selectedAchievementId || "").trim();
  const [achievements, setAchievements] = useState([]);
  const [summaryAchievements, setSummaryAchievements] = useState([]);
  const [selectedAchievement, setSelectedAchievement] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("date_latest");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const summaryCacheKey = `achievements:summary:${trustId}:${userId}`;
  const listCacheKey = `achievements:list:${trustId}:${userId}:${deferredSearch}:${sortBy}:${statusFilter}`;
  const cachedSummaryList = useMemo(() => peekCachedQuery(summaryCacheKey), [summaryCacheKey]);
  const cachedFilteredList = useMemo(() => peekCachedQuery(listCacheKey), [listCacheKey]);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(() => !cachedFilteredList);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [permissions, setPermissions] = useState(() => cachedFilteredList?.permissions || DEFAULT_PERMISSIONS);
  const [form, setForm] = useState(initialForm);
  const [editingAchievementId, setEditingAchievementId] = useState("");
  const [isDragActive, setIsDragActive] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState("");
  const [previewImage, setPreviewImage] = useState(null);
  const [previewAchievement, setPreviewAchievement] = useState(null);
  const [isMobileLayout, setIsMobileLayout] = useState(() => window.innerWidth <= 720);
  const [mobileStep, setMobileStep] = useState(1);
  const [mobileGateOpen, setMobileGateOpen] = useState(true);
  const [mobileDraftStatus, setMobileDraftStatus] = useState("");

  const persistSummaryList = (nextAchievements, nextPermissions = permissions) => {
    primeCachedQuery(
      summaryCacheKey,
      {
        data: nextAchievements,
        permissions: nextPermissions
      },
      ACHIEVEMENTS_CACHE_TTL_MS
    );
  };

  const persistFilteredList = (nextAchievements, nextPermissions = permissions) => {
    primeCachedQuery(
      listCacheKey,
      {
        data: nextAchievements,
        permissions: nextPermissions
      },
      ACHIEVEMENTS_CACHE_TTL_MS
    );
  };

  useEffect(() => {
    const handleResize = () => setIsMobileLayout(window.innerWidth <= 720);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!isMobileLayout || !selectedAchievementId || isFormRoute) return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [selectedAchievementId, isFormRoute, isMobileLayout]);

  useEffect(() => {
    if (!isMobileLayout) {
      setMobileGateOpen(false);
      return;
    }
    setMobileGateOpen(true);
    setMobileStep(1);
    setMobileDraftStatus("");
  }, [isMobileLayout]);

  useEffect(() => {
    if (!isMobileLayout || isFormRoute) return;
    if (selectedAchievementId) {
      setMobileGateOpen(false);
    }
  }, [selectedAchievementId, isFormRoute, isMobileLayout]);

  useEffect(() => {
    if (!trustId) {
      navigate("/dashboard", { replace: true });
    }
  }, [navigate, trustId]);

  const routeState = useMemo(() => ({ trustId }), [trustId]);

  const loadAchievements = async () => {
    if (!trustId) return;

    try {
      if (!cachedFilteredList) {
        setLoading(true);
      }
      setError("");
      const summaryPayload = await fetchAchievementsByTrust({
        trustId,
        userId,
        search: "",
        sortBy: "date_latest",
        status: "all",
        type: "all",
        bypassCache: true
      });

      const nextSummaryAchievements = summaryPayload.data || [];
      setSummaryAchievements(nextSummaryAchievements);
      persistSummaryList(nextSummaryAchievements, summaryPayload.permissions || DEFAULT_PERMISSIONS);

      const payload = await fetchAchievementsByTrust({
        trustId,
        userId,
        search: deferredSearch,
        sortBy,
        status: statusFilter,
        type: "all"
      });

      const nextAchievements = payload.data || [];
      setAchievements(nextAchievements);
      setPermissions(payload.permissions || DEFAULT_PERMISSIONS);
      persistFilteredList(nextAchievements, payload.permissions || DEFAULT_PERMISSIONS);
    } catch (err) {
      setError(err.message || "Failed to load achievements");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (cachedSummaryList?.data) {
      setSummaryAchievements(cachedSummaryList.data || []);
    }
    if (cachedFilteredList?.data) {
      setAchievements(cachedFilteredList.data || []);
      setPermissions(cachedFilteredList.permissions || DEFAULT_PERMISSIONS);
    }
    loadAchievements();
  }, [cachedFilteredList, cachedSummaryList, deferredSearch, sortBy, statusFilter, trustId, userId]);

  const counts = useMemo(() => buildCounts(summaryAchievements), [summaryAchievements]);
  const totalSizeKb = useMemo(
    () => summaryAchievements.reduce((sum, item) => sum + (Number(item?.size) || 0), 0),
    [summaryAchievements]
  );
  const showMobileWizard = isMobileLayout && !isFormRoute && mobileGateOpen;
  const showMobileListScreen = isMobileLayout && !isFormRoute && !mobileGateOpen && !selectedAchievementId;
  const totalPages = Math.max(1, Math.ceil(achievements.length / ITEMS_PER_PAGE));
  const paginatedAchievements = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return achievements.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [currentPage, achievements]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, sortBy, statusFilter]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useEffect(() => {
    if (!isFormRoute || !trustId || permissions.can_add) return;
    navigate("/achievements", { replace: true, state: routeState });
  }, [isFormRoute, navigate, permissions.can_add, routeState, trustId]);

  useEffect(() => {
    if (!isEditRoute || !trustId || permissions.can_edit) return;
    navigate("/achievements", { replace: true, state: routeState });
  }, [isEditRoute, navigate, permissions.can_edit, routeState, trustId]);

  useEffect(() => {
    if (isFormRoute || loading) return;

    const fromList = achievements.find((item) => item.id === selectedAchievementId);
    if (fromList) {
      setSelectedAchievement(fromList);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    if (selectedAchievementId) {
      setSelectedAchievement(null);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    if (!selectedAchievementId && achievements[0]?.id) {
      setSelectedAchievement(achievements[0]);
      return;
    }

    setSelectedAchievement(null);
    setDetailError("");
    setDetailLoading(false);
  }, [achievements, selectedAchievementId, isFormRoute, isMobileLayout, loading, trustId, userId]);

  useEffect(() => {
    if (!isFormRoute) return;

    if (isCreateRoute) {
      setForm(initialForm);
      setEditingAchievementId("");
      setError("");
      return;
    }

    const targetId = routeEditAchievementId || selectedAchievementId || selectedAchievement?.id || "";
    const achievement = achievements.find((item) => item.id === targetId) || selectedAchievement;
    if (!achievement) return;

    setForm({
      name: achievement.name || "",
      description: achievement.description || "",
      type: achievement.type || "general",
      status: achievement.status || "active",
      attachments: (achievement.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean)
    });
    setEditingAchievementId(achievement.id);
    setError("");
  }, [achievements, selectedAchievementId, isCreateRoute, isFormRoute, routeEditAchievementId, selectedAchievement]);

  const appendFiles = async (files) => {
    const selectedFiles = Array.from(files || []);
    if (!selectedFiles.length) return;

    const remainingSlots = MAX_ATTACHMENTS - form.attachments.length;
    if (remainingSlots <= 0) {
      setError(`You can upload up to ${MAX_ATTACHMENTS} images.`);
      return;
    }

    try {
      const parsed = [];
      for (const file of selectedFiles.slice(0, remainingSlots)) {
        if (!String(file.type || "").startsWith("image/")) {
          throw new Error("Only image files are allowed.");
        }
        const compressedFile = await compressImageToLimit(file, MAX_IMAGE_BYTES);
        parsed.push(await readFileAsDataUrl(compressedFile));
      }

      setForm((prev) => ({ ...prev, attachments: [...prev.attachments, ...parsed] }));
      setError("");
    } catch (err) {
      setError(err.message || "Unable to process selected image.");
    }
  };

  const removeAttachment = (index) => {
    setForm((prev) => ({ ...prev, attachments: prev.attachments.filter((_, itemIndex) => itemIndex !== index) }));
  };

  const closeForm = () => {
    if (saving) return;
    setForm(initialForm);
    setEditingAchievementId("");
    setError("");
    navigate("/achievements", { state: routeState });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setError("Achievement name is required.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      const payload = {
        trustId,
        userId,
        name,
        description: form.description,
        type: form.type,
        status: form.status,
        attachments: form.attachments.map((item) => serializeAttachmentItem(item)).filter(Boolean)
      };

      const saved = editingAchievementId
        ? await updateAchievementEntry(editingAchievementId, payload)
        : await createAchievementEntry(payload);

      void loadAchievements().catch((refreshErr) => {
        console.warn("Achievement list refresh skipped after save:", refreshErr);
      });
      setForm(initialForm);
      setEditingAchievementId("");
      navigate("/achievements", { state: { ...routeState, selectedAchievementId: saved.id } });
    } catch (err) {
      setError(err.message || "Failed to save achievement.");
    } finally {
      setSaving(false);
    }
  };

  const startEditAchievement = (achievement) => {
    if (!permissions.can_edit || !achievement?.id) return;
    setOpenActionMenuId("");
    navigate(`/achievements/edit_details?id=${achievement.id}`, { state: routeState });
  };

  const handleToggleStatus = async () => {
    if (!permissions.can_edit) return;
    if (!selectedAchievement?.id) return;
    const nextStatus = String(selectedAchievement.status || "").toLowerCase() === "active" ? "paused" : "active";

    try {
      setError("");
      setOpenActionMenuId("");
      const updated = await updateAchievementStatusEntry(selectedAchievement.id, { trustId, userId, status: nextStatus });
      setSelectedAchievement(updated);
      await loadAchievements();
    } catch (err) {
      setError(err.message || "Failed to update achievement status.");
    }
  };

  const handleDeleteAchievement = async () => {
    if (!permissions.can_delete) return;
    if (!selectedAchievement?.id) return;
    const shouldDelete = window.confirm(`Delete "${selectedAchievement.name}"?`);
    if (!shouldDelete) return;

    try {
      setError("");
      setOpenActionMenuId("");
      await deleteAchievementEntry(selectedAchievement.id, { trustId, userId });
      await loadAchievements();
      navigate("/achievements", { state: routeState });
    } catch (err) {
      setError(err.message || "Failed to delete achievement.");
    }
  };

  const parsedAttachments = useMemo(
    () => (selectedAchievement?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [selectedAchievement]
  );
  const previewAttachments = useMemo(
    () => (previewAchievement?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [previewAchievement]
  );
  const previewImageAttachments = useMemo(
    () => previewAttachments.filter((item) => Boolean(item?.isImage || item?.isDataUrl || String(item?.mimeType || "").startsWith("image/"))),
    [previewAttachments]
  );
  const selectedAchievementTotalSizeKb = Number(selectedAchievement?.size) || 0;
  const showMobileDetailScreen = isMobileLayout && !isFormRoute && Boolean(selectedAchievementId);
  const showMobilePreviewScreen = isMobileLayout && Boolean(previewAchievement);
  const showListPane = !showMobileDetailScreen;
  const showDetailPane = (!isMobileLayout || showMobileDetailScreen) && !previewAchievement;

  if (!trustId) return null;

  return (
    <section className="noticeboard-workspace facilities-workspace">
      {isFormRoute ? (
        <section className="noticeboard-create-panel">
          <div className="noticeboard-create-top">
            <div className="noticeboard-modal-head">
              <h3>{editingAchievementId ? "Update Achievement" : "Create Achievement"}</h3>
              <p>{editingAchievementId ? "Update achievement details for this trust." : "Add a new achievement for this trust."}</p>
            </div>
            <button type="button" className="noticeboard-close-inline" onClick={closeForm}>
              <X size={18} />
            </button>
          </div>

          <form className="noticeboard-inline-form" onSubmit={handleSubmit}>
            <section className="noticeboard-form-section">
              <h4>BASIC INFO</h4>
              <div className="noticeboard-form-grid">
                <label className="noticeboard-name-field">
                  <span>Name *</span>
                  <input type="text" placeholder="Enter achievement name" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} />
                </label>

                <div className="noticeboard-type-field">
                  <span>Type</span>
                  <input type="text" value="vip" readOnly />
                </div>

                <label>
                  <span>Status</span>
                  <input type="text" value="active" readOnly />
                </label>
              </div>
            </section>

            <section className="noticeboard-form-section">
              <h4>DESCRIPTION</h4>
              <label>
                <span>Description</span>
                <textarea rows={5} placeholder="Enter achievement description" value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
              </label>
            </section>

            <section className="noticeboard-form-section">
              <h4>ATTACHMENTS</h4>
              <div className="noticeboard-attachment-help">
                <span>Upload attachments</span>
                <p>Only images allowed. Max 3 images. Images above 100KB auto-compress to 100KB.</p>
              </div>
              <label
                className={isDragActive ? "noticeboard-dropzone drag-active" : "noticeboard-dropzone"}
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragActive(true);
                }}
                onDragLeave={() => setIsDragActive(false)}
                onDrop={async (event) => {
                  event.preventDefault();
                  setIsDragActive(false);
                  await appendFiles(event.dataTransfer?.files);
                }}
              >
                <UploadCloud size={18} />
                <strong>Drag & drop files here</strong>
                <span>or click to choose JPG, JPEG, PNG or WEBP images</span>
                <input type="file" accept=".jpg,.jpeg,.png,.webp,.jfif" multiple onChange={async (event) => {
                  await appendFiles(event.target.files);
                  event.target.value = "";
                }} hidden />
              </label>
            </section>

            {form.attachments.length > 0 ? (
              <div className="noticeboard-picked-attachments">
                <div className="noticeboard-form-attachment-list">
                  {form.attachments.map((item, index) => (
                    <div key={`${item.name}-${index}`} className="noticeboard-form-attachment-item">
                      <div className="noticeboard-form-attachment-media">
                        {item.previewUrl ? <img src={item.previewUrl} alt={item.name} className="noticeboard-form-attachment-thumb" /> : null}
                      </div>
                      <div className="noticeboard-form-attachment-copy">
                        <strong title={item.name}>{item.name}</strong>
                        <span>{item.sizeKb ? formatAttachmentSize(item.sizeKb) : "Image attachment"}</span>
                      </div>
                      <button type="button" className="noticeboard-form-attachment-remove" onClick={() => removeAttachment(index)}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {error ? <p className="noticeboard-error">{error}</p> : null}

            <div className="noticeboard-modal-actions">
              <button type="button" className="noticeboard-soft-btn" onClick={closeForm}>Cancel</button>
              <button type="submit" className="noticeboard-submit-btn" disabled={saving}>
                {saving ? "Saving..." : editingAchievementId ? "Update Achievement" : "Save Achievement"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {!isFormRoute ? (
        <div>
          {!loading && showMobileWizard ? (
            <section className="noticeboard-mobile-flow">
          <div className="noticeboard-mobile-flow-head">
            <h3>Achievements</h3>
            <p>Manage achievement records from your trust database.</p>
          </div>
          <button type="button" className="noticeboard-add-btn facilities-add-btn" onClick={() => navigate("/achievements/create_achievement", { state: routeState })} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for achievements" : ""}>
            <span>Add Achievement</span>
          </button>
          <div className="noticeboard-mobile-stepper" aria-hidden="true">
            <span className={mobileStep >= 1 ? "active" : ""}>1</span>
          </div>
          {mobileStep === 1 ? (
            <>
              <div className="noticeboard-mobile-section">
                <h4>Select Status</h4>
                <p>Choose one status to continue.</p>
              </div>
              <button type="button" className={mobileDraftStatus === "all" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftStatus("all")}><span>All</span><b>{counts.all}</b></button>
              <button type="button" className={mobileDraftStatus === "active" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftStatus("active")}><span>Active</span><b>{counts.active}</b></button>
              <button type="button" className={mobileDraftStatus === "paused" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftStatus("paused")}><span>Paused</span><b>{counts.paused}</b></button>
              <button type="button" className="noticeboard-add-btn" disabled={!mobileDraftStatus} onClick={() => {
                if (!mobileDraftStatus) return;
                setStatusFilter(mobileDraftStatus);
                setMobileGateOpen(false);
              }}>View Achievements</button>
            </>
          ) : null}
        </section>
      ) : null}

      {showMobileListScreen ? (
        <div className="noticeboard-layout">
          <aside className="noticeboard-sidebar">
            <div className="noticeboard-sidebar-top">
              <div className="noticeboard-selected-filters noticeboard-selected-filters-inline">
                <strong>Selected Filters</strong>
                <button type="button" className="noticeboard-reset-link" onClick={() => {
                  setStatusFilter("all");
                  setSearch("");
                  setMobileGateOpen(true);
                  setMobileStep(1);
                  setMobileDraftStatus("");
                  navigate("/achievements", { replace: true, state: routeState });
                }}>
                  Reset
                </button>
              </div>
              <div className="noticeboard-active-path">
                <span className="ev-filter-chip">{statusFilter === "all" ? "All" : "Active"}</span>
                <span className="ev-filter-chip">{statusFilter === "paused" ? "Paused" : "Active"}</span>
              </div>
              <label className="noticeboard-search-box">
                <Search size={16} />
                <input type="search" placeholder="Search achievement..." value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              <div className="noticeboard-sort-row facilities-sort-row">
                <span>Sort By</span>
                <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                  <option value="date_latest">Newest</option>
                  <option value="name">Name A-Z</option>
                  <option value="date_oldest">Oldest</option>
                </select>
              </div>
            </div>

            <div className="noticeboard-list facilities-list">
              {loading ? <div className="noticeboard-empty">Loading achievements...</div> : null}
              {!loading && error ? <div className="noticeboard-error">{error}</div> : null}
              {!loading && !error && achievements.length === 0 ? <div className="noticeboard-empty">No achievements found for this trust.</div> : null}
              {!loading && !error
                ? paginatedAchievements.map((achievement) => (
                    <button
                      key={achievement.id}
                      type="button"
                      className={selectedAchievement?.id === achievement.id ? "noticeboard-list-card facilities-list-card active" : "noticeboard-list-card facilities-list-card"}
                      onClick={() => navigate("/achievements", { state: { ...routeState, selectedAchievementId: achievement.id } })}
                    >
                      <div className="noticeboard-list-icon facilities-list-icon">{String(achievement.name || "A").slice(0, 1).toUpperCase()}</div>
                      <div className="noticeboard-list-copy">
                        <strong>{achievement.name}</strong>
                        <span>{formatDate(achievement.created_at)}</span>
                      </div>
                    </button>
                  ))
                : null}
              {!loading && !error && achievements.length > 0 ? (
                <div className="noticeboard-pagination">
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                    Prev
                  </button>
                  <span>Page {currentPage} / {totalPages}</span>
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>
                    Next
                  </button>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}

      {showMobileDetailScreen ? (
        <div className="noticeboard-detail-pane facilities-detail-pane achievements-mobile-detail">
          <button type="button" className="noticeboard-mobile-back" onClick={() => navigate("/achievements", { state: routeState })}>
            <ArrowLeft size={16} />
            <span>Back to achievements</span>
          </button>
          {detailLoading ? <div className="noticeboard-empty noticeboard-detail-card">Loading achievement details...</div> : null}
          {!detailLoading && detailError ? <div className="noticeboard-empty noticeboard-detail-card">{detailError}</div> : null}
          {!detailLoading && !detailError && !selectedAchievement ? <div className="noticeboard-empty noticeboard-detail-card">Select an achievement to view details.</div> : null}
          {selectedAchievement ? (
            <article className="noticeboard-detail-card noticeboard-unified-card facilities-detail-stack facilities-unified-card">
              <div className="noticeboard-hero-card facilities-hero-card facilities-unified-hero">
                <div className="noticeboard-hero-avatar facilities-hero-avatar">{String(selectedAchievement.name || "A").slice(0, 1).toUpperCase()}</div>
                <div className="noticeboard-hero-copy facilities-hero-copy">
                  <h3>{selectedAchievement.name}</h3>
                  <div className="noticeboard-hero-actions">
                    <span className={`noticeboard-status-pill ${getStatusTone(selectedAchievement.status)}`}>{selectedAchievement.status}</span>
                    <button type="button" className="noticeboard-view-btn facilities-view-btn" onClick={() => setPreviewAchievement(selectedAchievement)}>View Details</button>
                    <div className="noticeboard-card-menu facilities-card-menu">
                      <button type="button" className="noticeboard-pencil-btn facilities-pencil-btn" onClick={() => setOpenActionMenuId((value) => (value === selectedAchievement.id ? "" : selectedAchievement.id))} disabled={!permissions.can_edit && !permissions.can_delete} aria-label="Open achievement actions">
                        <Pencil size={14} />
                      </button>
                      {openActionMenuId === selectedAchievement.id ? (
                        <div className="noticeboard-action-menu">
                          <button type="button" onClick={() => startEditAchievement(selectedAchievement)} disabled={!permissions.can_edit}>Edit Details</button>
                          <button type="button" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                            {selectedAchievement.status === "active" ? "Set Paused" : "Set Active"}
                          </button>
                          <button type="button" className="danger" onClick={handleDeleteAchievement} disabled={!permissions.can_delete}>Delete</button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
              <h4 className="noticeboard-section-title">Achievement Details</h4>
              <div className="noticeboard-detail-grid noticeboard-attachment-summary-grid">
                <div className="noticeboard-detail-box">
                  <span>Name</span>
                  <strong>{selectedAchievement.name}</strong>
                </div>
                <div className="noticeboard-detail-box">
                  <span>Status</span>
                  <strong>{selectedAchievement.status}</strong>
                </div>
                <div className="noticeboard-detail-box">
                  <span>Type</span>
                  <strong>{selectedAchievement.type}</strong>
                </div>
                <div className="noticeboard-detail-box">
                  <span>Created Date</span>
                  <strong>{formatDate(selectedAchievement.created_at)}</strong>
                </div>
                <div className="noticeboard-detail-box noticeboard-wide-box">
                  <span>Description</span>
                  <p>{selectedAchievement.description || "No description added."}</p>
                </div>
              </div>
              <h4 className="noticeboard-section-title">Attachment Summary</h4>
              <div className="noticeboard-detail-grid noticeboard-attachment-summary-grid">
                <div className="noticeboard-detail-box">
                  <span>Total Attachments</span>
                  <strong>{parsedAttachments.length}</strong>
                </div>
                <div className="noticeboard-detail-box">
                  <span>Total Size</span>
                  <strong>{formatAttachmentSize(selectedAchievementTotalSizeKb) || "0 KB"}</strong>
                </div>
                {parsedAttachments.filter(isImageAttachment).length > 0 ? (
                  <div className="noticeboard-detail-box noticeboard-wide-box">
                    <span>Image Preview</span>
                    <div className="noticeboard-attachment-preview-grid facilities-preview-grid">
                      {parsedAttachments.filter(isImageAttachment).map((item, index) => (
                        <button
                          key={`${item.url || item.value}-${index}`}
                          type="button"
                          className="noticeboard-attachment-preview-card facilities-preview-card"
                          onClick={() => setPreviewImage({ src: item.previewUrl || item.url || item.value, alt: item.name })}
                          >
                          <img src={item.previewUrl || item.url || item.value} alt={item.name} className="noticeboard-attachment-preview-image facilities-preview-image" />
                          <div className="noticeboard-attachment-meta">
                            <strong>{item.name}</strong>
                            <span>{item.sizeKb ? formatAttachmentSize(item.sizeKb) : "Image attachment"}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="noticeboard-detail-box noticeboard-wide-box">
                    <span>Image Preview</span>
                    <p className="noticeboard-muted">No attachments added yet.</p>
                  </div>
                )}
              </div>
            </article>
          ) : null}
        </div>
      ) : null}

      <div className="noticeboard-layout facilities-layout achievements-layout" style={{ display: isMobileLayout ? "none" : "grid" }}>
          {showListPane ? (
          <aside className="noticeboard-sidebar facilities-sidebar">
            <div className="noticeboard-sidebar-top facilities-sidebar-top">
              <div className="facilities-sidebar-head">
                <h3>All Achievements</h3>
                <span className="noticeboard-count-badge facilities-count-badge">{counts.all}</span>
              </div>
              <div className="facilities-sidebar-total-size">
                <span>Total Size</span>
                <strong>{formatAttachmentSize(totalSizeKb) || "0 KB"}</strong>
              </div>
              <div className="noticeboard-meta-grid facilities-filter-grid facilities-status-grid">
                <button type="button" className={statusFilter === "all" ? "facilities-filter-chip is-green is-active" : "facilities-filter-chip"} onClick={() => setStatusFilter("all")}>
                  All <strong>{counts.all}</strong>
                </button>
                <button type="button" className={statusFilter === "active" ? "facilities-filter-chip is-blue is-active" : "facilities-filter-chip"} onClick={() => setStatusFilter("active")}>
                  Active <strong>{counts.active}</strong>
                </button>
                <button type="button" className={statusFilter === "paused" ? "facilities-filter-chip is-slate is-active" : "facilities-filter-chip"} onClick={() => setStatusFilter("paused")}>
                  Paused <strong>{counts.paused}</strong>
                </button>
              </div>
              <button type="button" className="noticeboard-add-btn facilities-add-btn" onClick={() => navigate("/achievements/create_achievement", { state: routeState })} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for achievements" : ""}>
                <span>Add Achievement</span>
              </button>
              <div className="noticeboard-sort-row facilities-sort-row">
                <span>Sort By</span>
                <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                  <option value="date_latest">Newest</option>
                  <option value="name">Name A-Z</option>
                  <option value="date_oldest">Oldest</option>
                </select>
              </div>
            </div>

            <div className="noticeboard-list facilities-list">
              {loading ? <div className="noticeboard-empty">Loading achievements...</div> : null}
              {!loading && error ? <div className="noticeboard-error">{error}</div> : null}
              {!loading && !error && achievements.length === 0 ? <div className="noticeboard-empty">No achievements found for this trust.</div> : null}
              {!loading && !error
                ? paginatedAchievements.map((achievement) => (
                    <button
                      key={achievement.id}
                      type="button"
                      className={selectedAchievement?.id === achievement.id ? "noticeboard-list-card facilities-list-card active" : "noticeboard-list-card facilities-list-card"}
                      onClick={() => navigate("/achievements", { state: { ...routeState, selectedAchievementId: achievement.id } })}
                    >
                      <div className="noticeboard-list-icon facilities-list-icon">{String(achievement.name || "A").slice(0, 1).toUpperCase()}</div>
                      <div className="noticeboard-list-copy">
                        <strong>{achievement.name}</strong>
                        <span>{formatDate(achievement.created_at)}</span>
                      </div>
                    </button>
                  ))
                : null}
              {!loading && !error && achievements.length > 0 ? (
                <div className="noticeboard-pagination">
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                    Prev
                  </button>
                  <span>Page {currentPage} / {totalPages}</span>
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>
                    Next
                  </button>
                </div>
              ) : null}
            </div>
          </aside>
        ) : null}

          {showDetailPane ? (
          <div className="noticeboard-detail-pane facilities-detail-pane">
            {showMobileDetailScreen ? (
              <button type="button" className="noticeboard-mobile-back" onClick={() => navigate("/achievements", { state: routeState })}>
                <ArrowLeft size={16} />
                <span>Back to achievements</span>
              </button>
            ) : null}
            {detailLoading ? <div className="noticeboard-empty noticeboard-detail-card">Loading achievement details...</div> : null}
            {!detailLoading && detailError ? <div className="noticeboard-empty noticeboard-detail-card">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedAchievement ? <div className="noticeboard-empty noticeboard-detail-card">Select an achievement to view details.</div> : null}
            {selectedAchievement ? (
              <article className="noticeboard-detail-card noticeboard-unified-card facilities-detail-stack facilities-unified-card">
                <div className="noticeboard-hero-card facilities-hero-card facilities-unified-hero">
                  <div className="noticeboard-hero-avatar facilities-hero-avatar">{String(selectedAchievement.name || "A").slice(0, 1).toUpperCase()}</div>
                  <div className="noticeboard-hero-copy facilities-hero-copy">
                    <h3>{selectedAchievement.name}</h3>
                    <div className="noticeboard-hero-actions">
                      <span className={`noticeboard-status-pill ${getStatusTone(selectedAchievement.status)}`}>{selectedAchievement.status}</span>
                      <button type="button" className="noticeboard-view-btn facilities-view-btn" onClick={() => setPreviewAchievement(selectedAchievement)}>View Details</button>
                    </div>
                  </div>
                  <div className="noticeboard-card-menu facilities-card-menu">
                    <button type="button" className="noticeboard-pencil-btn facilities-pencil-btn" onClick={() => setOpenActionMenuId((value) => (value === selectedAchievement.id ? "" : selectedAchievement.id))} disabled={!permissions.can_edit && !permissions.can_delete}>
                      <Pencil size={14} />
                    </button>
                    {openActionMenuId === selectedAchievement.id ? (
                      <div className="noticeboard-action-menu">
                        <button type="button" onClick={() => startEditAchievement(selectedAchievement)} disabled={!permissions.can_edit}>Edit Details</button>
                        <button type="button" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                          {selectedAchievement.status === "active" ? "Set Paused" : "Set Active"}
                        </button>
                        <button type="button" className="danger" onClick={handleDeleteAchievement} disabled={!permissions.can_delete}>Delete</button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <h4 className="noticeboard-section-title">Achievement Details</h4>
                <div className="noticeboard-detail-grid noticeboard-attachment-summary-grid">
                  <div className="noticeboard-detail-box">
                    <span>Name</span>
                    <strong>{selectedAchievement.name}</strong>
                  </div>
                  <div className="noticeboard-detail-box">
                    <span>Status</span>
                    <strong>{selectedAchievement.status}</strong>
                  </div>
                  <div className="noticeboard-detail-box">
                    <span>Type</span>
                    <strong>{selectedAchievement.type}</strong>
                  </div>
                  <div className="noticeboard-detail-box">
                    <span>Created Date</span>
                    <strong>{formatDate(selectedAchievement.created_at)}</strong>
                  </div>
                  <div className="noticeboard-detail-box noticeboard-wide-box">
                    <span>Description</span>
                    <p>{selectedAchievement.description || "No description added."}</p>
                  </div>
                </div>
                <h4 className="noticeboard-section-title">Attachment Summary</h4>
              <div className="noticeboard-detail-grid noticeboard-attachment-summary-grid">
                  <div className="noticeboard-detail-box">
                    <span>Total Attachments</span>
                    <strong>{parsedAttachments.length}</strong>
                  </div>
                  <div className="noticeboard-detail-box">
                    <span>Total Size</span>
                    <strong>{formatAttachmentSize(selectedAchievementTotalSizeKb) || "0 KB"}</strong>
                  </div>
                  {parsedAttachments.filter(isImageAttachment).length > 0 ? (
                    <div className="noticeboard-detail-box noticeboard-wide-box">
                      <span>Image Preview</span>
                      <div className="noticeboard-attachment-preview-grid facilities-preview-grid">
                        {parsedAttachments.filter(isImageAttachment).map((item, index) => (
                          <button
                            key={`${item.url || item.value}-${index}`}
                            type="button"
                            className="noticeboard-attachment-preview-card facilities-preview-card"
                            onClick={() => setPreviewImage({ src: item.previewUrl || item.url || item.value, alt: item.name })}
                          >
                            <img src={item.previewUrl || item.url || item.value} alt={item.name} className="noticeboard-attachment-preview-image facilities-preview-image" />
                            <div className="noticeboard-attachment-meta"><strong>{item.name}</strong></div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="noticeboard-detail-box noticeboard-wide-box">
                      <span>Image Preview</span>
                      <p className="noticeboard-muted">No attachments added yet.</p>
                    </div>
                  )}
                </div>
              </article>
            ) : null}
          </div>
        ) : null}

      {previewImage ? (
        <div className="noticeboard-image-preview-modal" onClick={() => setPreviewImage(null)}>
          <article className="noticeboard-image-preview-card" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Image preview">
            <button type="button" className="noticeboard-image-preview-close" onClick={() => setPreviewImage(null)} aria-label="Close image preview">
              <X size={16} />
            </button>
            <div className="noticeboard-image-preview-head">
              <strong>{previewImage.alt || "Image Preview"}</strong>
            </div>
            <div className="noticeboard-image-preview-body">
              <img src={previewImage.src} alt={previewImage.alt || "Achievement attachment preview"} />
            </div>
          </article>
        </div>
      ) : null}

      {showMobilePreviewScreen ? renderPreviewPortal(
        <div className="achievements-mobile-preview-screen" role="dialog" aria-modal="true" aria-label="Achievement details preview">
          <button type="button" className="achievements-mobile-preview-close" onClick={() => setPreviewAchievement(null)} aria-label="Close preview">
            <X size={18} />
          </button>
          <article className="noticeboard-detail-card noticeboard-unified-card achievements-preview-card achievements-preview-inline-card">
            <div className="noticeboard-detail-modal-head">
              <div className="noticeboard-detail-modal-avatar">{String(previewAchievement.name || "A").slice(0, 1).toUpperCase()}</div>
              <div className="noticeboard-detail-modal-copy">
                <div className="noticeboard-hero-actions" style={{ marginTop: 0 }}>
                  <span className={`noticeboard-status-pill ${getStatusTone(previewAchievement.status)}`}>{previewAchievement.status}</span>
                  <span className="noticeboard-count-badge" style={{ minWidth: "auto", paddingInline: "12px" }}>{formatDate(previewAchievement.created_at)}</span>
                </div>
                <h3>{previewAchievement.name}</h3>
                <p>{previewAchievement.description || "No description added."}</p>
              </div>
            </div>

            <div className="noticeboard-detail-modal-grid">
              <div className="noticeboard-detail-modal-box">
                <span>Name</span>
                <strong>{previewAchievement.name}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Status</span>
                <strong>{previewAchievement.status}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Type</span>
                <strong>{previewAchievement.type}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Created</span>
                <strong>{formatDate(previewAchievement.created_at)}</strong>
              </div>
              <div className="noticeboard-detail-modal-box noticeboard-detail-modal-wide">
                <span>Description</span>
                <strong>{previewAchievement.description || "No description added."}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Total Attachments</span>
                <strong>{previewAttachments.length}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Total Size</span>
                <strong>{formatAttachmentSize(Number(previewAchievement?.size) || 0) || "0 KB"}</strong>
              </div>
              <div className="noticeboard-detail-modal-box noticeboard-detail-modal-wide">
                <span>Images</span>
                {previewImageAttachments.length > 0 ? (
                  <div className="noticeboard-detail-modal-images">
                    {previewImageAttachments.map((item, index) => (
                      <button
                        key={`${item.url || item.value}-${index}`}
                        type="button"
                        className="noticeboard-detail-modal-image-card"
                        onClick={() => setPreviewImage({ src: item.previewUrl || item.url || item.value, alt: item.name })}
                      >
                        <img src={item.previewUrl || item.url || item.value} alt={item.name} />
                        <small>
                          {item.name}
                          {item.sizeKb ? ` - ${formatAttachmentSize(item.sizeKb)}` : ""}
                        </small>
                      </button>
                    ))}
                  </div>
                ) : (
                  <strong>No attachments added yet.</strong>
                )}
              </div>
            </div>
          </article>
        </div>
      ) : previewAchievement ? renderPreviewPortal(
        <div className="ev-preview-backdrop achievements-preview-modal" style={{ zIndex: 20000 }} onClick={() => setPreviewAchievement(null)}>
          <article className="ev-preview-modal noticeboard-detail-modal-card achievements-preview-card" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Achievement details preview">
            <button type="button" className="ev-preview-close noticeboard-detail-modal-close" onClick={() => setPreviewAchievement(null)} aria-label="Close achievement preview">
              <X size={16} />
            </button>

            <div className="noticeboard-detail-modal-head">
              <div className="noticeboard-detail-modal-avatar">{String(previewAchievement.name || "A").slice(0, 1).toUpperCase()}</div>
              <div className="noticeboard-detail-modal-copy">
                <div className="noticeboard-hero-actions" style={{ marginTop: 0 }}>
                  <span className={`noticeboard-status-pill ${getStatusTone(previewAchievement.status)}`}>{previewAchievement.status}</span>
                  <span className="noticeboard-count-badge" style={{ minWidth: "auto", paddingInline: "12px" }}>{formatDate(previewAchievement.created_at)}</span>
                </div>
                <h3>{previewAchievement.name}</h3>
                <p>{previewAchievement.description || "No description added."}</p>
              </div>
            </div>

            <div className="noticeboard-detail-modal-grid">
              <div className="noticeboard-detail-modal-box">
                <span>Name</span>
                <strong>{previewAchievement.name}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Status</span>
                <strong>{previewAchievement.status}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Type</span>
                <strong>{previewAchievement.type}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Created</span>
                <strong>{formatDate(previewAchievement.created_at)}</strong>
              </div>
              <div className="noticeboard-detail-modal-box noticeboard-detail-modal-wide">
                <span>Description</span>
                <strong>{previewAchievement.description || "No description added."}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Total Attachments</span>
                <strong>{previewAttachments.length}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Total Size</span>
                <strong>{formatAttachmentSize(Number(previewAchievement?.size) || 0) || "0 KB"}</strong>
              </div>
              <div className="noticeboard-detail-modal-box noticeboard-detail-modal-wide">
                <span>Images</span>
                {previewImageAttachments.length > 0 ? (
                  <div className="noticeboard-detail-modal-images">
                    {previewImageAttachments.map((item, index) => (
                      <button
                        key={`${item.url || item.value}-${index}`}
                        type="button"
                        className="noticeboard-detail-modal-image-card"
                        onClick={() => setPreviewImage({ src: item.previewUrl || item.url || item.value, alt: item.name })}
                      >
                        <img src={item.previewUrl || item.url || item.value} alt={item.name} />
                        <small>
                          {item.name}
                          {item.sizeKb ? ` - ${formatAttachmentSize(item.sizeKb)}` : ""}
                        </small>
                      </button>
                    ))}
                  </div>
                ) : (
                  <strong>No attachments added yet.</strong>
                )}
              </div>
            </div>
          </article>
        </div>
      ) : null}
      </div>
      </div>
      ) : null}
    </section>
  );
}
