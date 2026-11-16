import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Download, FileText, Image as ImageIcon, Paperclip, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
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
import "./NoticeboardCreate.css";
import "./NoticeboardDesktop.css";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

const initialForm = {
  name: "",
  description: "",
  type: "vip",
  status: "active",
  startDate: "",
  endDate: "",
  attachments: []
};

const MAX_ATTACHMENTS = 10;
const MAX_IMAGE_BYTES = 25 * 1024;
const MAX_PDF_BYTES = 30 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png"]);
const ALLOWED_DOC_TYPES = new Set(["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]);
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
  if (ALLOWED_DOC_TYPES.has(file.type)) {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error("PDF/DOC files must be 30MB or smaller.");
    }

    const ext = String(file.name || "").toLowerCase().endsWith(".docx")
      ? "docx"
      : String(file.name || "").toLowerCase().endsWith(".doc")
        ? "doc"
        : "pdf";
    const value = await blobToDataUrl(file);
    return {
      name: renameWithExtension(file.name, ext),
      value,
      url: value,
      isDataUrl: true,
      isImage: false,
      mimeType: file.type,
      sizeKb: Number((file.size / 1024).toFixed(2)),
      previewUrl: ""
    };
  }

  if (!String(file.type || "").startsWith("image/")) {
    throw new Error("Only JPG, JPEG, PNG images, PDF and DOC/DOCX files are allowed.");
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

function noticeWhenLabel(notice) {
  const when = classifyNotice(notice);
  return when === "past" ? "Past" : when === "upcoming" ? "Upcoming" : "Showing now";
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

const SORT_OPTIONS = [
  { value: "name_asc", label: "Name A\u2013Z" },
  { value: "name_desc", label: "Name Z\u2013A" },
  { value: "newest", label: "Latest first" },
  { value: "oldest", label: "Oldest first" }
];

function CustomSortSelect({ value, onChange }) {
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

  const selected = SORT_OPTIONS.find((option) => option.value === value) || SORT_OPTIONS[0];

  return (
    <div ref={rootRef}>
      <button type="button" className="nb3-sort-btn" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}>
        <span>{selected.label}</span>
        <ChevronDown size={13} />
      </button>
      {open ? (
        <ul className="nb3-sort-panel" role="listbox">
          {SORT_OPTIONS.map((option) => (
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

function NoticeboardWorkspace({ onCreateModeChange, closeSignal = 0, openSignal = 0 }) {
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
  const [activeTab, setActiveTab] = useState("all");
  const [activeStatusFilter, setActiveStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("name_asc");
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(() => !cachedList);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [previewImage, setPreviewImage] = useState(null);
  const [previewAttachment, setPreviewAttachment] = useState(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [permissions, setPermissions] = useState(() => cachedList?.permissions || DEFAULT_PERMISSIONS);
  const [totalSizeKb, setTotalSizeKb] = useState(() => Number(cachedList?.totalSizeKb) || 0);
  const [editingNoticeId, setEditingNoticeId] = useState("");
  const [openActionMenuId, setOpenActionMenuId] = useState("");
  const [formState, setFormState] = useState(initialForm);
  const [isDragActive, setIsDragActive] = useState(false);
  const themeColor = useLoaderColor();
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
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setPreviewImage(null);
        setPreviewAttachment(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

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
      if (!search) {
        setTotalSizeKb(Number(payload.totalSizeKb) || 0);
      }
      primeCachedQuery(
        initialListCacheKey,
        {
          data: nextNotices,
          permissions: payload.permissions || DEFAULT_PERMISSIONS,
          totalSizeKb: Number(payload.totalSizeKb) || 0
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
      setTotalSizeKb(Number(cachedPayload.totalSizeKb) || 0);
    }
    loadNotices();
  }, [trustId, userId, search, sortBy]);

  useEffect(() => {
    const loadSummary = async () => {
      if (!trustId) return;
      try {
        const payload = await fetchNoticeboard({ trustId, userId, search: "", sortBy: "name_asc" });
        setTotalSizeKb(Number(payload.totalSizeKb) || 0);
      } catch {
        // keep previous total
      }
    };

    loadSummary();
  }, [trustId, userId]);

  const visibleNotices = useMemo(() => {
    const noticesInSelectedTab = notices.filter((item) => activeTab === "all" || classifyNotice(item) === activeTab);

    return noticesInSelectedTab.filter((item) => {
      const status = String(item.status || "").toLowerCase();

      if (activeStatusFilter === "active" && status !== "active") {
        return false;
      }

      if (activeStatusFilter === "paused" && status !== "paused" && status !== "inactive") {
        return false;
      }

      return true;
    });
  }, [activeStatusFilter, activeTab, notices]);

  const totalPages = Math.max(1, Math.ceil(visibleNotices.length / ITEMS_PER_PAGE));
  const paginatedNotices = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return visibleNotices.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [currentPage, visibleNotices]);

  const tabScopedCounts = useMemo(() => {
    const noticesInSelectedTab = notices.filter((item) => activeTab === "all" || classifyNotice(item) === activeTab);
    return {
      general: noticesInSelectedTab.filter((item) => String(item.type || "").toLowerCase() === "general").length,
      vip: noticesInSelectedTab.filter((item) => String(item.type || "").toLowerCase() === "vip").length,
      active: noticesInSelectedTab.filter((item) => String(item.status || "").toLowerCase() === "active").length,
      paused: noticesInSelectedTab.filter((item) => {
        const status = String(item.status || "").toLowerCase();
        return status === "paused" || status === "inactive";
      }).length
    };
  }, [activeTab, notices]);

  const tabCounts = useMemo(() => buildTabCounts(notices), [notices]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeStatusFilter, activeTab, search, sortBy]);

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

  useEffect(() => {
    onCreateModeChange?.(isCreateOpen, Boolean(editingNoticeId));
  }, [isCreateOpen, editingNoticeId, onCreateModeChange]);

  const openSignalRef = useRef(openSignal);
  useEffect(() => {
    if (openSignalRef.current === openSignal) return;
    openSignalRef.current = openSignal;
    openCreatePanel();
  }, [openSignal]);

  const closeSignalRef = useRef(closeSignal);
  useEffect(() => {
    if (closeSignalRef.current === closeSignal) return;
    closeSignalRef.current = closeSignal;
    if (isCreateOpen && !saving) {
      setFormState(initialForm);
      setIsCreateOpen(false);
      setEditingNoticeId("");
      setError("");
    }
  }, [closeSignal, isCreateOpen, saving]);

  const openNotice = (id) => {
    navigate("/quick-access/noticeboard", { state: { trustId, selectedNoticeId: id } });
  };

  const openImagePreview = (item) => {
    if (!item?.isImage) return;
    setPreviewImage(item);
  };

  const closeImagePreview = () => {
    setPreviewImage(null);
  };

  const openAttachmentPreview = (item) => {
    if (!item) return;
    setPreviewAttachment(item);
  };

  const closeAttachmentPreview = () => {
    setPreviewAttachment(null);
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
      setUploadingAttachment(true);
      const remainingSlots = Math.max(0, MAX_ATTACHMENTS - formState.attachments.length);
      const parsed = await Promise.all(files.slice(0, remainingSlots).map((file) => normalizeAttachmentFile(file)));
      setFormState((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...parsed]
      }));
      setError("");
    } catch (err) {
      setError(err.message || "Unable to read selected file.");
    } finally {
      setUploadingAttachment(false);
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
  const selectedNoticeTotalSizeKb = useMemo(
    () => {
      const attachmentSum = parsedAttachments.reduce((sum, item) => {
        const size = Number(item?.sizeKb);
        return Number.isFinite(size) && size > 0 ? sum + size : sum;
      }, 0);
      const storedTotal = Number(selectedNotice?.size);
      return attachmentSum > 0 ? attachmentSum : Number.isFinite(storedTotal) && storedTotal > 0 ? storedTotal : 0;
    },
    [parsedAttachments, selectedNotice?.size]
  );
  const hasImageAttachments = imageAttachments.length > 0;
  const hasDocumentAttachments = documentAttachments.length > 0;
  const scopedNoticeCount = notices.filter((item) => activeTab === "all" || classifyNotice(item) === activeTab).length;
  const selectedIsPaused = selectedNotice ? selectedNotice.status === "paused" || selectedNotice.status === "inactive" : false;
  const selectedWhen = selectedNotice ? classifyNotice(selectedNotice) : "current";
  const selectedWhenLabel = selectedWhen === "past" ? "Ended" : selectedWhen === "upcoming" ? "Starts soon" : "Showing now";
  const editBtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const canSaveNotice = Boolean(formState.name.trim()) && !saving;
  const saveNoticeStyle = themeColor && canSaveNotice ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const showMobileDetailScreen = isMobileLayout && !isCreateOpen && Boolean(selectedNoticeRouteId);
  const showListPane = !showMobileDetailScreen;
  const showDetailPane = !isMobileLayout || showMobileDetailScreen;

  return (
    <section className="noticeboard-workspace">
      {isCreateOpen ? (
        <section className="nb2-page">
          <form className="nb2-card" onSubmit={handleCreate}>
            <div className="nb2-body">
              <div className="nb2-head">
                <span className="nb2-head-icon" aria-hidden="true">
                  <FileText size={18} />
                </span>
                <div>
                  <h3>{editingNoticeId ? "Edit notice" : "Post a notice"}</h3>
                  <p>It will show on your noticeboard for members.</p>
                </div>
                <button type="submit" className="nb2-save nb2-save-top" style={saveNoticeStyle} disabled={!canSaveNotice}>
                  {saving ? (
                    uploadingAttachment ? "Processing..." : "Saving..."
                  ) : (
                    <>
                      <span className="nb2-save-full">{editingNoticeId ? "Save changes" : "Save notice"}</span>
                      <span className="nb2-save-short">Save</span>
                    </>
                  )}
                </button>
              </div>

              <label className="nb2-field">
                <span>
                  Notice title <b>*</b>
                </span>
                <input
                  type="text"
                  placeholder="e.g. Diwali holiday"
                  value={formState.name}
                  onChange={(event) => setFormState((prev) => ({ ...prev, name: event.target.value }))}
                />
              </label>

              <label className="nb2-field">
                <span>
                  Description <i>(optional)</i>
                </span>
                <textarea
                  rows={4}
                  placeholder="Write the details members should know"
                  value={formState.description}
                  onChange={(event) => setFormState((prev) => ({ ...prev, description: event.target.value }))}
                />
              </label>

              <div className="nb2-row">
                <label className="nb2-field">
                  <span>Show from</span>
                  <input
                    type="date"
                    value={formState.startDate}
                    onChange={(event) => setFormState((prev) => ({ ...prev, startDate: event.target.value }))}
                  />
                </label>
                <label className="nb2-field">
                  <span>Show until</span>
                  <input
                    type="date"
                    value={formState.endDate}
                    onChange={(event) => setFormState((prev) => ({ ...prev, endDate: event.target.value }))}
                  />
                </label>
              </div>

              <div className="nb2-attach">
                <div className="nb2-attach-head">
                  <span>
                    Attachments <i>(optional)</i>
                  </span>
                  <em>
                    {formState.attachments.length} of {MAX_ATTACHMENTS}
                  </em>
                </div>
                <label
                  className={isDragActive ? "nb2-drop drag-active" : "nb2-drop"}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setIsDragActive(true);
                  }}
                  onDragLeave={() => setIsDragActive(false)}
                  onDrop={handleDrop}
                >
                  <span className="nb2-drop-icon" aria-hidden="true">
                    <Upload size={16} />
                  </span>
                  <strong>
                    Drag files here or <u>choose files</u>
                  </strong>
                  <small>JPG, PNG or PDF</small>
                  <input type="file" accept=".jpg,.jpeg,.png,.pdf,.doc,.docx,.webp,.jfif" multiple onChange={handleFileChange} hidden />
                </label>

                {formState.attachments.length > 0 ? (
                  <div className="nb2-files">
                    {uploadingAttachment ? <p className="nb2-processing" aria-live="polite">Processing attachments...</p> : null}
                    {formState.attachments.map((item, index) => (
                      <div key={`${item.name}-${index}`} className="nb2-file">
                        <span className="nb2-file-media">
                          {item.isImage && item.previewUrl ? <img src={item.previewUrl} alt={item.name} /> : <Paperclip size={16} />}
                        </span>
                        <span className="nb2-file-copy">
                          {item.isImage ? <strong>Photo</strong> : <strong title={item.name}>{item.name}</strong>}
                          {item.sizeKb || !item.isImage ? <small>{item.sizeKb ? formatAttachmentSize(item.sizeKb) : item.isPdf ? "PDF attachment" : "Attachment"}</small> : null}
                        </span>
                        <button type="button" onClick={() => removeAttachment(index)} aria-label={`Remove ${item.name}`}>
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                <p className="nb2-help">
                  Up to 10 files. Photos are made smaller automatically (about 25 KB). PDF and DOC/DOCX files can be up to 30 MB.
                </p>
              </div>

              {error ? <p className="nb2-error" role="alert">{error}</p> : null}
            </div>

          </form>
        </section>
      ) : null}

      {!isCreateOpen ? (
        <div className="nb3-shell">
          {!isMobileLayout || !showMobileDetailScreen ? (
          <aside className="nb3-side">
            <div className="nb3-stats">
              <div className="nb3-stat blue">
                <span>All notices</span>
                <strong>{tabCounts.all}</strong>
              </div>
              <div className="nb3-stat amber">
                <span>Total size</span>
                <strong>{formatAttachmentSize(totalSizeKb) || "0 KB"}</strong>
              </div>
            </div>

            <div className="nb3-group">
              <span className="nb3-group-label">When</span>
              <div className="nb3-seg" role="tablist" aria-label="When">
                {[
                  { key: "all", label: "All", count: tabCounts.all },
                  { key: "past", label: "Past", count: tabCounts.past },
                  { key: "current", label: "Now", count: tabCounts.current },
                  { key: "upcoming", label: "Soon", count: tabCounts.upcoming }
                ].map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={activeTab === tab.key} className={activeTab === tab.key ? "on" : ""} onClick={() => setActiveTab(tab.key)}>
                    {tab.label} <em>{tab.count}</em>
                  </button>
                ))}
              </div>
            </div>

            <div className="nb3-group">
              <span className="nb3-group-label">Status</span>
              <div className="nb3-seg" role="tablist" aria-label="Status">
                {[
                  { key: "all", label: "All", count: scopedNoticeCount },
                  { key: "active", label: "Active", count: tabScopedCounts.active },
                  { key: "paused", label: "Paused", count: tabScopedCounts.paused }
                ].map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={activeStatusFilter === tab.key} className={activeStatusFilter === tab.key ? "on" : ""} onClick={() => setActiveStatusFilter(tab.key)}>
                    {tab.label} <em>{tab.count}</em>
                  </button>
                ))}
              </div>
            </div>

            {isMobileLayout ? (
              <>
                <label className="nb3-search wide">
                  <Search size={16} />
                  <input type="search" placeholder="Search notice" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="nb3-tools">
                  <div className="nb3-sort">
                    <CustomSortSelect value={sortBy} onChange={setSortBy} />
                  </div>
                  <button type="button" className="nb3-add-btn" style={editBtnStyle} onClick={openCreatePanel} disabled={!permissions.can_add}>
                    <Plus size={14} />
                    Add notice
                  </button>
                </div>
              </>
            ) : (
              <div className="nb3-filter-row">
                <label className="nb3-search">
                  <Search size={14} />
                  <input type="search" placeholder="Search notice" value={search} onChange={(event) => setSearch(event.target.value)} />
                </label>
                <div className="nb3-sort">
                  <CustomSortSelect value={sortBy} onChange={setSortBy} />
                </div>
              </div>
            )}

            <div className="nb3-list">
              {loading ? <p className="nb3-empty">Loading notices...</p> : null}
              {!loading && error ? <p className="nb3-error">{error}</p> : null}
              {!loading && !error && visibleNotices.length === 0 ? <p className="nb3-empty">No notices found.</p> : null}
              {!loading && !error
                ? paginatedNotices.map((notice, index) => {
                    const paused = notice.status === "paused" || notice.status === "inactive";
                    const tone = ["blue", "beige", "green"][index % 3];
                    return (
                      <button key={notice.id} type="button" className={!isMobileLayout && selectedNotice?.id === notice.id ? "nb3-item active" : "nb3-item"} onClick={() => openNotice(notice.id)}>
                        <span className={`nb3-letter ${tone}`}>{String(notice.name || "N").slice(0, 1).toUpperCase()}</span>
                        <span className="nb3-item-copy">
                          <strong>{notice.name}</strong>
                          <small>{isMobileLayout ? `${formatDate(notice.created_at)} · ${noticeWhenLabel(notice)}` : formatDate(notice.created_at)}</small>
                        </span>
                        <span className={paused ? "nb3-pill paused" : "nb3-pill live"}>{paused ? "Paused" : "Active"}</span>
                        {isMobileLayout ? <ChevronRight size={16} className="nb3-chev" /> : null}
                      </button>
                    );
                  })
                : null}
            </div>

            {!loading && !error && visibleNotices.length > 0 ? (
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
              <button type="button" className="nb3-back-link" onClick={() => navigate("/quick-access/noticeboard")}>
                <ChevronLeft size={15} />
                Back to notices
              </button>
            ) : null}
            {detailLoading ? <div className="nb3-card nb3-empty">Loading notice details...</div> : null}
            {!detailLoading && detailError ? <div className="nb3-card nb3-error">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedNotice ? <div className="nb3-card nb3-empty">Select a notice to view details.</div> : null}
            {!detailLoading && selectedNotice ? (
              <>
                <section className="nb3-hero">
                  <span className="nb3-hero-avatar">{String(selectedNotice.name || "N").slice(0, 1).toUpperCase()}</span>
                  <div className="nb3-hero-copy">
                    <h3>{selectedNotice.name}</h3>
                    <div className="nb3-chips">
                      <span className={selectedIsPaused ? "nb3-chip paused" : "nb3-chip live"}>
                        <i />
                        {selectedIsPaused ? "Paused" : "Active"}
                      </span>
                      <span className="nb3-chip">{selectedWhenLabel}</span>
                    </div>
                  </div>
                  <div className="nb3-hero-actions">
                    <button type="button" className="nb3-btn light" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                      {selectedIsPaused ? "Activate" : "Pause"}
                    </button>
                    <button type="button" className="nb3-btn primary" style={editBtnStyle} onClick={() => startEditNotice(selectedNotice)} disabled={!permissions.can_edit}>
                      <Pencil size={13} />
                      Edit
                    </button>
                    <button type="button" className="nb3-btn danger" onClick={handleDeleteNotice} disabled={!permissions.can_delete} aria-label="Delete notice">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </section>

                <section className="nb3-card">
                  <div className="nb3-card-head">
                    <span className="nb3-card-icon blue">
                      <FileText size={15} />
                    </span>
                    <h4>Notice details</h4>
                  </div>
                  <div className="nb3-details">
                    <div className="nb3-detail">
                      <span>Shown on the board</span>
                      <strong>
                        {formatDate(selectedNotice.start_date)} to {formatDate(selectedNotice.end_date)}
                      </strong>
                    </div>
                    <div className="nb3-detail">
                      <span>Created</span>
                      <strong>{formatDate(selectedNotice.created_at)}</strong>
                    </div>
                    <div className="nb3-detail wide">
                      <span>Description</span>
                      <p className={selectedNotice.description ? "" : "empty"}>{selectedNotice.description || "No description added."}</p>
                    </div>
                  </div>
                </section>

                <section className="nb3-card">
                  <div className="nb3-card-head">
                    <span className="nb3-card-icon teal">
                      <Paperclip size={15} />
                    </span>
                    <h4>Attachments</h4>
                    <em className="nb3-card-meta">
                      {parsedAttachments.length} {parsedAttachments.length === 1 ? "file" : "files"}
                      {selectedNoticeTotalSizeKb ? ` · ${formatAttachmentSize(selectedNoticeTotalSizeKb)}` : ""}
                    </em>
                  </div>
                  {parsedAttachments.length === 0 ? (
                    <p className="nb3-detail-empty">No attachments added.</p>
                  ) : (
                    <div className="nb3-files">
                      {parsedAttachments.map((item, index) => (
                        <div key={`${item.url || item.value}-${index}`} className="nb3-file">
                          <div className="nb3-file-thumb">
                            {item.isImage && (item.previewUrl || item.url || item.value) ? (
                              <img src={item.previewUrl || item.url || item.value} alt={item.name} loading="lazy" decoding="async" />
                            ) : (
                              <>
                                <Paperclip size={22} />
                                <span>{item.isPdf ? "PDF" : "File"}</span>
                              </>
                            )}
                          </div>
                          {item.isImage ? <strong>Photo</strong> : <strong title={item.name}>{item.name}</strong>}
                          {item.sizeKb || !item.isImage ? <small>{item.sizeKb ? formatAttachmentSize(item.sizeKb) : item.isPdf ? "PDF attachment" : "Attachment"}</small> : null}
                          <button type="button" onClick={() => (item.isImage ? openImagePreview(item) : openAttachmentPreview(item))}>
                            Open
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            ) : null}
          </div>
          ) : null}
        </div>
      ) : null}

      {previewImage ? (
        <div className="nb4-overlay" role="dialog" aria-modal="true" aria-label="Photo preview" onClick={closeImagePreview}>
          <div className="nb4-modal" onClick={(event) => event.stopPropagation()}>
            <div className="nb4-head">
              <span className="nb4-head-icon" aria-hidden="true">
                <ImageIcon size={16} />
              </span>
              <div className="nb4-head-copy">
                <strong>Photo</strong>
                <small>{previewImage.sizeKb ? `Image · ${formatAttachmentSize(previewImage.sizeKb)}` : "Image"}</small>
              </div>
              <a className="nb4-btn" href={previewImage.previewUrl || previewImage.url || previewImage.value} download={previewImage.name || "photo"} target="_blank" rel="noopener noreferrer">
                <Download size={14} />
                Download
              </a>
              <button type="button" className="nb4-close" onClick={closeImagePreview} aria-label="Close photo preview">
                <X size={16} />
              </button>
            </div>
            <div className="nb4-body">
              <img src={previewImage.previewUrl || previewImage.url || previewImage.value} alt="Photo preview" />
            </div>
          </div>
        </div>
      ) : null}

      {previewAttachment ? (
        <div
          className="noticeboard-image-preview-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Attachment preview"
          onClick={closeAttachmentPreview}
        >
          <div className="noticeboard-image-preview-card" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="noticeboard-image-preview-close" onClick={closeAttachmentPreview} aria-label="Close attachment preview">
              <X size={16} />
            </button>
            <div className="noticeboard-image-preview-head">
              <strong>{previewAttachment.name || "Attachment preview"}</strong>
              {previewAttachment.sizeKb ? <span>{formatAttachmentSize(previewAttachment.sizeKb)}</span> : null}
            </div>
            <div className="noticeboard-image-preview-body">
              {previewAttachment.isPdf ? (
                <iframe
                  title={previewAttachment.name || "PDF attachment"}
                  src={previewAttachment.url || previewAttachment.value}
                  className="noticeboard-attachment-preview-frame"
                />
              ) : previewAttachment.isDoc ? (
                <div className="noticeboard-document-preview-card">
                  <div className="noticeboard-document-preview-icon">
                    <Paperclip size={22} />
                  </div>
                  <div className="noticeboard-document-preview-copy">
                    <strong>{previewAttachment.name || "Document"}</strong>
                    <span>{previewAttachment.sizeKb ? formatAttachmentSize(previewAttachment.sizeKb) : "DOC / DOCX file"}</span>
                  </div>
                  <button
                    type="button"
                    className="noticeboard-document-preview-btn"
                    onClick={() => window.open(previewAttachment.url || previewAttachment.value, "_blank", "noopener,noreferrer")}
                  >
                    Open File
                  </button>
                </div>
              ) : (
                <img
                  src={previewAttachment.previewUrl || previewAttachment.url || previewAttachment.value}
                  alt={previewAttachment.name || "Attachment preview"}
                />
              )}
            </div>
          </div>
        </div>
      ) : null}

    </section>
  );
}

export default NoticeboardWorkspace;




