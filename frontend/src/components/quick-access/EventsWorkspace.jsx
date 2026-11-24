import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Download, Eye, FileText, Image as ImageIcon, MapPin, Paperclip, Pencil, Plus, Search, Trash2, Upload, UploadCloud, X } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  createEvent,
  deleteEvent,
  fetchEventById,
  fetchEventsByTrust,
  updateEvent,
  updateEventStatus
} from "../../services/eventsService";
import { parseAttachmentItem, readFileAsDataUrl, serializeAttachmentItem } from "../../utils/attachmentUtils";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./EventsWorkspace.css";
import "./EventsForm.css";
import "./NoticeboardDesktop.css";
import { readableTextOn } from "../../utils/loaderTheme";
import { useLoaderColor } from "../../utils/useLoaderColor";

const EVENT_TYPES = ["general", "vip"];
const EVENT_STATUSES = ["active", "paused"];
const DEFAULT_START_TIME = "07:00";
const DEFAULT_END_TIME = "20:00";
const MAX_EVENT_IMAGE_ATTACHMENTS = 3;
const MAX_EVENT_IMAGE_SIZE_BYTES = 20 * 1024;
const MAX_EVENT_DOC_SIZE_BYTES = 30 * 1024 * 1024;
const EVENT_PAGE_SIZE = 10;
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const EVENTS_CACHE_TTL_MS = 15 * 60 * 1000;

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

function toUiStatus(value) {
  return String(value || "").toLowerCase() === "active" ? "active" : "paused";
}

function toDbStatus(value) {
  return String(value || "").toLowerCase() === "active" ? "active" : "inactive";
}

function toUiType(value) {
  return String(value || "").toLowerCase() === "vip" ? "vip" : "general";
}

const SORT_OPTIONS = [
  { value: "start_date", label: "Start date" },
  { value: "end_date", label: "End date" },
  { value: "name_asc", label: "Name A\u2013Z" },
  { value: "name_desc", label: "Name Z\u2013A" }
];

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function formatTime(value) {
  if (!value) return "-";
  return String(value).slice(0, 5);
}

function getDateSortValue(value) {
  if (!value) return "";
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "";
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseDateValue(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) };
}

