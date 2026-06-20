import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Paperclip, Pencil, Search, UploadCloud, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  createNoticeboardEntry,
  deleteNoticeboardEntry,
  fetchNoticeById,
  fetchNoticeboard,
  updateNoticeboardEntry,
  updateNoticeboardStatus
} from "../../services/noticeboardService";
import { parseAttachmentItem, readFileAsDataUrl, serializeAttachmentItem } from "../../utils/attachmentUtils";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./NoticeboardWorkspace.css";

const initialForm = {
  name: "",
  description: "",
  type: "general",
  status: "active",
  startDate: "",
  endDate: "",
  attachments: []
};

const MAX_ATTACHMENTS = 10;
const MAX_IMAGE_BYTES = 25 * 1024;
const MAX_PDF_BYTES = 3 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png"]);
const ITEMS_PER_PAGE = 10;
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const NOTICEBOARD_CACHE_TTL_MS = 15 * 60 * 1000;

function renameWithExtension(fileName, nextExtension) {
  const safeExtension = String(nextExtension || "").replace(/^\./, "").trim() || "jpg";
  const cleanName = String(fileName || "attachment").trim() || "attachment";
  const lastDot = cleanName.lastIndexOf(".");
  const baseName = lastDot > 0 ? cleanName.slice(0, lastDot) : cleanName;
  return `${baseName}.${safeExtension}`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Unable to read processed file."));
    reader.readAsDataURL(blob);
  });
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
  const image = await loadImage(file);
  let scale = file.size > maxBytes ? Math.min(1, Math.sqrt(maxBytes / file.size) * 1.35) : 1;
  let bestBlob = null;

  for (let scaleStep = 0; scaleStep < 7; scaleStep += 1) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    let lowQuality = 0.3;
    let highQuality = 0.92;
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const quality = (lowQuality + highQuality) / 2;
      const blob = await canvasToBlob(canvas, quality);
      if (blob.size <= maxBytes) {
        bestBlob = blob;
        lowQuality = quality;
      } else {
        highQuality = quality;
      }
    }

    if (bestBlob && bestBlob.size <= maxBytes) {
      return {
        blob: bestBlob,
        width: canvas.width,
        height: canvas.height
      };
    }

    scale *= 0.78;
  }

  throw new Error("Image could not be compressed below 25 KB.");
}

async function normalizeAttachmentFile(file) {
  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error("PDF must be 3MB or smaller.");
    }

    const value = await blobToDataUrl(file);
    return {
      name: renameWithExtension(file.name, "pdf"),
      value,
      url: value,
      isDataUrl: true,
      isImage: false,
      mimeType: "application/pdf",
      sizeKb: Number((file.size / 1024).toFixed(2)),
      previewUrl: ""
    };
  }

  if (!String(file.type || "").startsWith("image/")) {
    throw new Error("Only JPG, JPEG, PNG images and PDF files are allowed.");
  }

  const shouldConvertToJpeg = !ALLOWED_IMAGE_TYPES.has(file.type);
  const shouldCompress = file.size > MAX_IMAGE_BYTES || shouldConvertToJpeg;

  if (!shouldCompress) {
    return readFileAsDataUrl(file);
  }

  const compressed = await compressImageToLimit(file, MAX_IMAGE_BYTES);
  const value = await blobToDataUrl(compressed.blob);
  return {
    name: renameWithExtension(file.name, "jpg"),
    value,
    url: value,
    isDataUrl: true,
    isImage: true,
    mimeType: "image/jpeg",
    sizeKb: Number((compressed.blob.size / 1024).toFixed(2)),
    previewUrl: value
  };
}

function getSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function classifyNotice(notice) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const start = notice?.start_date ? new Date(notice.start_date) : null;
  const end = notice?.end_date ? new Date(notice.end_date) : null;

  if (start && !Number.isNaN(start.getTime())) {
    start.setHours(0, 0, 0, 0);
  }

  if (end && !Number.isNaN(end.getTime())) {
    end.setHours(0, 0, 0, 0);
  }

  if (end && end < today) return "past";
  if (start && start > today) return "upcoming";
  if ((!start || start <= today) && (!end || end >= today)) return "current";
  return "current";
}

function formatAttachmentSize(sizeKb) {
  const size = Number(sizeKb);
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size >= 1024) return `${(size / 1024).toFixed(2)} MB`;
  return `${size.toFixed(size >= 100 ? 0 : 2)} KB`;
}

function buildTabCounts(notices) {
  return {
    all: notices.length,
    past: notices.filter((item) => classifyNotice(item) === "past").length,
    general: notices.filter((item) => String(item.type || "").toLowerCase() === "general").length,
    vip: notices.filter((item) => String(item.type || "").toLowerCase() === "vip").length,
    active: notices.filter((item) => String(item.status || "").toLowerCase() === "active").length,
    paused: notices.filter((item) => {
      const status = String(item.status || "").toLowerCase();
      return status === "paused" || status === "inactive";
    }).length,
    current: notices.filter((item) => classifyNotice(item) === "current").length,
    upcoming: notices.filter((item) => classifyNotice(item) === "upcoming").length
  };
}

