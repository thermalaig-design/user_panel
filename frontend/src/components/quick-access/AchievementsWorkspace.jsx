import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Download, FileText, Image as ImageIcon, Paperclip, Pencil, Plus, Search, Trash2, Trophy, Upload, UploadCloud, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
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
import "./NoticeboardDesktop.css";
import "./EventsForm.css";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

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

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    return String(JSON.parse(raw)?.id || "").trim();
  } catch {
    return "";
  }
}

// Falls back to the selected-trust in localStorage when the route was
// entered without navigation state — e.g. the sidebar's Achievements link
// navigates straight to "/achievements" with no state, unlike the Quick
// Access card which passes { trustId } explicitly. Without this fallback,
// trustId resolves empty and the "no trustId" effect below immediately
// redirects to the dashboard right after the page renders.
function getTrustIdFromLocation(location) {
  return String(location.state?.trustId || location.state?.trust?.id || getSelectedTrustId() || "").trim();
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

const ACHIEVEMENT_SORT_OPTIONS = [
  { value: "date_latest", label: "Newest" },
  { value: "name", label: "Name A\u2013Z" },
  { value: "date_oldest", label: "Oldest" }
];

function AchievementsSortSelect({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const esc = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const selected = ACHIEVEMENT_SORT_OPTIONS.find((option) => option.value === value) || ACHIEVEMENT_SORT_OPTIONS[0];

  return (
    <div ref={rootRef}>
      <button type="button" className="nb3-sort-btn" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}>
        <span>{selected.label}</span>
        <ChevronDown size={13} />
      </button>
      {open ? (
        <ul className="nb3-sort-panel" role="listbox">
          {ACHIEVEMENT_SORT_OPTIONS.map((option) => (
            <li key={option.value}>
              <button
                type="button"
                role="option"
                aria-selected={option.value === value}
                className={option.value === value ? "active" : ""}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                {option.label}
                {option.value === value ? <Check size={13} /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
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
  const showMobileListScreen = isMobileLayout && !isFormRoute && !selectedAchievementId;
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

  const themeColor = useLoaderColor();
  const ac3BtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const totalSizeLabel = formatAttachmentSize(totalSizeKb) || "0 KB";
  const selectedAchievementPaused = selectedAchievement ? getStatusTone(selectedAchievement.status) === "paused" : false;
  const canSaveAchievement = Boolean(form.name.trim()) && !saving;

  if (!trustId) return null;

  return (
    <section className="noticeboard-workspace facilities-workspace">
      {isFormRoute ? (
        <section className="ev2-page">
          <form className="ev2-card" onSubmit={handleSubmit}>
            <div className="ev2-body">
              <div className="ev2-head">
                <span className="ev2-head-icon" aria-hidden="true">
                  <Trophy size={18} />
                </span>
                <div className="ev2-head-copy">
                  <h3>{editingAchievementId ? "Edit achievement" : "Add an achievement"}</h3>
                  <p>Members will see it in the app.</p>
                </div>
                <button type="submit" className="ev2-save" style={ac3BtnStyle && canSaveAchievement ? ac3BtnStyle : undefined} disabled={!canSaveAchievement}>
                  {saving ? (
                    "Saving..."
                  ) : (
                    <>
                      <span className="ev2-save-full">{editingAchievementId ? "Save changes" : "Save achievement"}</span>
                      <span className="ev2-save-short">Save</span>
                    </>
                  )}
                </button>
              </div>

              <label className="ev2-field">
                <span>
                  Achievement name <b>*</b>
                </span>
                <input type="text" placeholder="e.g. Best community award" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} />
              </label>

              <label className="ev2-field">
                <span>
                  Description <i>(optional)</i>
                </span>
                <textarea rows={4} placeholder="What should members know about this achievement?" value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
              </label>

              <div className="ev2-attach">
                <div className="ev2-attach-head">
                  <span>
                    Attachments <i>(optional)</i>
                  </span>
                  <em>
                    {form.attachments.length} of {MAX_ATTACHMENTS} photos
                  </em>
                </div>
                <label
                  className={isDragActive ? "ev2-drop drag" : "ev2-drop"}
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
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,.jfif"
                    multiple
                    hidden
                    onChange={async (event) => {
                      await appendFiles(event.target.files);
                      event.target.value = "";
                    }}
                  />
                  <span className="ev2-drop-icon" aria-hidden="true">
                    <Upload size={16} />
                  </span>
                  <strong>
                    Drag files here or <u>choose files</u>
                  </strong>
                  <small>
                    <em>Photos</em> only (JPG, PNG or WEBP)
                  </small>
                </label>

                {form.attachments.length > 0 ? (
                  <div className="ev2-files">
                    {form.attachments.map((item, index) => (
                      <div key={`${item.name}-${index}`} className="ev2-file">
                        <span className="ev2-file-media">{item.previewUrl ? <img src={item.previewUrl} alt="" /> : null}</span>
                        <span className="ev2-file-copy">
                          <strong>Photo</strong>
                          {item.sizeKb ? <small>{formatAttachmentSize(item.sizeKb)}</small> : null}
                        </span>
                        <button type="button" className="ev2-file-remove" onClick={() => removeAttachment(index)} aria-label="Remove photo">
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                <p className="ev2-help">Up to 3 photos. Larger photos are made smaller automatically (about 100 KB).</p>
              </div>

              {error ? <p className="ev2-error" role="alert">{error}</p> : null}
            </div>
          </form>
        </section>
      ) : null}

      {!isFormRoute ? (
        <>
        <div className="nb3-shell">
          {!isMobileLayout || !showMobileDetailScreen ? (
          <aside className="nb3-side">
            <div className="nb3-stats">
              <div className="nb3-stat blue">
                <span>All achievements</span>
                <strong>{counts.all}</strong>
              </div>
              <div className="nb3-stat amber">
                <span>Total size</span>
                <strong>{totalSizeLabel}</strong>
              </div>
            </div>

            <div className="nb3-group">
              <span className="nb3-group-label">Status</span>
              <div className="nb3-seg" role="tablist" aria-label="Status">
                {[
                  { key: "all", label: "All", count: counts.all },
                  { key: "active", label: "Active", count: counts.active },
                  { key: "paused", label: "Paused", count: counts.paused }
                ].map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={statusFilter === tab.key} className={statusFilter === tab.key ? "on" : ""} onClick={() => setStatusFilter(tab.key)}>
                    {tab.label} <em>{tab.count}</em>
                  </button>
                ))}
              </div>
            </div>

            {isMobileLayout ? (
              <>
                <label className="nb3-search wide">
                  <Search size={16} />
                  <input type="search" placeholder="Search achievement" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="nb3-tools">
                  <div className="nb3-sort">
                    <AchievementsSortSelect value={sortBy} onChange={setSortBy} />
                  </div>
                  <button type="button" className="nb3-add-btn" style={ac3BtnStyle} onClick={() => navigate("/achievements/create_achievement", { state: routeState })} disabled={!permissions.can_add}>
                    <Plus size={14} />
                    Add achievement
                  </button>
                </div>
              </>
            ) : (
              <div className="nb3-filter-row">
                <label className="nb3-search">
                  <Search size={14} />
                  <input type="search" placeholder="Search achievement" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="nb3-sort">
                  <AchievementsSortSelect value={sortBy} onChange={setSortBy} />
                </div>
              </div>
            )}

            <div className="nb3-list">
              {loading && achievements.length === 0 ? <p className="nb3-empty">Loading achievements...</p> : null}
              {!loading && error ? <p className="nb3-error">{error}</p> : null}
              {!loading && !error && achievements.length === 0 ? <p className="nb3-empty">No achievements found.</p> : null}
              {!error
                ? paginatedAchievements.map((achievement, index) => {
                    const paused = getStatusTone(achievement.status) === "paused";
                    const tone = ["blue", "beige", "green"][index % 3];
                    return (
                      <button
                        key={achievement.id}
                        type="button"
                        className={!isMobileLayout && selectedAchievement?.id === achievement.id ? "nb3-item active" : "nb3-item"}
                        onClick={() => navigate("/achievements", { state: { ...routeState, selectedAchievementId: achievement.id } })}
                      >
                        <span className={`nb3-letter ${tone}`}>{String(achievement.name || "A").slice(0, 1).toUpperCase()}</span>
                        <span className="nb3-item-copy">
                          <strong>{achievement.name}</strong>
                          <small>{formatDate(achievement.created_at)}</small>
                        </span>
                        <span className={paused ? "nb3-pill paused" : "nb3-pill live"}>{paused ? "Paused" : "Active"}</span>
                        {isMobileLayout ? <ChevronRight size={16} className="nb3-chev" /> : null}
                      </button>
                    );
                  })
                : null}
            </div>

            {!error && achievements.length > 0 ? (
              <div className="nb3-pager">
                <button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                  ‹ Prev
                </button>
                <span>
                  Page {currentPage} of {totalPages}
                </span>
                <button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>
                  Next ›
                </button>
              </div>
            ) : null}
          </aside>
          ) : null}

          {!isMobileLayout || showMobileDetailScreen ? (
          <div className="nb3-main">
            {isMobileLayout ? (
              <button type="button" className="nb3-back-link" onClick={() => navigate("/achievements", { state: routeState })}>
                <ChevronLeft size={15} />
                Back to achievements
              </button>
            ) : null}
            {detailLoading ? <div className="nb3-card nb3-empty">Loading achievement details...</div> : null}
            {!detailLoading && detailError ? <div className="nb3-card nb3-error">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedAchievement ? <div className="nb3-card nb3-empty">Select an achievement to view details.</div> : null}
            {!detailLoading && selectedAchievement ? (
              <>
                <section className="nb3-hero">
                  <span className="nb3-hero-avatar">{String(selectedAchievement.name || "A").slice(0, 1).toUpperCase()}</span>
                  <div className="nb3-hero-copy">
                    <h3>{selectedAchievement.name}</h3>
                    <div className="nb3-chips">
                      <span className={selectedAchievementPaused ? "nb3-chip paused" : "nb3-chip live"}>
                        <i />
                        {selectedAchievementPaused ? "Paused" : "Active"}
                      </span>
                    </div>
                  </div>
                  <div className="nb3-hero-actions">
                    <button type="button" className="nb3-btn light" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                      {selectedAchievementPaused ? "Activate" : "Pause"}
                    </button>
                    <button type="button" className="nb3-btn primary" style={ac3BtnStyle} onClick={() => startEditAchievement(selectedAchievement)} disabled={!permissions.can_edit}>
                      <Pencil size={13} />
                      Edit
                    </button>
                    <button type="button" className="nb3-btn danger" onClick={handleDeleteAchievement} disabled={!permissions.can_delete} aria-label="Delete achievement">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </section>

                <section className="nb3-card">
                  <div className="nb3-card-head">
                    <span className="nb3-card-icon blue">
                      <FileText size={15} />
                    </span>
                    <h4>Achievement details</h4>
                  </div>
                  <div className="nb3-details">
                    <div className="nb3-detail">
                      <span>Created</span>
                      <strong>{formatDate(selectedAchievement.created_at)}</strong>
                    </div>
                    <div className="nb3-detail">
                      <span>Last updated</span>
                      <strong>{selectedAchievement.updated_at ? formatDate(selectedAchievement.updated_at) : "–"}</strong>
                    </div>
                    <div className="nb3-detail wide">
                      <span>Description</span>
                      <p className={selectedAchievement.description ? "" : "empty"}>{selectedAchievement.description || "No description added."}</p>
                    </div>
                  </div>

                  {parsedAttachments.length > 0 ? (
                    <div className="nb3-subcard">
                      <div className="nb3-card-head">
                        <span className="nb3-card-icon teal">
                          <Paperclip size={15} />
                        </span>
                        <h4>Attachments</h4>
                        <em className="nb3-card-meta">
                          {parsedAttachments.length} {parsedAttachments.length === 1 ? "file" : "files"}
                          {selectedAchievementTotalSizeKb ? ` · ${formatAttachmentSize(selectedAchievementTotalSizeKb)}` : ""}
                        </em>
                      </div>
                      <div className="nb3-files">
                        {parsedAttachments.map((item, index) => {
                          const src = item.previewUrl || item.url || item.value;
                          const imageNo = item.isImage ? parsedAttachments.slice(0, index + 1).filter((entry) => entry.isImage).length : 0;
                          return (
                            <div key={`${item.value}-${index}`} className="nb3-file">
                              <div className="nb3-file-thumb">
                                {item.isImage && src ? (
                                  <img src={src} alt="" loading="lazy" decoding="async" />
                                ) : (
                                  <>
                                    <Paperclip size={22} />
                                    <span>{item.isPdf ? "PDF" : "File"}</span>
                                  </>
                                )}
                              </div>
                              {item.isImage ? <strong>{`Photo ${imageNo}`}</strong> : <strong title={item.name}>{item.name || "Document"}</strong>}
                              {item.sizeKb ? <small>{formatAttachmentSize(item.sizeKb)}</small> : null}
                              <button type="button" onClick={() => (item.isImage ? setPreviewImage({ src, sizeKb: item.sizeKb, alt: "Photo" }) : window.open(item.value || item.url, "_blank", "noopener,noreferrer"))}>
                                Open
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </section>
              </>
            ) : null}
          </div>
          ) : null}
        </div>

        {previewImage ? (
          <div className="nb4-overlay" role="dialog" aria-modal="true" aria-label="Photo preview" onClick={() => setPreviewImage(null)}>
            <div className="nb4-modal" onClick={(event) => event.stopPropagation()}>
              <div className="nb4-head">
                <span className="nb4-head-icon" aria-hidden="true">
                  <ImageIcon size={16} />
                </span>
                <div className="nb4-head-copy">
                  <strong>Photo</strong>
                  <small>{previewImage.sizeKb ? `Image \u00b7 ${formatAttachmentSize(previewImage.sizeKb)}` : "Image"}</small>
                </div>
                <a className="nb4-btn" href={previewImage.src} download="photo" target="_blank" rel="noopener noreferrer">
                  <Download size={14} />
                  Download
                </a>
                <button type="button" className="nb4-close" onClick={() => setPreviewImage(null)} aria-label="Close photo preview">
                  <X size={16} />
                </button>
              </div>
              <div className="nb4-body">
                <img src={previewImage.src} alt="Photo preview" />
              </div>
            </div>
          </div>
        ) : null}
        </>
      ) : null}
    </section>
  );
}
