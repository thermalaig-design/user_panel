import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Building2, Check, ChevronDown, ChevronLeft, ChevronRight, Download, FileText, Image as ImageIcon, Paperclip, Pencil, Plus, Search, Trash2, Upload, UploadCloud, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  createFacilityEntry,
  deleteFacilityEntry,
  fetchFacilitiesByTrust,
  fetchFacilityById,
  updateFacilityEntry,
  updateFacilityStatus
} from "../../services/facilitiesService";
import { parseAttachmentItem, readFileAsDataUrl, serializeAttachmentItem } from "../../utils/attachmentUtils";
import { peekCachedQuery, peekStaleCachedQuery, primeCachedQuery } from "../../utils/responseCache";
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
const FACILITIES_CACHE_TTL_MS = 15 * 60 * 1000;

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
// entered without navigation state — e.g. the sidebar's Facilities link
// navigates straight to "/facilities" with no state, unlike the Quick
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

function renameWithExtension(fileName, nextExtension) {
  const cleanName = String(fileName || "facility").trim() || "facility";
  const lastDot = cleanName.lastIndexOf(".");
  const baseName = lastDot > 0 ? cleanName.slice(0, lastDot) : cleanName;
  return `${baseName}.${String(nextExtension || "jpg").replace(/^\./, "")}`;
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
  let bestBlob = null;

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
        bestBlob = blob;
        break;
      }
    }

    if (bestBlob) {
      return new File([bestBlob], renameWithExtension(file.name, "jpg"), { type: "image/jpeg" });
    }

    scale *= 0.76;
  }

  throw new Error("Image could not be compressed near 100KB.");
}

function buildCounts(facilities) {
  return facilities.reduce(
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

function getEmptyFilterLabel(statusFilter, typeFilter) {
  const statusLabel = statusFilter === "paused" ? "paused" : statusFilter === "active" ? "active" : "all";
  return statusLabel;
}

const FACILITY_SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "name_asc", label: "Name A\u2013Z" },
  { value: "oldest", label: "Oldest" }
];