function normalizeNotice(notice) {
  if (!notice || typeof notice !== "object") return null;

  const attachments = Array.isArray(notice.attachments)
    ? notice.attachments
    : typeof notice.attachments === "string" && notice.attachments.trim()
      ? (() => {
          try {
            const parsed = JSON.parse(notice.attachments);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : [];

  return {
    ...notice,
    id: String(notice.id || ""),
    name: String(notice.name || "").trim(),
    description: String(notice.description || "").trim(),
    type: String(notice.type || "general").toLowerCase(),
    status: String(notice.status || "active").toLowerCase(),
    start_date: notice.start_date || "",
    end_date: notice.end_date || "",
    attachments
  };
}

function NoticeboardWorkspace() {
  const navigate = useNavigate();
  const location = useLocation();
  const trust = useMemo(() => getSelectedTrust(), []);
  const trustId = trust?.id || "";
  const userId = useMemo(() => getUserId(), []);
  const selectedNoticeRouteId = String(location.state?.selectedNoticeId || "").trim();
  const initialListCacheKey = `noticeboard:list:${trustId}:${userId}::name_asc`;
  const cachedList = useMemo(() => peekCachedQuery(initialListCacheKey), [initialListCacheKey]);
  const [notices, setNotices] = useState(() => (cachedList?.data || []).map(normalizeNotice).filter(Boolean));
  const [selectedNotice, setSelectedNotice] = useState(null);
  const [activeTab, setActiveTab] = useState("current");
  const [activeTypeFilter, setActiveTypeFilter] = useState("all");
  const [activeStatusFilter, setActiveStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("name_asc");
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [mobileStep, setMobileStep] = useState(1);
  const [mobileGateOpen, setMobileGateOpen] = useState(true);
  const [mobileDraftTab, setMobileDraftTab] = useState("");
  const [mobileDraftType, setMobileDraftType] = useState("");
  const [mobileDraftStatus, setMobileDraftStatus] = useState("");
  const [loading, setLoading] = useState(() => !cachedList);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [permissions, setPermissions] = useState(() => cachedList?.permissions || DEFAULT_PERMISSIONS);
  const [editingNoticeId, setEditingNoticeId] = useState("");
  const [openActionMenuId, setOpenActionMenuId] = useState("");
  const [formState, setFormState] = useState(initialForm);
  const [isDragActive, setIsDragActive] = useState(false);
  const [isMobileLayout, setIsMobileLayout] = useState(() => window.innerWidth <= 720);
  const startDateRef = useRef(null);
  const endDateRef = useRef(null);
  const cachedPayload = useMemo(() => peekCachedQuery(initialListCacheKey), [initialListCacheKey]);

  useEffect(() => {
    const handleResize = () => setIsMobileLayout(window.innerWidth <= 720);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!isMobileLayout || !selectedNoticeRouteId) return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [isMobileLayout, selectedNoticeRouteId]);

  useEffect(() => {
    if (!isMobileLayout) {
      setMobileGateOpen(false);
      return;
    }
    setMobileGateOpen(true);
    setMobileStep(1);
    setMobileDraftTab("");
    setMobileDraftType("");
    setMobileDraftStatus("");
  }, [isMobileLayout]);

  useEffect(() => {
    setIsDetailModalOpen(false);
  }, [selectedNoticeRouteId]);

  const loadNotices = async () => {
    if (!trustId) {
      setError("Trust select nahi hua hai. Pehle trust select karo.");
      setLoading(false);
      return;
    }

    try {
      if (!cachedPayload) {
        setLoading(true);
      }
      setError("");
      const payload = await fetchNoticeboard({ trustId, userId, search, sortBy });
      const nextNotices = (payload.data || []).map(normalizeNotice).filter(Boolean);
      setNotices(nextNotices);
      setPermissions(payload.permissions || DEFAULT_PERMISSIONS);
      primeCachedQuery(
        initialListCacheKey,
        {
          data: nextNotices,
          permissions: payload.permissions || DEFAULT_PERMISSIONS
        },
        NOTICEBOARD_CACHE_TTL_MS
      );
    } catch (err) {
      setError(err.message || "Failed to load notices");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (cachedPayload) {
      setNotices((cachedPayload.data || []).map(normalizeNotice).filter(Boolean));
      setPermissions(cachedPayload.permissions || DEFAULT_PERMISSIONS);
    }
    loadNotices();
  }, [trustId, userId, search, sortBy]);

  const visibleNotices = useMemo(() => {
    return notices.filter((item) => {
      if (classifyNotice(item) !== activeTab) {
        return false;
      }

      const type = String(item.type || "").toLowerCase();
      if (activeTypeFilter !== "all" && type !== activeTypeFilter) {
        return false;
      }

      const status = String(item.status || "").toLowerCase();
      if (activeStatusFilter === "active" && status !== "active") {
        return false;
      }

      if (activeStatusFilter === "paused" && status !== "paused" && status !== "inactive") {
        return false;
      }

      return true;
    });
  }, [activeStatusFilter, activeTab, activeTypeFilter, notices]);

  const totalPages = Math.max(1, Math.ceil(visibleNotices.length / ITEMS_PER_PAGE));
  const paginatedNotices = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return visibleNotices.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [currentPage, visibleNotices]);

  const tabCounts = useMemo(() => buildTabCounts(notices), [notices]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeStatusFilter, activeTab, activeTypeFilter, search, sortBy]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  useEffect(() => {
    if (!selectedNoticeRouteId) return;
    const itemIndex = visibleNotices.findIndex((item) => item.id === selectedNoticeRouteId);
    if (itemIndex < 0) return;
    const nextPage = Math.floor(itemIndex / ITEMS_PER_PAGE) + 1;
    if (nextPage !== currentPage) {
      setCurrentPage(nextPage);
    }
  }, [currentPage, selectedNoticeRouteId, visibleNotices]);

  useEffect(() => {
    if (!visibleNotices.length) {
      setSelectedNotice(null);
      return;
    }

    const fromList = visibleNotices.find((item) => item.id === selectedNoticeRouteId) || notices.find((item) => item.id === selectedNoticeRouteId);
    if (fromList) {
      setSelectedNotice(fromList);
      return;
    }

    if (!selectedNoticeRouteId) {
      setSelectedNotice(visibleNotices[0]);
      return;
    }

    let ignore = false;

    const loadDetail = async () => {
      try {
        setDetailLoading(true);
        setDetailError("");
        const row = await fetchNoticeById(trustId, selectedNoticeRouteId, userId);
        if (!ignore) {
          setSelectedNotice(row);
        }
      } catch (err) {
        if (!ignore) {
          setDetailError(err.message || "Unable to load notice details.");
        }
      } finally {
        if (!ignore) {
          setDetailLoading(false);
        }
      }
    };

    loadDetail();
    return () => {
      ignore = true;
    };
  }, [notices, selectedNoticeRouteId, visibleNotices, trustId, userId]);

  const openNotice = (id) => {
    navigate("/quick-access/noticeboard", { state: { trustId, selectedNoticeId: id } });
  };

  const openNoticeDetailModal = () => {
    if (!selectedNotice) return;
    setIsDetailModalOpen(true);
  };

  const closeNoticeDetailModal = () => {
    setIsDetailModalOpen(false);
  };

  const openCreatePanel = () => {
    if (!permissions.can_add) return;
    setError("");
    setDetailError("");
    setEditingNoticeId("");
    setOpenActionMenuId("");
    setFormState(initialForm);
    navigate("/quick-access/noticeboard", { state: { trustId } });
    setIsCreateOpen(true);
  };

  const closeCreateModal = () => {
    if (saving) return;
    setFormState(initialForm);
    setIsCreateOpen(false);
    setEditingNoticeId("");
    setError("");
    navigate("/quick-access/noticeboard", { state: { trustId } });
  };

  const startEditNotice = (notice) => {
    if (!permissions.can_edit || !notice) return;
    setEditingNoticeId(notice.id);
    setFormState({
      name: notice.name || "",
      description: notice.description || "",
      type: notice.type || "general",
      status: notice.status || "active",
      startDate: notice.start_date || "",
      endDate: notice.end_date || "",
      attachments: (notice.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean)
    });
    setError("");
    setDetailError("");
    setOpenActionMenuId("");
    setIsCreateOpen(true);
    navigate("/quick-access/noticeboard", { state: { trustId } });
  };

  const appendFiles = async (files) => {
    if (!files.length) return;
    if (formState.attachments.length >= MAX_ATTACHMENTS) {
      setError(`You can upload up to ${MAX_ATTACHMENTS} attachments.`);
      return;
    }

    try {
      const remainingSlots = Math.max(0, MAX_ATTACHMENTS - formState.attachments.length);
      const parsed = await Promise.all(files.slice(0, remainingSlots).map((file) => normalizeAttachmentFile(file)));
      setFormState((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...parsed]
      }));
      setError("");
    } catch (err) {
      setError(err.message || "Unable to read selected file.");
    }
  };

  const handleFileChange = async (event) => {
    const files = Array.from(event.target.files || []);
    await appendFiles(files);
    event.target.value = "";
  };

  const handleDrop = async (event) => {
    event.preventDefault();
    setIsDragActive(false);
    const files = Array.from(event.dataTransfer?.files || []);
    await appendFiles(files);
  };

  const openDatePicker = (inputRef) => {
    const input = inputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") {
      input.showPicker();
      return;
    }
    input.focus();
  };

  const removeAttachment = (index) => {
    setFormState((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((_, itemIndex) => itemIndex !== index)
    }));
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    const name = formState.name.trim();
    if (!name) {
      setError("Notice name is required.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      const payload = {
        trustId,
        userId,
        name,
        description: formState.description,
        type: formState.type,
        status: formState.status,
        startDate: formState.startDate,
        endDate: formState.endDate,
        attachments: formState.attachments.map((item) => serializeAttachmentItem(item)).filter(Boolean)
      };

      const savedNotice = editingNoticeId
        ? await updateNoticeboardEntry(editingNoticeId, payload)
        : await createNoticeboardEntry(payload);

      setIsCreateOpen(false);
      setEditingNoticeId("");
      setFormState(initialForm);
      await loadNotices();
      navigate("/quick-access/noticeboard", { state: { trustId, selectedNoticeId: savedNotice.id } });
    } catch (err) {
      setError(err.message || "Failed to create notice.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!permissions.can_edit) return;
    if (!selectedNotice?.id) return;
    const nextStatus = String(selectedNotice.status || "").toLowerCase() === "active" ? "paused" : "active";

    try {
      setDetailError("");
      setOpenActionMenuId("");
      const updated = await updateNoticeboardStatus(selectedNotice.id, { trustId, userId, status: nextStatus });
      setSelectedNotice(updated);
      await loadNotices();
      navigate("/quick-access/noticeboard", { state: { trustId, selectedNoticeId: selectedNotice.id } });
    } catch (err) {
      setDetailError(err.message || "Failed to update notice status.");
    }
  };

  const handleDeleteNotice = async () => {
    if (!permissions.can_delete) return;
    if (!selectedNotice?.id) return;
    const shouldDelete = window.confirm(`Delete "${selectedNotice.name}"?`);
    if (!shouldDelete) return;

    try {
      setDetailError("");
      setOpenActionMenuId("");
      await deleteNoticeboardEntry(selectedNotice.id, { trustId, userId });
      await loadNotices();
      navigate("/quick-access/noticeboard");
    } catch (err) {
      setDetailError(err.message || "Failed to delete notice.");
    }
  };

  const parsedAttachments = useMemo(
    () => (selectedNotice?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [selectedNotice]
  );
  const documentAttachments = useMemo(() => parsedAttachments.filter((item) => !item.isImage), [parsedAttachments]);
  const imageAttachments = useMemo(() => parsedAttachments.filter((item) => item.isImage), [parsedAttachments]);
  const hasImageAttachments = imageAttachments.length > 0;
  const hasDocumentAttachments = documentAttachments.length > 0;
  const showMobileDetailScreen = isMobileLayout && !isCreateOpen && Boolean(selectedNoticeRouteId);
  const showMobileWizard = isMobileLayout && !isCreateOpen && !showMobileDetailScreen && mobileGateOpen;
  const showListPane = !showMobileDetailScreen && !showMobileWizard;
  const showDetailPane = !isMobileLayout || showMobileDetailScreen;

  const resolveMobileTabLabel = (value) => {
    if (value === "past") return "Past";
    if (value === "upcoming") return "Upcoming";
    if (value === "current") return "Current";
    return "Select";
  };

  const resolveMobileTypeLabel = (value) => {
    if (value === "vip") return "VIP";
    if (value === "general") return "General";
    return "Select";
  };

  const resolveMobileStatusLabel = (value) => {
    if (value === "paused") return "Paused";
    if (value === "active") return "Active";
    return "Select";
  };

  return (
    <section className="noticeboard-workspace">
      {isCreateOpen ? (
        <section className="noticeboard-create-panel">
          <div className="noticeboard-create-top">
            <div className="noticeboard-modal-head">
              <h3>Create Notice</h3>
              <p>{editingNoticeId ? "Update noticeboard entry for the selected trust." : "Add a new noticeboard entry for the selected trust."}</p>
            </div>
            <button type="button" className="noticeboard-close-inline" onClick={closeCreateModal}>
              <X size={18} />
            </button>
          </div>

          <form className="noticeboard-inline-form" onSubmit={handleCreate}>
            <section className="noticeboard-form-section">
              <h4>BASIC INFO</h4>
              <div className="noticeboard-form-grid">
                <label className="noticeboard-name-field">
                  <span>Name *</span>
                  <input
                    type="text"
                    placeholder="Enter notice title"
                    value={formState.name}
                    onChange={(event) => setFormState((prev) => ({ ...prev, name: event.target.value }))}
                  />
                </label>

                <div className="noticeboard-type-field">
                  <span>Type</span>
                  <div className="noticeboard-radio-row">
                    <label className={formState.type === "general" ? "noticeboard-radio active" : "noticeboard-radio"}>
                      <input
                        type="radio"
                        name="noticeType"
                        checked={formState.type === "general"}
                        onChange={() => setFormState((prev) => ({ ...prev, type: "general" }))}
                      />
                      <span>General</span>
                    </label>
                    <label className={formState.type === "vip" ? "noticeboard-radio active" : "noticeboard-radio"}>
                      <input
                        type="radio"
                        name="noticeType"
                        checked={formState.type === "vip"}
                        onChange={() => setFormState((prev) => ({ ...prev, type: "vip" }))}
                      />
                      <span>VIP</span>
                    </label>
                  </div>
                </div>

                <label className="noticeboard-status-field">
                  <span>Status</span>
                  <select
                    value={formState.status}
                    onChange={(event) => setFormState((prev) => ({ ...prev, status: event.target.value }))}
                  >
                    <option value="active">active</option>
                    <option value="paused">paused</option>
                  </select>
                </label>

                <label className="noticeboard-start-date-field">
                  <span>Start Date</span>
                  <div
                    className="noticeboard-date-input"
                    role="button"
                    tabIndex={0}
                    onClick={() => openDatePicker(startDateRef)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openDatePicker(startDateRef);
                      }
                    }}
                  >
                    <input
                      ref={startDateRef}
                      type="date"
                      value={formState.startDate}
                      onChange={(event) => setFormState((prev) => ({ ...prev, startDate: event.target.value }))}
                    />
                    <CalendarDays size={16} />
                  </div>
                </label>

                <label className="noticeboard-end-date-field">
                  <span>End Date</span>
                  <div
                    className="noticeboard-date-input"
                    role="button"
                    tabIndex={0}
                    onClick={() => openDatePicker(endDateRef)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openDatePicker(endDateRef);
                      }
                    }}
                  >
                    <input
                      ref={endDateRef}
                      type="date"
                      value={formState.endDate}
                      onChange={(event) => setFormState((prev) => ({ ...prev, endDate: event.target.value }))}
                    />
                    <CalendarDays size={16} />
                  </div>
                </label>
              </div>
            </section>

            <section className="noticeboard-form-section">
              <h4>DESCRIPTION</h4>
              <label>
                <span>Description</span>
                <textarea
                  rows={5}
                  placeholder="Enter notice description"
                  value={formState.description}
                  onChange={(event) => setFormState((prev) => ({ ...prev, description: event.target.value }))}
                />
              </label>
            </section>

            <section className="noticeboard-form-section">
              <h4>ATTACHMENTS</h4>
              <div className="noticeboard-attachment-help">
                <span>Upload attachments (Image or PDF)</span>
                <p>Up to 10 files. Images auto-compress to 25KB. PDFs up to 3MB.</p>
              </div>
              <label
                className={isDragActive ? "noticeboard-dropzone drag-active" : "noticeboard-dropzone"}
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragActive(true);
                }}
                onDragLeave={() => setIsDragActive(false)}
                onDrop={handleDrop}
              >
                <UploadCloud size={18} />
                <strong>Drag & drop files here</strong>
                <span>or click to choose JPG, JPEG, PNG or PDF files</span>
                <input type="file" accept=".jpg,.jpeg,.png,.pdf,.webp,.jfif" multiple onChange={handleFileChange} hidden />
              </label>
            </section>

            {formState.attachments.length > 0 ? (
              <div className="noticeboard-picked-attachments">
                <div className="noticeboard-form-attachment-list">
                  {formState.attachments.map((item, index) => (
                    <div key={`${item.name}-${index}`} className="noticeboard-form-attachment-item">
                      <div className="noticeboard-form-attachment-media">
                        {item.isImage && item.previewUrl ? (
                          <img src={item.previewUrl} alt={item.name} className="noticeboard-form-attachment-thumb" />
                        ) : (
                          <Paperclip size={16} />
                        )}
                      </div>
                      <div className="noticeboard-form-attachment-copy">
                        <strong title={item.name}>{item.name}</strong>
                        <span>{item.sizeKb ? formatAttachmentSize(item.sizeKb) : item.isPdf ? "PDF attachment" : "Attachment"}</span>
                      </div>
                      <button type="button" className="noticeboard-form-attachment-remove" onClick={() => removeAttachment(index)} aria-label={`Remove ${item.name}`}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {error ? <p className="noticeboard-error">{error}</p> : null}

            <div className="noticeboard-modal-actions">
              <button type="button" className="noticeboard-soft-btn" onClick={closeCreateModal}>
                Cancel
              </button>
              <button type="submit" className="noticeboard-submit-btn" disabled={saving}>
                {saving ? "Saving..." : editingNoticeId ? "Update Notice" : "Save Notice"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {!isCreateOpen ? (
      isMobileLayout && mobileGateOpen && !showMobileDetailScreen ? (
        <section className="noticeboard-mobile-flow">
          <div className="noticeboard-mobile-flow-head">
            <h3>Noticeboard</h3>
            <p>Manage noticeboard records from your trust database.</p>
          </div>
          <button type="button" className="noticeboard-add-btn" onClick={openCreatePanel} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for noticeboard" : ""}>
            <span>Add Notice</span>
          </button>

          <div className="noticeboard-mobile-stepper" aria-hidden="true">
            <span className={mobileStep >= 1 ? "active" : ""}>1</span>
            <i />
            <span className={mobileStep >= 2 ? "active" : ""}>2</span>
            <i />
            <span className={mobileStep >= 3 ? "active" : ""}>3</span>
          </div>

          {mobileStep === 1 ? (
            <div className="noticeboard-mobile-section">
              <h4>Select Time Period</h4>
              <p>Choose one time period to continue.</p>
            </div>
          ) : null}

          {mobileStep === 2 ? (
            <div className="noticeboard-mobile-section">
              <h4>Select Notice Type</h4>
              <p>Choose which notices you want to see.</p>
            </div>
          ) : null}

          {mobileStep === 3 ? (
            <div className="noticeboard-mobile-section">
              <h4>Select Status</h4>
              <p>Choose the notice status to view.</p>
            </div>
          ) : null}

          {mobileStep === 1 ? (
            <>
              <button type="button" className={mobileDraftTab === "past" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftTab("past")}>
                <span className="noticeboard-mobile-option-icon is-purple">🗓</span>
                <span className="noticeboard-mobile-option-copy">
                  <strong>Past</strong>
                  <small>View past notices</small>
                </span>
                <b>{tabCounts.past}</b>
              </button>
              <button type="button" className={mobileDraftTab === "current" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftTab("current")}>
                <span className="noticeboard-mobile-option-icon is-green">🗓</span>
                <span className="noticeboard-mobile-option-copy">
                  <strong>Current</strong>
                  <small>View current notices</small>
                </span>
                <b>{tabCounts.current}</b>
              </button>
              <button type="button" className={mobileDraftTab === "upcoming" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftTab("upcoming")}>
                <span className="noticeboard-mobile-option-icon is-orange">🗓</span>
                <span className="noticeboard-mobile-option-copy">
                  <strong>Upcoming</strong>
                  <small>View upcoming notices</small>
                </span>
                <b>{tabCounts.upcoming}</b>
              </button>
              <button type="button" className="noticeboard-add-btn" disabled={!mobileDraftTab} onClick={() => {
                if (!mobileDraftTab) return;
                setActiveTab(mobileDraftTab);
                setMobileStep(2);
              }}>
                Continue
              </button>
            </>
          ) : null}

          {mobileStep === 2 ? (
            <>
              <button type="button" className={mobileDraftType === "general" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftType("general")}>
                <span className="noticeboard-mobile-option-icon is-indigo">◌</span>
                <span className="noticeboard-mobile-option-copy">
                  <strong>General</strong>
                  <small>General notices for all users</small>
                </span>
                <b>{tabCounts.general}</b>
              </button>
              <button type="button" className={mobileDraftType === "vip" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftType("vip")}>
                <span className="noticeboard-mobile-option-icon is-orange">♛</span>
                <span className="noticeboard-mobile-option-copy">
                  <strong>VIP</strong>
                  <small>VIP notices</small>
                </span>
                <b>{tabCounts.vip}</b>
              </button>
              <div className="noticeboard-flow-actions">
                <button type="button" className="noticeboard-mobile-back" onClick={() => setMobileStep(1)}>
                  <ArrowLeft size={16} />
                  <span>Back</span>
                </button>
                <button type="button" className="noticeboard-add-btn" disabled={!mobileDraftType} onClick={() => {
                  if (!mobileDraftType) return;
                  setActiveTypeFilter(mobileDraftType);
                  setMobileStep(3);
                }}>Continue</button>
              </div>
            </>
          ) : null}

          {mobileStep === 3 ? (
            <>
              <button type="button" className={mobileDraftStatus === "active" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftStatus("active")}>
                <span className="noticeboard-mobile-option-icon is-green">●</span>
                <span className="noticeboard-mobile-option-copy">
                  <strong>Active</strong>
                  <small>Active and visible notices</small>
                </span>
                <b>{tabCounts.active}</b>
              </button>
              <button type="button" className={mobileDraftStatus === "paused" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftStatus("paused")}>
                <span className="noticeboard-mobile-option-icon is-orange">⏸</span>
                <span className="noticeboard-mobile-option-copy">
                  <strong>Paused</strong>
                  <small>Paused or hidden notices</small>
                </span>
                <b>{tabCounts.paused}</b>
              </button>
              <div className="noticeboard-flow-actions">
                <button type="button" className="noticeboard-mobile-back" onClick={() => setMobileStep(2)}>
                  <ArrowLeft size={16} />
                  <span>Back</span>
                </button>
                <button type="button" className="noticeboard-add-btn" disabled={!mobileDraftStatus} onClick={() => {
                  if (!mobileDraftStatus) return;
                  setActiveStatusFilter(mobileDraftStatus);
                  setMobileGateOpen(false);
                }}>
                  View Notices
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : (
      <div className="noticeboard-layout">
        {showListPane ? (
          <aside className="noticeboard-sidebar">
            <div className="noticeboard-sidebar-top">
            {isMobileLayout ? (
              <>
                <div className="noticeboard-selected-filters noticeboard-selected-filters-inline">
                  <strong>Selected Filters</strong>
                  <button type="button" className="noticeboard-reset-link" onClick={() => {
                    setActiveTab("current");
                    setActiveTypeFilter("general");
                    setActiveStatusFilter("active");
                    setMobileGateOpen(true);
                    setMobileStep(1);
                    setMobileDraftTab("");
                    setMobileDraftType("");
                    setMobileDraftStatus("");
                    navigate("/quick-access/noticeboard", { replace: true });
                  }}>
                    Reset
                  </button>
                </div>
                <div className="noticeboard-active-path">
                  <span className="ev-filter-chip">{activeTab === "past" ? "Past" : activeTab === "upcoming" ? "Upcoming" : "Current"}</span>
                  <span className="ev-filter-chip">{activeTypeFilter === "vip" ? "VIP" : "General"}</span>
                  <span className="ev-filter-chip">{activeStatusFilter === "paused" ? "Paused" : "Active"}</span>
                </div>
              </>
            ) : (
              <div>
                <h3>All Notices</h3>
                <span className="noticeboard-count-badge">{tabCounts.all}</span>
              </div>
            )}
            {!isMobileLayout ? (
              <div className="noticeboard-tab-row">
                <button type="button" className={activeTab === "past" ? "is-active" : ""} onClick={() => setActiveTab("past")}>
                  Past <span>{tabCounts.past}</span>
                </button>
                <button type="button" className={activeTab === "current" ? "is-active" : ""} onClick={() => setActiveTab("current")}>
                  Current <span>{tabCounts.current}</span>
                </button>
                <button type="button" className={activeTab === "upcoming" ? "is-active" : ""} onClick={() => setActiveTab("upcoming")}>
                  Upcoming <span>{tabCounts.upcoming}</span>
                </button>
              </div>
            ) : null}
            {!isMobileLayout ? (
              <>
                <div className="noticeboard-meta-grid">
                  <button
                    type="button"
                    className={activeTypeFilter === "general" ? "is-green is-active" : ""}
                    onClick={() => setActiveTypeFilter((value) => (value === "general" ? "all" : "general"))}
                  >
                    General <strong>{tabCounts.general}</strong>
                  </button>
                  <button
                    type="button"
                    className={activeTypeFilter === "vip" ? "is-green is-active" : ""}
                    onClick={() => setActiveTypeFilter((value) => (value === "vip" ? "all" : "vip"))}
                  >
                    VIP <strong>{tabCounts.vip}</strong>
                  </button>
                </div>
                <div className="noticeboard-meta-grid">
                  <button
                    type="button"
                    className={activeStatusFilter === "active" ? "is-green is-active" : ""}
                    onClick={() => setActiveStatusFilter((value) => (value === "active" ? "all" : "active"))}
                  >
                    Active <strong>{tabCounts.active}</strong>
                  </button>
                  <button
                    type="button"
                    className={activeStatusFilter === "paused" ? "is-green is-active" : ""}
                    onClick={() => setActiveStatusFilter((value) => (value === "paused" ? "all" : "paused"))}
                  >
                    Paused <strong>{tabCounts.paused}</strong>
                  </button>
                </div>
                <button
                  type="button"
                  className="noticeboard-add-btn"
                  onClick={openCreatePanel}
                  disabled={!permissions.can_add}
                  title={!permissions.can_add ? "You do not have add access for noticeboard" : ""}
                >
                  <span>Add Notice</span>
                </button>
              </>
            ) : null}
            <label className="noticeboard-search-box">
              <Search size={16} />
              <input
                type="search"
                placeholder="Search notice..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <div className="noticeboard-sort-row">
              <span>Sort By</span>
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                <option value="name_asc">Name A-Z</option>
                <option value="name_desc">Name Z-A</option>
                <option value="newest">Latest First</option>
                <option value="oldest">Oldest First</option>
              </select>
            </div>
          </div>

          <div className="noticeboard-list">
            {loading ? <div className="noticeboard-empty">Loading notices...</div> : null}
            {!loading && error ? <div className="noticeboard-error">{error}</div> : null}
            {!loading && !error && visibleNotices.length === 0 ? (
              <div className="noticeboard-empty">No notices found for this trust.</div>
            ) : null}

            {!loading && !error
              ? paginatedNotices.map((notice) => (
                  <button
                    key={notice.id}
                    type="button"
                    className={selectedNotice?.id === notice.id ? "noticeboard-list-card active" : "noticeboard-list-card"}
                    onClick={() => openNotice(notice.id)}
                  >
                    <div className="noticeboard-list-icon">{String(notice.name || "N").slice(0, 1).toUpperCase()}</div>
                    <div className="noticeboard-list-copy">
                      <strong>{notice.name}</strong>
                      <span>{formatDate(notice.created_at)}</span>
                    </div>
                  </button>
                ))
              : null}

            {!loading && !error && visibleNotices.length > 0 ? (
              <div className="noticeboard-pagination">
                <button type="button" className="noticeboard-page-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>
                  Prev
                </button>
                <span>
                  Page {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  className="noticeboard-page-btn"
                  disabled={currentPage === totalPages}
                  onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                >
                  Next
                </button>
              </div>
            ) : null}
          </div>
        </aside>
        ) : null}

        {showDetailPane ? (
        <div className="noticeboard-detail-pane">
          {showMobileDetailScreen ? (
            <button type="button" className="noticeboard-mobile-back" onClick={() => navigate("/quick-access/noticeboard")}>
              <ArrowLeft size={16} />
              <span>Back to notices</span>
            </button>
          ) : null}
          {detailLoading ? <div className="noticeboard-empty noticeboard-detail-card">Loading notice details...</div> : null}
          {!detailLoading && detailError ? <div className="noticeboard-error noticeboard-detail-card">{detailError}</div> : null}
          {!detailLoading && !detailError && !selectedNotice ? (
            <div className="noticeboard-empty noticeboard-detail-card">Select a notice to view details.</div>
          ) : null}

          {!detailLoading && selectedNotice ? (
            <article className="noticeboard-detail-card noticeboard-unified-card">
              <div className="noticeboard-hero-card">
                <div className="noticeboard-hero-avatar">{String(selectedNotice.name || "N").slice(0, 1).toUpperCase()}</div>
                <div className="noticeboard-hero-copy">
                  <h3>{selectedNotice.name}</h3>
                  <div className="noticeboard-hero-actions">
                    <span className={`noticeboard-status-pill ${selectedNotice.status}`}>{selectedNotice.status}</span>
                    <button type="button" className="noticeboard-view-btn" onClick={openNoticeDetailModal}>
                      View Details
                    </button>
                  </div>
                </div>
                <div className="noticeboard-card-menu">
                  <button
                    type="button"
                    className="noticeboard-pencil-btn"
                    onClick={() => setOpenActionMenuId((value) => (value === selectedNotice.id ? "" : selectedNotice.id))}
                    disabled={!permissions.can_edit && !permissions.can_delete}
                  >
                    <Pencil size={14} />
                  </button>
                  {openActionMenuId === selectedNotice.id ? (
                    <div className="noticeboard-action-menu">
                      <button type="button" onClick={() => startEditNotice(selectedNotice)} disabled={!permissions.can_edit}>
                        Edit Details
                      </button>
                      <button type="button" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                        {String(selectedNotice.status || "").toLowerCase() === "active" ? "Set Paused" : "Set Active"}
                      </button>
                      <button type="button" className="danger" onClick={handleDeleteNotice} disabled={!permissions.can_delete}>
                        Delete
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
              <h4>Notice Details</h4>
              <div className="noticeboard-detail-grid noticeboard-attachment-summary-grid">
                <div className="noticeboard-detail-box">
                  <span>Name</span>
                  <strong>{selectedNotice.name}</strong>
                </div>
                <div className="noticeboard-detail-box">
                  <span>Status</span>
                  <strong>{selectedNotice.status}</strong>
                </div>
                <div className="noticeboard-detail-box">
                  <span>Type</span>
                  <strong>{selectedNotice.type}</strong>
                </div>
                <div className="noticeboard-detail-box">
                  <span>Created Date</span>
                  <strong>{formatDate(selectedNotice.created_at)}</strong>
                </div>
                <div className="noticeboard-detail-box noticeboard-wide-box">
                  <span>Date Range</span>
                  <strong>
                    {formatDate(selectedNotice.start_date)} to {formatDate(selectedNotice.end_date)}
                  </strong>
                </div>
                <div className="noticeboard-detail-box noticeboard-wide-box">
                  <span>Description</span>
                  <p>{selectedNotice.description || "No description added."}</p>
                </div>
              </div>
              <h4 className="noticeboard-section-title">Attachment Summary</h4>
              <div className="noticeboard-detail-grid">
                <div className="noticeboard-detail-box">
                  <span>Total Attachments</span>
                  <strong>{parsedAttachments.length}</strong>
                </div>
                {hasImageAttachments ? (
                  <div className="noticeboard-detail-box noticeboard-wide-box">
                    <span>Image Preview</span>
                    <div className="noticeboard-attachment-preview-grid">
                      {imageAttachments.map((item, index) => (
                        <div key={`${item.url || item.value}-${index}`} className="noticeboard-attachment-preview-card">
                          <img src={item.previewUrl || item.url || item.value} alt={item.name} className="noticeboard-attachment-preview-image" loading="lazy" decoding="async" />
                          <div className="noticeboard-attachment-meta">
                            <strong>{item.name}</strong>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {hasDocumentAttachments ? (
                  <div className="noticeboard-detail-box noticeboard-wide-box">
                    <span>Other Attachments</span>
                    <div className="noticeboard-file-list">
                      {documentAttachments.map((item, index) => (
                        <a
                          key={`${item.url || item.value}-${index}`}
                          className="noticeboard-file-card"
                          href={item.url || item.value}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Paperclip size={16} />
                          <div className="noticeboard-file-copy">
                            <strong title={item.name}>{item.name}</strong>
                            <span>{item.isPdf ? "PDF attachment" : "Open attachment"}</span>
                          </div>
                          {item.sizeKb ? <small>{formatAttachmentSize(item.sizeKb)}</small> : null}
                        </a>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </article>
          ) : null}
        </div>
        ) : null}
      </div>
      )
      ) : null}

      {isDetailModalOpen && selectedNotice ? (
        <div className="noticeboard-detail-modal" role="dialog" aria-modal="true" aria-label="Notice details preview" onClick={closeNoticeDetailModal}>
          <div className="noticeboard-detail-modal-card" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="noticeboard-detail-modal-close" onClick={closeNoticeDetailModal} aria-label="Close notice preview">
              <X size={16} />
            </button>

            <div className="noticeboard-detail-modal-head">
              <div className="noticeboard-detail-modal-avatar">{String(selectedNotice.name || "N").slice(0, 1).toUpperCase()}</div>
              <div className="noticeboard-detail-modal-copy">
                <span className={`noticeboard-status-pill ${selectedNotice.status}`}>{selectedNotice.status}</span>
                <h3>{selectedNotice.name}</h3>
                <p>{selectedNotice.description || "No description added."}</p>
              </div>
            </div>

            <div className="noticeboard-detail-modal-grid">
              <div className="noticeboard-detail-modal-box">
                <span>Type</span>
                <strong>{selectedNotice.type}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Created</span>
                <strong>{formatDate(selectedNotice.created_at)}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>Start</span>
                <strong>{formatDate(selectedNotice.start_date)}</strong>
              </div>
              <div className="noticeboard-detail-modal-box">
                <span>End</span>
                <strong>{formatDate(selectedNotice.end_date)}</strong>
              </div>
              <div className="noticeboard-detail-modal-box noticeboard-detail-modal-wide">
                <span>Attachments</span>
                <strong>{parsedAttachments.length}</strong>
              </div>
            </div>

            {hasImageAttachments ? (
              <div className="noticeboard-detail-modal-block">
                <span>Images</span>
                <div className="noticeboard-detail-modal-images">
                  {imageAttachments.map((item, index) => (
                    <div key={`${item.url || item.value}-${index}`} className="noticeboard-detail-modal-image-card">
                      <img src={item.previewUrl || item.url || item.value} alt={item.name} loading="lazy" decoding="async" />
                      <small title={item.name}>{item.name}</small>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {hasDocumentAttachments ? (
              <div className="noticeboard-detail-modal-block">
                <span>Files</span>
                <div className="noticeboard-detail-modal-files">
                  {documentAttachments.map((item, index) => (
                    <a
                      key={`${item.url || item.value}-${index}`}
                      href={item.url || item.value}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Paperclip size={14} />
                      <strong title={item.name}>{item.name}</strong>
                    </a>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

    </section>
  );
}

export default NoticeboardWorkspace;