function parseTimeValue(value, fallback = "00:00") {
  const raw = String(value || fallback).trim().slice(0, 5);
  const match = raw.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function toTimestamp(dateValue, timeValue, fallbackTime) {
  const datePart = parseDateValue(dateValue);
  const timePart = parseTimeValue(timeValue, fallbackTime);
  if (!datePart || !timePart) return null;
  return new Date(datePart.year, datePart.month, datePart.day, timePart.hour, timePart.minute, 0, 0).getTime();
}

function isImageAttachment(item = {}) {
  const value = String(item?.value || "").toLowerCase();
  const name = String(item?.name || "").toLowerCase();
  if (value.startsWith("data:image/")) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i.test(name);
}

function isImageFile(file) {
  const type = String(file?.type || "").toLowerCase();
  return type === "image/png" || type === "image/jpeg" || type === "image/jpg";
}

function isDocFile(file) {
  const type = String(file?.type || "").toLowerCase();
  return (
    type === "application/pdf" ||
    type === "application/msword" ||
    type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
}

function getDocExtension(fileName = "") {
  const name = String(fileName || "").toLowerCase();
  if (name.endsWith(".docx")) return "docx";
  if (name.endsWith(".doc")) return "doc";
  return "pdf";
}

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Unable to process selected image."));
    };
    image.src = objectUrl;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

async function compressImageToLimit(file, maxBytes) {
  if ((file?.size || 0) <= maxBytes) return { file };

  const image = await loadImageFromFile(file);
  const baseWidth = Math.max(1, image.naturalWidth || image.width || 1);
  const baseHeight = Math.max(1, image.naturalHeight || image.height || 1);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;

  for (let scaleStep = 0; scaleStep < 9; scaleStep += 1) {
    const scale = Math.pow(0.82, scaleStep);
    const targetWidth = Math.max(160, Math.round(baseWidth * scale));
    const targetHeight = Math.max(160, Math.round(baseHeight * scale));
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    context.clearRect(0, 0, targetWidth, targetHeight);
    context.drawImage(image, 0, 0, targetWidth, targetHeight);

    for (let quality = 0.82; quality >= 0.2; quality -= 0.08) {
      const blob = await canvasToBlob(canvas, "image/jpeg", Number(quality.toFixed(2)));
      if (blob && blob.size <= maxBytes) {
        return {
          file: new File([blob], `${String(file.name || "event").replace(/\.[^.]+$/, "")}.jpg`, {
            type: "image/jpeg"
          })
        };
      }
    }
  }

  return null;
}

function buildAttachmentMeta(rawItems = []) {
  const parsed = (rawItems || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean);
  return {
    count: parsed.length,
    images: parsed.filter(isImageAttachment),
    totalSizeKb: parsed.reduce((sum, item) => sum + (Number(item.sizeKb) || 0), 0)
  };
}

function formatAttachmentSize(sizeKb) {
  const size = Number(sizeKb);
  if (!Number.isFinite(size) || size <= 0) return "";
  if (size >= 1024) return `${(size / 1024).toFixed(2)} MB`;
  return `${size.toFixed(size >= 100 ? 0 : 2)} KB`;
}

function createInitialForm() {
  return {
    title: "",
    description: "",
    attachments: [],
    location: "",
    startEventDate: "",
    startTime: DEFAULT_START_TIME,
    endTime: DEFAULT_END_TIME,
    endEventDate: "",
    type: "vip",
    status: "active"
  };
}

function eventWhenLabel(event, now) {
  const start = toTimestamp(event?.startEventDate, event?.startTime, "00:00");
  const end = toTimestamp(event?.endEventDate || event?.startEventDate, event?.endTime, "23:59");
  if (end !== null && end < now) return "Ended";
  if (start !== null && start > now) return "Upcoming";
  return "Happening now";
}

function EventsSortSelect({ value, onChange }) {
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

export default function EventsWorkspace() {
  const navigate = useNavigate();
  const location = useLocation();
  const { eventId } = useParams();
  const trust = useMemo(() => getSelectedTrust(), []);
  const trustId = trust?.id || "";
  const routeState = useMemo(() => ({ trustId }), [trustId]);
  const userId = useMemo(() => getUserId(), []);
  const isCreateRoute = location.pathname === "/quick-access/events/create_event";
  const isEditRoute = location.pathname === "/quick-access/events/edit_details";
  const isFormRoute = isCreateRoute || isEditRoute;
  const routeEditEventId = new URLSearchParams(location.search).get("id") || "";
  const cachedList = useMemo(() => peekCachedQuery(`events:list:${trustId}:${userId}`), [trustId, userId]);

  const [events, setEvents] = useState(() => cachedList?.data || []);
  const [loading, setLoading] = useState(() => !cachedList);
  const [error, setError] = useState("");
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [selectedEventId, setSelectedEventId] = useState("");
  const [editingEventId, setEditingEventId] = useState("");
  const [activeEventMenuId, setActiveEventMenuId] = useState("");
  const [updatingEventId, setUpdatingEventId] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [attachmentDragOver, setAttachmentDragOver] = useState(false);
  const [attachmentWarning, setAttachmentWarning] = useState("");
  const [previewEvent, setPreviewEvent] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [statusTab, setStatusTab] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [listSearch, setListSearch] = useState("");
  const [sortBy, setSortBy] = useState("start_date");
  const [currentPage, setCurrentPage] = useState(1);
  const [formError, setFormError] = useState("");
  const themeColor = useLoaderColor();
  const [form, setForm] = useState(createInitialForm);
  const [permissions, setPermissions] = useState(() => cachedList?.permissions || DEFAULT_PERMISSIONS);
  const [isMobileLayout, setIsMobileLayout] = useState(() => window.innerWidth <= 720);
  const deferredListSearch = useDeferredValue(listSearch);
  const warningTimerRef = useRef(null);
  const startDateInputRef = useRef(null);
  const endDateInputRef = useRef(null);
  const startTimeInputRef = useRef(null);
  const endTimeInputRef = useRef(null);
  const [nowTimestamp, setNowTimestamp] = useState(() => Date.now());
  const routeSelectedEventId = String(location.state?.selectedEventId || "").trim();

  const persistEventList = (nextEvents, nextPermissions = permissions) => {
    primeCachedQuery(
      `events:list:${trustId}:${userId}`,
      {
        data: nextEvents,
        permissions: nextPermissions
      },
      EVENTS_CACHE_TTL_MS
    );
  };

  useEffect(() => {
    const handleResize = () => setIsMobileLayout(window.innerWidth <= 720);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!eventId) return;
    navigate("/quick-access/events", {
      replace: true,
      state: { selectedEventId: eventId, trustId }
    });
  }, [eventId, navigate, trustId]);

  useEffect(() => {
    if (!isMobileLayout || (!eventId && !routeSelectedEventId) || isFormRoute) return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [eventId, routeSelectedEventId, isFormRoute, isMobileLayout]);


  useEffect(() => {
    if (routeSelectedEventId) {
      setSelectedEventId(routeSelectedEventId);
    }
  }, [routeSelectedEventId]);

  const goToEventsList = () => {
    setSelectedEventId("");
    navigate("/quick-access/events", { replace: true, state: { trustId } });
  };

  const resetEventForm = () => {
    setForm(createInitialForm());
    setFormError("");
    setAttachmentWarning("");
    setEditingEventId("");
  };

  useEffect(() => {
    if (!trustId) {
      setError("Trust select nahi hua hai. Pehle trust select karo.");
      setLoading(false);
      return;
    }

    const load = async () => {
      try {
        if (!cachedList) {
          setLoading(true);
        }
        setError("");
        const { data, permissions: nextPermissions } = await fetchEventsByTrust(trustId, userId);
        const nextEvents = data || [];
        setEvents(nextEvents);
        setPermissions(nextPermissions || DEFAULT_PERMISSIONS);
        persistEventList(nextEvents, nextPermissions || DEFAULT_PERMISSIONS);
      } catch (loadError) {
        setError(loadError.message || "Unable to load events data.");
      } finally {
        setLoading(false);
      }
    };

    if (cachedList?.data) {
      setEvents(cachedList.data || []);
      setPermissions(cachedList.permissions || DEFAULT_PERMISSIONS);
    }

    load();
  }, [trustId, userId]);

  useEffect(() => {
    const closeMenu = () => setActiveEventMenuId("");
    document.addEventListener("click", closeMenu);
    return () => document.removeEventListener("click", closeMenu);
  }, []);

  useEffect(() => () => {
    if (warningTimerRef.current) clearTimeout(warningTimerRef.current);
  }, []);

  useEffect(() => {
    if (!previewEvent && !previewImage) return undefined;
    const onEsc = (event) => {
      if (event.key !== "Escape") return;
      if (previewImage) {
        setPreviewImage(null);
        return;
      }
      setPreviewEvent(null);
    };
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [previewEvent, previewImage]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTimestamp(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const optimizedEvents = useMemo(
    () =>
      events.map((event) => ({
        ...event,
        _searchText: `${event?.title || ""} ${event?.description || ""} ${event?.location || ""}`.toLowerCase(),
        _sortStartDate: getDateSortValue(event?.startEventDate),
        _sortEndDate: getDateSortValue(event?.endEventDate),
        _startAt: toTimestamp(event?.startEventDate, event?.startTime, "00:00"),
        _endAt: toTimestamp(event?.endEventDate || event?.startEventDate, event?.endTime, "23:59")
      })),
    [events]
  );

  const pastEvents = useMemo(
    () => optimizedEvents.filter((event) => event._endAt !== null && event._endAt < nowTimestamp),
    [optimizedEvents, nowTimestamp]
  );

  const currentEvents = useMemo(
    () =>
      optimizedEvents.filter(
        (event) => event._startAt !== null && event._endAt !== null && event._startAt <= nowTimestamp && event._endAt >= nowTimestamp
      ),
    [optimizedEvents, nowTimestamp]
  );

  const upcomingEvents = useMemo(
    () => optimizedEvents.filter((event) => event._startAt !== null && event._startAt > nowTimestamp),
    [optimizedEvents, nowTimestamp]
  );

  const scopedEvents = useMemo(() => {
    if (statusTab === "all") return optimizedEvents;
    if (statusTab === "past") return pastEvents;
    if (statusTab === "upcoming") return upcomingEvents;
    return currentEvents;
  }, [statusTab, optimizedEvents, pastEvents, currentEvents, upcomingEvents]);

  const baseFilteredEvents = useMemo(() => {
    const term = deferredListSearch.trim().toLowerCase();
    let list = [...scopedEvents];

    if (term) {
      list = list.filter((event) => String(event?._searchText || "").includes(term));
    }

    if (sortBy === "name_asc" || sortBy === "name_desc") {
      list.sort((left, right) => {
        const comparison = String(left?.title || "").localeCompare(String(right?.title || ""));
        return sortBy === "name_desc" ? comparison * -1 : comparison;
      });
    } else if (sortBy === "end_date") {
      list.sort((left, right) => getDateSortValue(left?.endEventDate).localeCompare(getDateSortValue(right?.endEventDate)));
    } else {
      list.sort((left, right) => String(left?._sortStartDate || "").localeCompare(String(right?._sortStartDate || "")));
    }

    return list;
  }, [deferredListSearch, scopedEvents, sortBy]);

  const filteredStatusCounts = useMemo(
    () =>
      baseFilteredEvents.reduce(
        (acc, event) => {
          if (toUiStatus(event?.status) === "active") acc.active += 1;
          else acc.paused += 1;
          return acc;
        },
        { active: 0, paused: 0 }
      ),
    [baseFilteredEvents]
  );

  const filteredEvents = useMemo(() => {
    if (statusFilter === "all") return baseFilteredEvents;
    return baseFilteredEvents.filter((event) => toUiStatus(event?.status) === statusFilter);
  }, [baseFilteredEvents, statusFilter]);

  const totalEventsSizeKb = useMemo(
    () => events.reduce((sum, event) => sum + (Number(event?.size) || 0), 0),
    [events]
  );

  const selectedEventExistsInFilteredList = useMemo(() => {
    const selectedId = String(routeSelectedEventId || eventId || selectedEventId || "").trim();
    if (!selectedId) return false;
    return filteredEvents.some((event) => String(event?.id) === selectedId);
  }, [eventId, filteredEvents, routeSelectedEventId, selectedEventId]);

  const totalPages = useMemo(() => Math.max(1, Math.ceil(filteredEvents.length / EVENT_PAGE_SIZE)), [filteredEvents.length]);

  const paginatedEvents = useMemo(() => {
    const start = (currentPage - 1) * EVENT_PAGE_SIZE;
    return filteredEvents.slice(start, start + EVENT_PAGE_SIZE);
  }, [currentPage, filteredEvents]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusTab, sortBy, listSearch, statusFilter]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useEffect(() => {
    const selectedId = String(routeSelectedEventId || eventId || selectedEventId || "").trim();
    if (!selectedId) {
      setSelectedEvent(null);
      return;
    }

    if (filteredEvents.length === 0 || !selectedEventExistsInFilteredList) {
      setSelectedEvent(null);
      setDetailError("");
      setDetailLoading(false);
      if (!routeSelectedEventId && !eventId) {
        setSelectedEventId("");
      }
    }
  }, [eventId, filteredEvents.length, routeSelectedEventId, selectedEventExistsInFilteredList, selectedEventId]);

  useEffect(() => {
    if (!isFormRoute || !trustId || permissions.can_add) return;
    navigate("/quick-access/events", { replace: true });
  }, [isFormRoute, navigate, permissions.can_add, trustId]);

  useEffect(() => {
    if (!isEditRoute || !trustId || permissions.can_edit) return;
    navigate("/quick-access/events", { replace: true });
  }, [isEditRoute, navigate, permissions.can_edit, trustId]);

  useEffect(() => {
    const preferredId = routeSelectedEventId || eventId || selectedEventId;
    if (loading || isFormRoute) return;

    if (!preferredId) {
      const fallbackEvent = currentEvents[0] || filteredEvents[0] || optimizedEvents[0] || null;
      setSelectedEvent(fallbackEvent);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    const fromList = filteredEvents.find((item) => item.id === preferredId) || events.find((item) => item.id === preferredId);
    if (fromList) {
      setSelectedEvent(fromList);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    let ignore = false;
    const loadDetail = async () => {
      try {
        setDetailLoading(true);
        setDetailError("");
        const row = await fetchEventById(trustId, preferredId, userId);
        if (!ignore) setSelectedEvent(row);
      } catch (err) {
        if (!ignore) setDetailError(err.message || "Unable to load event details.");
      } finally {
        if (!ignore) setDetailLoading(false);
      }
    };
    loadDetail();
    return () => {
      ignore = true;
    };
  }, [eventId, events, filteredEvents, isFormRoute, loading, routeSelectedEventId, selectedEventId, trustId, userId]);

  useEffect(() => {
    if (loading || isFormRoute) return;
    if (selectedEvent) return;
    const fallbackEvent = currentEvents[0] || filteredEvents[0] || optimizedEvents[0] || null;
    if (fallbackEvent) {
      setSelectedEvent(fallbackEvent);
    }
  }, [currentEvents, filteredEvents, isFormRoute, loading, optimizedEvents, selectedEvent]);

  useEffect(() => {
    if (!isFormRoute) return;

    if (isCreateRoute) {
      resetEventForm();
      return;
    }

    const targetId = String(routeEditEventId || eventId || selectedEventId || "");
    if (!targetId) return;
    const event = events.find((item) => String(item.id) === targetId);
    if (!event) return;

    const parsedAttachments = (event.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean);
    setForm({
      title: event.title || "",
      description: event.description || "",
      attachments: parsedAttachments,
      location: event.location || "",
      startEventDate: event.startEventDate || "",
      startTime: event.startTime || DEFAULT_START_TIME,
      endTime: event.endTime || DEFAULT_END_TIME,
      endEventDate: event.endEventDate || "",
      type: toUiType(event.type),
      status: toUiStatus(event.status)
    });
    setEditingEventId(event.id);
    setFormError("");
  }, [eventId, events, isCreateRoute, isFormRoute, routeEditEventId, selectedEventId]);

  const handleCreate = async () => {
    setFormError("");
    if (!form.title.trim()) {
      setFormError("Event name is required.");
      return;
    }
    if (!form.startEventDate) {
      setFormError("Start date is required.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        trustId,
        userId,
        title: form.title,
        description: form.description,
        attachments: form.attachments.map((item) => serializeAttachmentItem(item)).filter(Boolean),
        location: form.location,
        startEventDate: form.startEventDate,
        startTime: form.startTime || null,
        endTime: form.endTime || null,
        endEventDate: form.endEventDate || null,
        type: form.type,
        status: form.status
      };

      let savedEvent = null;

      if (editingEventId) {
        const { data } = await updateEvent(editingEventId, payload, trustId);
        savedEvent = data;
        setEvents((prev) => {
          const nextEvents = prev.map((item) => (item.id === editingEventId ? data : item));
          persistEventList(nextEvents);
          return nextEvents;
        });
      } else {
        const { data } = await createEvent(payload);
        savedEvent = data;
        setEvents((prev) => {
          const nextEvents = [data, ...prev];
          persistEventList(nextEvents);
          return nextEvents;
        });
      }

      resetEventForm();
      navigate("/quick-access/events", {
        replace: true,
        state: { ...routeState, selectedEventId: savedEvent?.id || editingEventId || "" }
      });
    } catch (saveError) {
      setFormError(saveError.message || "Unable to save event.");
    } finally {
      setSaving(false);
    }
  };

  const handleAttachmentFile = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    setFormError("");
    setAttachmentWarning("");

    const existingImageCount = form.attachments.filter(isImageAttachment).length;
    const acceptedFiles = [];
    const warningMessages = [];
    let nextImageCount = existingImageCount;

    files.forEach((file) => {
      if (isDocFile(file)) {
        if (file.size > MAX_EVENT_DOC_SIZE_BYTES) {
          warningMessages.push(`"${file.name}" skipped: PDF/DOC files must be 30MB or smaller.`);
          return;
        }
        acceptedFiles.push(file);
        return;
      }
      if (!isImageFile(file)) {
        warningMessages.push(`"${file.name}" skipped: supported files are JPG/JPEG/PNG, PDF, DOC and DOCX.`);
        return;
      }
      if (nextImageCount >= MAX_EVENT_IMAGE_ATTACHMENTS) {
        warningMessages.push(`"${file.name}" skipped: max ${MAX_EVENT_IMAGE_ATTACHMENTS} images allowed.`);
        return;
      }
      acceptedFiles.push(file);
      nextImageCount += 1;
    });

    if (warningMessages.length) setAttachmentWarning(warningMessages.join(" "));
    if (!acceptedFiles.length) return;

    setUploadingAttachment(true);
    try {
      const uploadedItems = [];
      for (const file of acceptedFiles) {
        if (isDocFile(file)) {
          const parsed = await readFileAsDataUrl(file);
          uploadedItems.push({
            name: parsed.name || file.name,
            value: parsed.value,
            url: parsed.url,
            isDataUrl: true,
            isImage: false,
            mimeType: parsed.mimeType || file.type,
            sizeKb: parsed.sizeKb || null,
            previewUrl: ""
          });
          continue;
        }

        const processed = await compressImageToLimit(file, MAX_EVENT_IMAGE_SIZE_BYTES);
        if (!processed?.file) {
          warningMessages.push(`"${file.name}" skipped: image could not be compressed to 20KB.`);
          continue;
        }

        const parsed = await readFileAsDataUrl(processed.file);

        uploadedItems.push({
          name: parsed.name || file.name,
          value: parsed.value,
          url: parsed.url,
          isDataUrl: true,
          isImage: true,
          mimeType: parsed.mimeType || processed.file.type,
          sizeKb: parsed.sizeKb || null,
          previewUrl: parsed.previewUrl
        });
      }

      if (uploadedItems.length) {
        setForm((prev) => ({ ...prev, attachments: [...prev.attachments, ...uploadedItems] }));
      }
      if (warningMessages.length) setAttachmentWarning(warningMessages.join(" "));
    } catch (uploadError) {
      setFormError(uploadError.message || "Unable to upload attachment.");
    } finally {
      setUploadingAttachment(false);
    }
  };

  const removeAttachment = (index) => {
    setForm((prev) => ({ ...prev, attachments: prev.attachments.filter((_, itemIndex) => itemIndex !== index) }));
  };

  const handleDeleteEvent = async (event) => {
    if (!permissions.can_delete) return;
    const shouldDelete = window.confirm(`Delete event "${event?.title || "this event"}"?`);
    if (!shouldDelete) return;

    try {
      setUpdatingEventId(event.id);
      await deleteEvent(event.id, trustId, userId);
      const nextEvents = events.filter((item) => item.id !== event.id);
      setEvents(nextEvents);
      persistEventList(nextEvents);
      if (eventId === event.id || selectedEventId === event.id) {
        if (nextEvents[0]?.id) navigate(`/quick-access/events/${nextEvents[0].id}`, { replace: true });
        else goToEventsList();
      }
    } catch (deleteError) {
      setError(deleteError.message || "Unable to delete event.");
    } finally {
      setUpdatingEventId("");
      setActiveEventMenuId("");
    }
  };

  const handleToggleStatus = async (event) => {
    if (!permissions.can_edit) return;
    const nextStatus = String(event.status || "").toLowerCase() === "active" ? "paused" : "active";
    try {
      setUpdatingEventId(event.id);
      const { data } = await updateEventStatus(event.id, { trustId, userId, status: nextStatus }, trustId);
      setEvents((prev) => {
        const nextEvents = prev.map((item) => (item.id === event.id ? data : item));
        persistEventList(nextEvents);
        return nextEvents;
      });
    } catch (statusError) {
      setError(statusError.message || "Unable to update event status.");
    } finally {
      setUpdatingEventId("");
      setActiveEventMenuId("");
    }
  };

  const handleEditEventDetails = (event) => {
    if (!permissions.can_edit) return;
    navigate(`/quick-access/events/edit_details?id=${event.id}`);
  };

  const openNativePicker = (inputRef) => {
    const input = inputRef?.current;
    if (!input) return;

    input.focus();
    if (typeof input.showPicker === "function") {
      input.showPicker();
    }
  };

  const previewAttachments = useMemo(
    () => (previewEvent?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [previewEvent]
  );
  const previewImageAttachments = useMemo(
    () => previewAttachments.filter((item) => item.isImage),
    [previewAttachments]
  );

  const selectedAttachmentMeta = useMemo(() => buildAttachmentMeta(selectedEvent?.attachments || []), [selectedEvent]);
  const selectedDocumentAttachments = useMemo(
    () => (selectedEvent?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter((item) => item && !item.isImage),
    [selectedEvent]
  );
  const formImageAttachments = useMemo(
    () => form.attachments.map((item, index) => parseAttachmentItem(item, index)).filter((item) => item?.isImage),
    [form.attachments]
  );
  const canSaveEvent = Boolean(form.title.trim()) && Boolean(form.startEventDate) && !saving && !uploadingAttachment;
  const ev2SaveStyle = themeColor && canSaveEvent ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const showPickerSafe = (event) => {
    try {
      event.currentTarget.showPicker?.();
    } catch {
      /* some browsers only allow showPicker on trusted gestures */
    }
  };
  const selectedAttachmentItems = useMemo(
    () => (selectedEvent?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [selectedEvent]
  );
  const selectedEventPaused = selectedEvent ? toUiStatus(selectedEvent.status) === "paused" : false;
  const ev3BtnStyle = themeColor ? { background: themeColor, color: readableTextOn(themeColor) } : undefined;
  const showDetailScreen = !isFormRoute && Boolean(routeSelectedEventId || selectedEventId);
  const showMobileListScreen = isMobileLayout && !isFormRoute && !showDetailScreen;
  const showListPane = !isMobileLayout || !showDetailScreen;
  const showDetailPane = !isMobileLayout || showDetailScreen;
  const showMobileDetailScreen = isMobileLayout && !isFormRoute && Boolean(routeSelectedEventId || selectedEventId);

  return (
    <section className="ev-content">
      {isFormRoute ? (
        <section className="ev2-page">
          <div className="ev2-card">
            <div className="ev2-body">
              <div className="ev2-head">
                <span className="ev2-head-icon" aria-hidden="true">
                  <CalendarDays size={18} />
                </span>
                <div className="ev2-head-copy">
                  <h3>{editingEventId ? "Edit event" : "Plan an event"}</h3>
                  <p>Members will see it in the app.</p>
                </div>
                <button type="button" className="ev2-save" style={ev2SaveStyle} onClick={handleCreate} disabled={!canSaveEvent}>
                  {saving ? (
                    "Saving..."
                  ) : (
                    <>
                      <span className="ev2-save-full">{editingEventId ? "Save changes" : "Save event"}</span>
                      <span className="ev2-save-short">Save</span>
                    </>
                  )}
                </button>
              </div>

              <div className="ev2-row">
                <label className="ev2-field">
                  <span>
                    Event title <b>*</b>
                  </span>
                  <input type="text" placeholder="e.g. Annual meeting" value={form.title} onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))} />
                </label>

                <label className="ev2-field">
                  <span>
                    Location <i>(optional)</i>
                  </span>
                  <div className="ev2-input">
                    <MapPin size={14} />
                    <input type="text" placeholder="Where will it happen?" value={form.location} onChange={(event) => setForm((prev) => ({ ...prev, location: event.target.value }))} />
                  </div>
                </label>
              </div>

              <div className="ev2-when">
                <div className="ev2-when-head">
                  <span className="ev2-when-icon" aria-hidden="true">
                    <Clock size={14} />
                  </span>
                  <strong>When is it?</strong>
                </div>
                <div className="ev2-when-grid">
                  <label className="ev2-field">
                    <span>
                      Start date <b>*</b>
                    </span>
                    <input type="date" value={form.startEventDate} onClick={showPickerSafe} onChange={(event) => setForm((prev) => ({ ...prev, startEventDate: event.target.value }))} />
                  </label>
                  <label className="ev2-field">
                    <span>
                      End date <i>(optional)</i>
                    </span>
                    <input type="date" value={form.endEventDate} onClick={showPickerSafe} onChange={(event) => setForm((prev) => ({ ...prev, endEventDate: event.target.value }))} />
                  </label>
                  <label className="ev2-field">
                    <span>Starts at</span>
                    <input type="time" value={form.startTime} onClick={showPickerSafe} onChange={(event) => setForm((prev) => ({ ...prev, startTime: event.target.value }))} />
                  </label>
                  <label className="ev2-field">
                    <span>Ends at</span>
                    <input type="time" value={form.endTime} onClick={showPickerSafe} onChange={(event) => setForm((prev) => ({ ...prev, endTime: event.target.value }))} />
                  </label>
                </div>
              </div>

              <label className="ev2-field">
                <span>
                  Description <i>(optional)</i>
                </span>
                <textarea rows={4} placeholder="What should members know about this event?" value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
              </label>

              <div className="ev2-attach">
                <div className="ev2-attach-head">
                  <span>
                    Attachments <i>(optional)</i>
                  </span>
                  <em>
                    {formImageAttachments.length} of {MAX_EVENT_IMAGE_ATTACHMENTS} photos
                  </em>
                </div>
                <label
                  className={attachmentDragOver ? "ev2-drop drag" : "ev2-drop"}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setAttachmentDragOver(true);
                  }}
                  onDragLeave={() => setAttachmentDragOver(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setAttachmentDragOver(false);
                    handleAttachmentFile(event.dataTransfer.files);
                  }}
                >
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf,.doc,.docx"
                    multiple
                    hidden
                    onChange={(event) => {
                      handleAttachmentFile(event.target.files);
                      event.target.value = "";
                    }}
                  />
                  <span className="ev2-drop-icon" aria-hidden="true">
                    <Upload size={16} />
                  </span>
                  <strong>
                    {uploadingAttachment ? (
                      "Uploading..."
                    ) : (
                      <>
                        Drag files here or <u>choose files</u>
                      </>
                    )}
                  </strong>
                  <small>
                    <em>Photos</em>, PDF, DOC or DOCX
                  </small>
                </label>

                {attachmentWarning ? <p className="ev2-warning">{attachmentWarning}</p> : null}

                {form.attachments.length > 0 ? (
                  <div className="ev2-files">
                    {form.attachments.map((item, index) => {
                      const parsed = parseAttachmentItem(item, index);
                      const isImg = Boolean(parsed?.isImage);
                      const src = parsed?.previewUrl || parsed?.url || parsed?.value;
                      return (
                        <div key={`${item.name}-${index}`} className="ev2-file">
                          <button
                            type="button"
                            className="ev2-file-media"
                            onClick={() => isImg && setPreviewImage({ src, alt: "Photo" })}
                            aria-label={isImg ? "Preview photo" : "Attachment"}
                          >
                            {isImg && src ? <img src={src} alt="" /> : <Paperclip size={16} />}
                          </button>
                          <span className="ev2-file-copy">
                            {isImg ? <strong>Photo</strong> : <strong title={item.name}>{item.name}</strong>}
                            {item.sizeKb ? <small>{formatAttachmentSize(item.sizeKb)}</small> : null}
                          </span>
                          <button type="button" className="ev2-file-remove" onClick={() => removeAttachment(index)} aria-label="Remove attachment">
                            Remove
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                <p className="ev2-help">Up to 3 photos (made smaller automatically). PDF, DOC and DOCX files can be up to 30 MB.</p>
              </div>

              {formError ? <p className="ev2-error" role="alert">{formError}</p> : null}
            </div>
          </div>
        </section>
      ) : null}

      {!isFormRoute && loading ? <div className="ev-empty">Loading events...</div> : null}

      {!isFormRoute && !loading ? (
        <div className="nb3-shell">
          {!isMobileLayout || !showMobileDetailScreen ? (
          <aside className="nb3-side">
            <div className="nb3-stats">
              <div className="nb3-stat blue">
                <span>All events</span>
                <strong>{events.length}</strong>
              </div>
              <div className="nb3-stat amber">
                <span>Total size</span>
                <strong>{formatAttachmentSize(totalEventsSizeKb) || "0 KB"}</strong>
              </div>
            </div>

            <div className="nb3-group">
              <span className="nb3-group-label">When</span>
              <div className="nb3-seg" role="tablist" aria-label="When">
                {[
                  { key: "all", label: "All", count: events.length },
                  { key: "past", label: "Past", count: pastEvents.length },
                  { key: "current", label: "Now", count: currentEvents.length },
                  { key: "upcoming", label: "Soon", count: upcomingEvents.length }
                ].map((tab) => (
                  <button key={tab.key} type="button" role="tab" aria-selected={statusTab === tab.key} className={statusTab === tab.key ? "on" : ""} onClick={() => setStatusTab(tab.key)}>
                    {tab.label} <em>{tab.count}</em>
                  </button>
                ))}
              </div>
            </div>

            <div className="nb3-group">
              <span className="nb3-group-label">Status</span>
              <div className="nb3-seg" role="tablist" aria-label="Status">
                {[
                  { key: "all", label: "All", count: baseFilteredEvents.length },
                  { key: "active", label: "Active", count: filteredStatusCounts.active },
                  { key: "paused", label: "Paused", count: filteredStatusCounts.paused }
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
                  <input type="search" placeholder="Search event" value={listSearch} onChange={(event) => setListSearch(event.target.value)} />
                </label>
                <div className="nb3-tools">
                  <div className="nb3-sort">
                    <EventsSortSelect value={sortBy} onChange={setSortBy} />
                  </div>
                  <button type="button" className="nb3-add-btn" style={ev3BtnStyle} onClick={() => navigate("/quick-access/events/create_event", { state: routeState })} disabled={!permissions.can_add}>
                    <Plus size={14} />
                    Add event
                  </button>
                </div>
              </>
            ) : (
              <div className="nb3-filter-row">
                <label className="nb3-search">
                  <Search size={14} />
                  <input type="search" placeholder="Search event" value={listSearch} onChange={(event) => setListSearch(event.target.value)} />
                </label>
                <div className="nb3-sort">
                  <EventsSortSelect value={sortBy} onChange={setSortBy} />
                </div>
              </div>
            )}

            <div className="nb3-list">
              {error ? <p className="nb3-error">{error}</p> : null}
              {!error && filteredEvents.length === 0 ? <p className="nb3-empty">No events found.</p> : null}
              {paginatedEvents.map((event, index) => {
                const paused = toUiStatus(event?.status) === "paused";
                const tone = ["beige", "green", "blue"][index % 3];
                return (
                  <button
                    key={event.id}
                    type="button"
                    className={!isMobileLayout && selectedEvent?.id === event.id ? "nb3-item active" : "nb3-item"}
                    onClick={() => {
                      setSelectedEventId(event.id);
                      navigate("/quick-access/events", { replace: true, state: { selectedEventId: event.id, trustId } });
                    }}
                  >
                    <span className={`nb3-letter ${tone}`}>{String(event?.title || "E").trim().charAt(0).toUpperCase()}</span>
                    <span className="nb3-item-copy">
                      <strong>{event.title}</strong>
                      <small>
                        {isMobileLayout
                          ? `${formatDate(event.startEventDate)} · ${eventWhenLabel(event, nowTimestamp)}`
                          : `${formatDate(event.startEventDate)}${event.startTime ? `, ${formatTime(event.startTime)}` : ""}`}
                      </small>
                    </span>
                    <span className={paused ? "nb3-pill paused" : "nb3-pill live"}>{paused ? "Paused" : "Active"}</span>
                    {isMobileLayout ? <ChevronRight size={16} className="nb3-chev" /> : null}
                  </button>
                );
              })}
            </div>

            {filteredEvents.length > 0 ? (
              <div className="nb3-pager">
                <button type="button" disabled={currentPage === 1} onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}>
                  ‹ Prev
                </button>
                <span>
                  Page {currentPage} of {totalPages}
                </span>
                <button type="button" disabled={currentPage === totalPages} onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}>
                  Next ›
                </button>
              </div>
            ) : null}
          </aside>
          ) : null}

          {!isMobileLayout || showMobileDetailScreen ? (
          <div className="nb3-main">
            {isMobileLayout ? (
              <button type="button" className="nb3-back-link" onClick={goToEventsList}>
                <ChevronLeft size={15} />
                Back to events
              </button>
            ) : null}
            {detailLoading ? <div className="nb3-card nb3-empty">Loading event details...</div> : null}
            {!detailLoading && detailError ? <div className="nb3-card nb3-error">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedEvent ? <div className="nb3-card nb3-empty">Select an event to view details.</div> : null}
            {!detailLoading && selectedEvent ? (
              <>
                <section className="nb3-hero">
                  <span className="nb3-hero-avatar">{String(selectedEvent?.title || "E").trim().charAt(0).toUpperCase()}</span>
                  <div className="nb3-hero-copy">
                    <h3>{selectedEvent.title}</h3>
                    <div className="nb3-chips">
                      <span className={selectedEventPaused ? "nb3-chip paused" : "nb3-chip live"}>
                        <i />
                        {selectedEventPaused ? "Paused" : "Active"}
                      </span>
                      <span className="nb3-chip">{eventWhenLabel(selectedEvent, nowTimestamp)}</span>
                    </div>
                  </div>
                  <div className="nb3-hero-actions">
                    <button type="button" className="nb3-btn light" onClick={() => handleToggleStatus(selectedEvent)} disabled={updatingEventId === selectedEvent.id || !permissions.can_edit}>
                      {selectedEventPaused ? "Activate" : "Pause"}
                    </button>
                    <button type="button" className="nb3-btn primary" style={ev3BtnStyle} onClick={() => handleEditEventDetails(selectedEvent)} disabled={updatingEventId === selectedEvent.id || !permissions.can_edit}>
                      <Pencil size={13} />
                      Edit
                    </button>
                    <button type="button" className="nb3-btn danger" onClick={() => handleDeleteEvent(selectedEvent)} disabled={updatingEventId === selectedEvent.id || !permissions.can_delete} aria-label="Delete event">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </section>

                <section className="nb3-card">
                  <div className="nb3-card-head">
                    <span className="nb3-card-icon blue">
                      <FileText size={15} />
                    </span>
                    <h4>Event details</h4>
                  </div>
                  <div className="nb3-details">
                    <div className="nb3-detail">
                      <span>Start date</span>
                      <strong>{formatDate(selectedEvent.startEventDate)}</strong>
                    </div>
                    <div className="nb3-detail">
                      <span>End date</span>
                      <strong>{selectedEvent.endEventDate ? formatDate(selectedEvent.endEventDate) : "–"}</strong>
                    </div>
                    <div className="nb3-detail">
                      <span>Starts at</span>
                      <strong>{selectedEvent.startTime ? formatTime(selectedEvent.startTime) : "–"}</strong>
                    </div>
                    <div className="nb3-detail">
                      <span>Ends at</span>
                      <strong>{selectedEvent.endTime ? formatTime(selectedEvent.endTime) : "–"}</strong>
                    </div>
                    <div className="nb3-detail">
                      <span>Location</span>
                      <strong>{selectedEvent.location || "–"}</strong>
                    </div>
                    <div className="nb3-detail">
                      <span>Description</span>
                      <p className={selectedEvent.description ? "" : "empty"}>{selectedEvent.description || "No description added."}</p>
                    </div>
                  </div>

                  {selectedAttachmentItems.length > 0 ? (
                    <div className="nb3-subcard">
                      <div className="nb3-card-head">
                        <span className="nb3-card-icon teal">
                          <Paperclip size={15} />
                        </span>
                        <h4>Attachments</h4>
                        <em className="nb3-card-meta">
                          {selectedAttachmentItems.length} {selectedAttachmentItems.length === 1 ? "file" : "files"}
                          {(selectedEvent.size || selectedAttachmentMeta.totalSizeKb) ? ` · ${formatAttachmentSize(selectedEvent.size || selectedAttachmentMeta.totalSizeKb)}` : ""}
                        </em>
                      </div>
                      <div className="nb3-files">
                        {selectedAttachmentItems.map((item, index) => {
                          const src = item.previewUrl || item.url || item.value;
                          const imageNo = item.isImage ? selectedAttachmentItems.slice(0, index + 1).filter((entry) => entry.isImage).length : 0;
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
                              <button
                                type="button"
                                onClick={() => (item.isImage ? setPreviewImage({ src, sizeKb: item.sizeKb, alt: "Photo" }) : window.open(item.value || item.url, "_blank", "noopener,noreferrer"))}
                              >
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
      ) : null}

      {previewEvent ? (
        <div className="ev-preview-backdrop" onClick={() => setPreviewEvent(null)}>
          <article className="ev-preview-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
            <button type="button" className="ev-preview-close" onClick={() => setPreviewEvent(null)} aria-label="Close event details">
              <X size={16} />
            </button>
            <div className="ev-card-top">
              <span className={`ev-chip ${toUiStatus(previewEvent.status) === "paused" ? "inactive" : ""}`}>{toUiStatus(previewEvent.status)}</span>
              <span className="ev-date">{formatDate(previewEvent.startEventDate)}</span>
            </div>
            <h3 className="ev-detail-title">{previewEvent.title}</h3>
            <p className="ev-detail-message">{previewEvent.description || "No description added."}</p>
            <div className="ev-detail-footer">{previewEvent.location || "-"}</div>
            <div className="ev-detail-meta">
              <div>Start Date: {formatDate(previewEvent.startEventDate)}</div>
              <div>End Date: {formatDate(previewEvent.endEventDate)}</div>
              <div>Start Time: {formatTime(previewEvent.startTime)}</div>
              <div>End Time: {formatTime(previewEvent.endTime)}</div>
            </div>
            {previewImageAttachments.length > 0 ? (
              <div className="ev-attachment-list">
                {previewImageAttachments.map((item, index) => (
                  <button
                    key={`${item.value}-${index}`}
                    type="button"
                    className="ev-attachment-thumb-link"
                    onClick={() => setPreviewImage({ src: item.previewUrl || item.value, alt: item.name })}
                    aria-label={`Preview ${item.name}`}
                  >
                    <img src={item.previewUrl || item.value} alt={item.name} className="ev-attachment-thumb" />
                  </button>
                ))}
              </div>
            ) : null}
          </article>
        </div>
      ) : null}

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
    </section>
  );
}