function FacilitiesSortSelect({ value, onChange }) {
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

  const selected = FACILITY_SORT_OPTIONS.find((option) => option.value === value) || FACILITY_SORT_OPTIONS[0];

  return (
    <div ref={rootRef}>
      <button type="button" className="nb3-sort-btn" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}>
        <span>{selected.label}</span>
        <ChevronDown size={13} />
      </button>
      {open ? (
        <ul className="nb3-sort-panel" role="listbox">
          {FACILITY_SORT_OPTIONS.map((option) => (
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

function FacilitiesWorkspace({ trustId: providedTrustId = "" }) {
  const location = useLocation();
  const navigate = useNavigate();
  const trustId = useMemo(() => String(providedTrustId || getTrustIdFromLocation(location)).trim(), [location, providedTrustId]);
  const userId = useMemo(() => getUserId(), []);
  const selectedFacilityRouteId = String(location.state?.selectedFacilityId || "").trim();
  const isCreateRoute = location.pathname === "/facilities/create_facility";
  const isEditRoute = location.pathname === "/facilities/edit_details";
  const isFormRoute = isCreateRoute || isEditRoute;
  const routeEditFacilityId = new URLSearchParams(location.search).get("id") || "";
  const initialListCacheKey = `facilities:list:${trustId}:${userId}::newest:all:all`;
  const cachedList = useMemo(() => peekCachedQuery(initialListCacheKey) || peekStaleCachedQuery(initialListCacheKey), [initialListCacheKey]);

  const [facilities, setFacilities] = useState(() => cachedList?.data || []);
  const [selectedFacility, setSelectedFacility] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(() => !cachedList);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [permissions, setPermissions] = useState(() => cachedList?.permissions || DEFAULT_PERMISSIONS);
  const [summary, setSummary] = useState(() => cachedList?.summary || { all: 0, active: 0, paused: 0, general: 0, vip: 0 });
  const [totalSizeKb, setTotalSizeKb] = useState(() => Number(cachedList?.totalSizeKb) || 0);
  const [form, setForm] = useState(initialForm);
  const [editingFacilityId, setEditingFacilityId] = useState("");
  const [isDragActive, setIsDragActive] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState("");
  const [previewFacility, setPreviewFacility] = useState(null);
  const [previewImageItem, setPreviewImageItem] = useState(null);
  const [isMobileLayout, setIsMobileLayout] = useState(() => window.innerWidth <= 720);

  useEffect(() => {
    const handleResize = () => setIsMobileLayout(window.innerWidth <= 720);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!isMobileLayout || !selectedFacilityRouteId || isFormRoute) return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [isFormRoute, isMobileLayout, selectedFacilityRouteId]);

  useEffect(() => {
    if (!trustId) {
      navigate("/dashboard", { replace: true });
    }
  }, [navigate, trustId]);

  const routeState = useMemo(() => ({ trustId }), [trustId]);

  const loadFacilitySummary = async () => {
    if (!trustId) return;

    try {
      const payload = await fetchFacilitiesByTrust({
        trustId,
        userId,
        search: "",
        sortBy: "newest",
        status: "all",
        type: "all",
        bypassCache: true
      });
      setSummary(payload.summary || { all: 0, active: 0, paused: 0, general: 0, vip: 0 });
      setTotalSizeKb(Number(payload.totalSizeKb) || 0);
    } catch (err) {
      setError(err.message || "Failed to load facilities summary");
    }
  };

  const loadFacilities = async () => {
    if (!trustId) return;

    try {
      if (!cachedList) {
        setLoading(true);
      }
      setError("");
      const payload = await fetchFacilitiesByTrust({
        trustId,
        userId,
        search: deferredSearch,
        sortBy,
        status: statusFilter,
        type: typeFilter
      });
      const nextFacilities = payload.data || [];
      setFacilities(nextFacilities);
      setPermissions(payload.permissions || DEFAULT_PERMISSIONS);
      if (nextFacilities.length === 0 && !isFormRoute) {
        setSelectedFacility(null);
        setDetailError("");
        setDetailLoading(false);
        if (selectedFacilityRouteId) {
          navigate("/facilities", { replace: true, state: routeState });
        }
      }
      if (statusFilter === "all" && typeFilter === "all" && !deferredSearch && sortBy === "newest") {
        primeCachedQuery(
          initialListCacheKey,
          {
            data: nextFacilities,
            summary: payload.summary || summary || { all: 0, active: 0, paused: 0, general: 0, vip: 0 },
            totalSizeKb: Number(payload.totalSizeKb) || 0,
            permissions: payload.permissions || DEFAULT_PERMISSIONS
          },
          FACILITIES_CACHE_TTL_MS
        );
      }
    } catch (err) {
      setError(err.message || "Failed to load facilities");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (cachedList?.data) {
      setFacilities(cachedList.data || []);
      setSummary(cachedList.summary || { all: 0, active: 0, paused: 0, general: 0, vip: 0 });
      setTotalSizeKb(Number(cachedList.totalSizeKb) || 0);
      setPermissions(cachedList.permissions || DEFAULT_PERMISSIONS);
    }
    loadFacilities();
  }, [trustId, userId, deferredSearch, sortBy, statusFilter, typeFilter]);

  useEffect(() => {
    loadFacilitySummary();
  }, [trustId, userId]);

  const counts = useMemo(
    () => (summary?.all > 0 ? summary : buildCounts(cachedList?.data || facilities)),
    [cachedList?.data, facilities, summary]
  );
  const trustTotalSizeLabel = useMemo(() => formatAttachmentSize(totalSizeKb) || "0 KB", [totalSizeKb]);
  const totalPages = Math.max(1, Math.ceil(facilities.length / ITEMS_PER_PAGE));
  const paginatedFacilities = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return facilities.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [currentPage, facilities]);
  const showMobileDetailScreen = isMobileLayout && !isFormRoute && Boolean(selectedFacilityRouteId);
  const showMobileListScreen = isMobileLayout && !isFormRoute && !showMobileDetailScreen;

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, sortBy, statusFilter, typeFilter]);

  useEffect(() => {
    if (selectedFacilityRouteId) return;
    if (facilities.length > 0) return;
    setSelectedFacility(null);
    setOpenActionMenuId("");
    setPreviewFacility(null);
  }, [facilities.length, selectedFacilityRouteId]);

  useEffect(() => {
    if (!facilities.length) {
      setSelectedFacility(null);
      return;
    }
    if (selectedFacilityRouteId) return;
    setSelectedFacility(null);
  }, [facilities, selectedFacilityRouteId, statusFilter, typeFilter, deferredSearch, sortBy]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useEffect(() => {
    if (!isFormRoute || !trustId || permissions.can_add) return;
    navigate("/facilities", { replace: true, state: routeState });
  }, [isFormRoute, navigate, permissions.can_add, routeState, trustId]);

  useEffect(() => {
    if (!isEditRoute || !trustId || permissions.can_edit) return;
    navigate("/facilities", { replace: true, state: routeState });
  }, [isEditRoute, navigate, permissions.can_edit, routeState, trustId]);

  useEffect(() => {
    if (isFormRoute || loading) return;

    const fromList = facilities.find((item) => item.id === selectedFacilityRouteId);
    if (fromList) {
      setSelectedFacility(fromList);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    if (!selectedFacilityRouteId && facilities[0]?.id && !isMobileLayout) {
      setSelectedFacility(facilities[0]);
      navigate("/facilities", { replace: true, state: { ...routeState, selectedFacilityId: facilities[0].id } });
      return;
    }

    if (!selectedFacilityRouteId) {
      setSelectedFacility(null);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    let ignore = false;
    const loadDetail = async () => {
      try {
        setDetailLoading(true);
        setDetailError("");
        const row = await fetchFacilityById(trustId, selectedFacilityRouteId, userId);
        if (!ignore) {
          setSelectedFacility(row);
          setDetailError(row ? "" : "Facility details not found.");
        }
      } catch (err) {
        if (!ignore) setDetailError(err.message || "Unable to load facility details.");
      } finally {
        if (!ignore) setDetailLoading(false);
      }
    };
    loadDetail();
    return () => {
      ignore = true;
    };
  }, [facilities, isFormRoute, isMobileLayout, loading, navigate, routeState, selectedFacilityRouteId, trustId, userId]);

  useEffect(() => {
    if (isFormRoute || loading || selectedFacilityRouteId || isMobileLayout) return;
    if (selectedFacility?.id || !facilities[0]?.id) return;
    setSelectedFacility(facilities[0]);
    navigate("/facilities", { replace: true, state: { ...routeState, selectedFacilityId: facilities[0].id } });
  }, [facilities, isFormRoute, isMobileLayout, loading, navigate, routeState, selectedFacility, selectedFacilityRouteId]);

  useEffect(() => {
    if (!isFormRoute) return;

    if (isCreateRoute) {
      setForm(initialForm);
      setEditingFacilityId("");
      setError("");
      return;
    }

    const targetId = routeEditFacilityId || selectedFacilityRouteId || selectedFacility?.id || "";
    const facility = facilities.find((item) => item.id === targetId) || selectedFacility;
    if (!facility) return;

    setForm({
      name: facility.name || "",
      description: facility.description || "",
      type: facility.type || "general",
      status: facility.status || "active",
      attachments: (facility.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean)
    });
    setEditingFacilityId(facility.id);
    setError("");
  }, [facilities, isCreateRoute, isFormRoute, routeEditFacilityId, selectedFacility, selectedFacilityRouteId]);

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

  const handleFileChange = async (event) => {
    await appendFiles(event.target.files);
    event.target.value = "";
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setIsDragActive(false);
    await appendFiles(event.dataTransfer?.files);
  };

  const removeAttachment = (index) => {
    setForm((prev) => ({ ...prev, attachments: prev.attachments.filter((_, itemIndex) => itemIndex !== index) }));
  };

  const closeForm = () => {
    if (saving) return;
    setForm(initialForm);
    setEditingFacilityId("");
    setError("");
    navigate("/facilities", { state: routeState });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setError("Facility name is required.");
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
        type: editingFacilityId ? form.type : "vip",
        status: editingFacilityId ? form.status : "active",
        attachments: form.attachments.map((item) => serializeAttachmentItem(item)).filter(Boolean)
      };

      const saved = editingFacilityId
        ? await updateFacilityEntry(editingFacilityId, payload)
        : await createFacilityEntry(payload);

      await Promise.all([loadFacilities(), loadFacilitySummary()]);
      setForm(initialForm);
      setEditingFacilityId("");
      navigate("/facilities", { state: { ...routeState, selectedFacilityId: saved.id } });
    } catch (err) {
      setError(err.message || "Failed to save facility.");
    } finally {
      setSaving(false);
    }
  };

  const startEditFacility = (facility) => {
    if (!permissions.can_edit || !facility?.id) return;
    setOpenActionMenuId("");
    navigate(`/facilities/edit_details?id=${facility.id}`, { state: routeState });
  };

  const handleToggleStatus = async () => {
    if (!permissions.can_edit) return;
    if (!selectedFacility?.id) return;
    const nextStatus = String(selectedFacility.status || "").toLowerCase() === "active" ? "paused" : "active";

    try {
      setError("");
      setOpenActionMenuId("");
      const updated = await updateFacilityStatus(selectedFacility.id, { trustId, userId, status: nextStatus });
      setSelectedFacility(updated);
      await Promise.all([loadFacilities(), loadFacilitySummary()]);
    } catch (err) {
      setError(err.message || "Failed to update facility status.");
    }
  };

  const handleDeleteFacility = async () => {
    if (!permissions.can_delete) return;
    if (!selectedFacility?.id) return;
    const shouldDelete = window.confirm(`Delete "${selectedFacility.name}"?`);
    if (!shouldDelete) return;

    try {
      setError("");
      setOpenActionMenuId("");
      await deleteFacilityEntry(selectedFacility.id, { trustId, userId });
      await Promise.all([loadFacilities(), loadFacilitySummary()]);
      navigate("/facilities", { state: routeState });
    } catch (err) {
      setError(err.message || "Failed to delete facility.");
    }
  };

  const parsedAttachments = useMemo(
    () => (selectedFacility?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [selectedFacility]
  );
  const previewAttachments = useMemo(
    () => (previewFacility?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [previewFacility]
  );
  const previewImageAttachments = useMemo(
    () => previewAttachments.filter((item) => item.isImage),
    [previewAttachments]
  );
  const previewImageThumb = previewImageItem || null;
  const attachmentMeta = useMemo(
    () => ({
      count: parsedAttachments.length,
      totalSizeKb: parsedAttachments.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0)
    }),
    [parsedAttachments]
  );
  const themeColor = useLoaderColor();
  const fc3BtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const canSaveFacility = Boolean(form.name.trim()) && !saving;
  const selectedFacilityPaused = selectedFacility ? getStatusTone(selectedFacility.status) === "paused" : false;
  const showListPane = !showMobileDetailScreen;
  const showDetailPane = !isMobileLayout || showMobileDetailScreen;

  if (!trustId) return null;

  return (
    <section className="noticeboard-workspace facilities-workspace">
      {isFormRoute ? (
        <section className="ev2-page">
          <form className="ev2-card" onSubmit={handleSubmit}>
            <div className="ev2-body">
              <div className="ev2-head">
                <span className="ev2-head-icon" aria-hidden="true">
                  <Building2 size={18} />
                </span>
                <div className="ev2-head-copy">
                  <h3>{editingFacilityId ? "Edit facility" : "Add a facility"}</h3>
                  <p>Members will see it in the app.</p>
                </div>
                <button type="submit" className="ev2-save" style={fc3BtnStyle && canSaveFacility ? fc3BtnStyle : undefined} disabled={!canSaveFacility}>
                  {saving ? (
                    "Saving..."
                  ) : (
                    <>
                      <span className="ev2-save-full">{editingFacilityId ? "Save changes" : "Save facility"}</span>
                      <span className="ev2-save-short">Save</span>
                    </>
                  )}
                </button>
              </div>

              <label className="ev2-field">
                <span>
                  Facility name <b>*</b>
                </span>
                <input type="text" placeholder="e.g. Community hall" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} />
              </label>

              <label className="ev2-field">
                <span>
                  Description <i>(optional)</i>
                </span>
                <textarea rows={4} placeholder="What should members know about this facility?" value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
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
                  onDrop={handleDrop}
                >
                  <input type="file" accept=".jpg,.jpeg,.png,.webp,.jfif" multiple hidden onChange={handleFileChange} />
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
                        <span className="ev2-file-media">{item.previewUrl ? <img src={item.previewUrl} alt="" /> : <Paperclip size={16} />}</span>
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
                <span>All facilities</span>
                <strong>{counts.all}</strong>
              </div>
              <div className="nb3-stat amber">
                <span>Total size</span>
                <strong>{trustTotalSizeLabel}</strong>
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
                  <input type="search" placeholder="Search facility" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="nb3-tools">
                  <div className="nb3-sort">
                    <FacilitiesSortSelect value={sortBy} onChange={setSortBy} />
                  </div>
                  <button type="button" className="nb3-add-btn" style={fc3BtnStyle} onClick={() => navigate("/facilities/create_facility", { state: routeState })} disabled={!permissions.can_add}>
                    <Plus size={14} />
                    Add facility
                  </button>
                </div>
              </>
            ) : (
              <div className="nb3-filter-row">
                <label className="nb3-search">
                  <Search size={14} />
                  <input type="search" placeholder="Search facility" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="nb3-sort">
                  <FacilitiesSortSelect value={sortBy} onChange={setSortBy} />
                </div>
              </div>
            )}

            <div className="nb3-list">
              {loading && facilities.length === 0 ? <p className="nb3-empty">Loading facilities...</p> : null}
              {!loading && error ? <p className="nb3-error">{error}</p> : null}
              {!loading && !error && facilities.length === 0 ? <p className="nb3-empty">No facilities found.</p> : null}
              {!error
                ? paginatedFacilities.map((facility, index) => {
                    const paused = getStatusTone(facility.status) === "paused";
                    const tone = ["blue", "beige", "green"][index % 3];
                    return (
                      <button
                        key={facility.id}
                        type="button"
                        className={!isMobileLayout && selectedFacility?.id === facility.id ? "nb3-item active" : "nb3-item"}
                        onClick={() => navigate("/facilities", { state: { ...routeState, selectedFacilityId: facility.id } })}
                      >
                        <span className={`nb3-letter ${tone}`}>{String(facility.name || "F").slice(0, 1).toUpperCase()}</span>
                        <span className="nb3-item-copy">
                          <strong>{facility.name}</strong>
                          <small>{formatDate(facility.created_at)}</small>
                        </span>
                        <span className={paused ? "nb3-pill paused" : "nb3-pill live"}>{paused ? "Paused" : "Active"}</span>
                        {isMobileLayout ? <ChevronRight size={16} className="nb3-chev" /> : null}
                      </button>
                    );
                  })
                : null}
            </div>

            {!error && facilities.length > 0 ? (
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
              <button type="button" className="nb3-back-link" onClick={() => navigate("/facilities", { state: routeState })}>
                <ChevronLeft size={15} />
                Back to facilities
              </button>
            ) : null}
            {detailLoading ? <div className="nb3-card nb3-empty">Loading facility details...</div> : null}
            {!detailLoading && detailError ? <div className="nb3-card nb3-error">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedFacility ? <div className="nb3-card nb3-empty">Select a facility to view details.</div> : null}
            {!detailLoading && selectedFacility ? (
              <>
                <section className="nb3-hero">
                  <span className="nb3-hero-avatar">{String(selectedFacility.name || "F").slice(0, 1).toUpperCase()}</span>
                  <div className="nb3-hero-copy">
                    <h3>{selectedFacility.name}</h3>
                    <div className="nb3-chips">
                      <span className={selectedFacilityPaused ? "nb3-chip paused" : "nb3-chip live"}>
                        <i />
                        {selectedFacilityPaused ? "Paused" : "Active"}
                      </span>
                    </div>
                  </div>
                  <div className="nb3-hero-actions">
                    <button type="button" className="nb3-btn light" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                      {selectedFacilityPaused ? "Activate" : "Pause"}
                    </button>
                    <button type="button" className="nb3-btn primary" style={fc3BtnStyle} onClick={() => startEditFacility(selectedFacility)} disabled={!permissions.can_edit}>
                      <Pencil size={13} />
                      Edit
                    </button>
                    <button type="button" className="nb3-btn danger" onClick={handleDeleteFacility} disabled={!permissions.can_delete} aria-label="Delete facility">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </section>

                <section className="nb3-card">
                  <div className="nb3-card-head">
                    <span className="nb3-card-icon blue">
                      <FileText size={15} />
                    </span>
                    <h4>Facility details</h4>
                  </div>
                  <div className="nb3-details">
                    <div className="nb3-detail">
                      <span>Created</span>
                      <strong>{formatDate(selectedFacility.created_at)}</strong>
                    </div>
                    <div className="nb3-detail">
                      <span>Last updated</span>
                      <strong>{selectedFacility.updated_at ? formatDate(selectedFacility.updated_at) : "–"}</strong>
                    </div>
                    <div className="nb3-detail wide">
                      <span>Description</span>
                      <p className={selectedFacility.description ? "" : "empty"}>{selectedFacility.description || "No description added."}</p>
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
                          {attachmentMeta.totalSizeKb ? ` · ${formatAttachmentSize(attachmentMeta.totalSizeKb)}` : ""}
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
                              <button type="button" onClick={() => (item.isImage ? setPreviewImageItem(item) : window.open(item.value || item.url, "_blank", "noopener,noreferrer"))}>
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

        {previewImageThumb ? (
          <div className="nb4-overlay" role="dialog" aria-modal="true" aria-label="Photo preview" onClick={() => setPreviewImageItem(null)}>
            <div className="nb4-modal" onClick={(event) => event.stopPropagation()}>
              <div className="nb4-head">
                <span className="nb4-head-icon" aria-hidden="true">
                  <ImageIcon size={16} />
                </span>
                <div className="nb4-head-copy">
                  <strong>Photo</strong>
                  <small>{previewImageThumb.sizeKb ? `Image · ${formatAttachmentSize(previewImageThumb.sizeKb)}` : "Image"}</small>
                </div>
                <a className="nb4-btn" href={previewImageThumb.previewUrl || previewImageThumb.url || previewImageThumb.value} download={previewImageThumb.name || "photo"} target="_blank" rel="noopener noreferrer">
                  <Download size={14} />
                  Download
                </a>
                <button type="button" className="nb4-close" onClick={() => setPreviewImageItem(null)} aria-label="Close photo preview">
                  <X size={16} />
                </button>
              </div>
              <div className="nb4-body">
                <img src={previewImageThumb.previewUrl || previewImageThumb.url || previewImageThumb.value} alt="Photo preview" />
              </div>
            </div>
          </div>
        ) : null}
        </>
      ) : null}
    </section>
  );
}

export default FacilitiesWorkspace;
