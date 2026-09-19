import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Eye, Paperclip, Pencil, Search, UploadCloud, X } from "lucide-react";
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

function formatTypeLabel(value) {
  return String(value || "").toLowerCase() === "vip" ? "VIP" : "general";
}

const SORT_OPTIONS = [
  { value: "start_date", label: "Start Date" },
  { value: "end_date", label: "End Date" },
  { value: "name_asc", label: "Name A-Z" },
  { value: "name_desc", label: "Name Z-A" }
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
  const [statusTab, setStatusTab] = useState("current");
  const [statusFilter, setStatusFilter] = useState("all");
  const [listSearch, setListSearch] = useState("");
  const [sortBy, setSortBy] = useState("start_date");
  const [currentPage, setCurrentPage] = useState(1);
  const [mobileStep, setMobileStep] = useState(1);
  const [mobileGateOpen, setMobileGateOpen] = useState(true);
  const [formError, setFormError] = useState("");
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
    if (!isMobileLayout) {
      setMobileGateOpen(false);
      return;
    }
    setMobileGateOpen(true);
    setMobileStep(1);
  }, [isMobileLayout]);

  useEffect(() => {
    if (!isMobileLayout || isFormRoute) return;
    if (eventId || routeSelectedEventId) {
      setMobileGateOpen(false);
    }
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
    if (statusTab === "past") return pastEvents;
    if (statusTab === "upcoming") return upcomingEvents;
    return currentEvents;
  }, [statusTab, pastEvents, currentEvents, upcomingEvents]);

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
  const showDetailScreen = !isFormRoute && Boolean(routeSelectedEventId || selectedEventId);
  const showMobileWizard = isMobileLayout && !isFormRoute && !showDetailScreen && mobileGateOpen;
  const showMobileListScreen = isMobileLayout && !isFormRoute && !showMobileWizard && !showDetailScreen;
  const showListPane = !isMobileLayout || (!showDetailScreen && !showMobileWizard);
  const showDetailPane = !isMobileLayout || showDetailScreen;
  const showMobileDetailScreen = isMobileLayout && !isFormRoute && Boolean(routeSelectedEventId || selectedEventId);

  return (
    <section className="ev-content">
      {isFormRoute ? (
        <div className="ev-form-card">
          <h3>{editingEventId ? "Update Event" : "Create Event"}</h3>
          <div className="ev-form-layout">
            <section className="ev-form-section">
              <h4 className="ev-section-title">Basic Info</h4>
              <div className="ev-form-grid">
                <label className="ev-span-2">
                  <span>Title *</span>
                  <input value={form.title} onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))} />
                </label>
                <div className="ev-type-field">
                  <span>Type</span>
                  <div className="ev-static-value">VIP</div>
                </div>
                <div className="ev-static-field">
                  <span>Status</span>
                  <div className="ev-static-value">active</div>
                </div>
                <label>
                  <span>Location</span>
                  <input value={form.location} onChange={(event) => setForm((prev) => ({ ...prev, location: event.target.value }))} />
                </label>
                <label className="ev-picker-field" onClick={() => openNativePicker(startDateInputRef)}>
                  <span>Start Date *</span>
                  <input ref={startDateInputRef} type="date" value={form.startEventDate} onChange={(event) => setForm((prev) => ({ ...prev, startEventDate: event.target.value }))} />
                </label>
                <label className="ev-picker-field" onClick={() => openNativePicker(endDateInputRef)}>
                  <span>End Date</span>
                  <input ref={endDateInputRef} type="date" value={form.endEventDate} onChange={(event) => setForm((prev) => ({ ...prev, endEventDate: event.target.value }))} />
                </label>
                <label className="ev-picker-field" onClick={() => openNativePicker(startTimeInputRef)}>
                  <span>Start Time</span>
                  <input ref={startTimeInputRef} type="time" value={form.startTime} onChange={(event) => setForm((prev) => ({ ...prev, startTime: event.target.value }))} />
                </label>
                <label className="ev-picker-field" onClick={() => openNativePicker(endTimeInputRef)}>
                  <span>End Time</span>
                  <input ref={endTimeInputRef} type="time" value={form.endTime} onChange={(event) => setForm((prev) => ({ ...prev, endTime: event.target.value }))} />
                </label>
                <label className="ev-span-full">
                  <span>Description</span>
                  <textarea rows={5} value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
                </label>
              </div>
            </section>

            <section className="ev-form-section">
              <h4 className="ev-section-title">Attachments</h4>
              <p className="ev-attachment-limit-note">Images, PDF, DOC and DOCX are allowed. Max 3 images and PDF/DOC files up to 30MB.</p>
              <label
                className={attachmentDragOver ? "ev-attachment-dropzone drag" : "ev-attachment-dropzone"}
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
                <input type="file" accept=".jpg,.jpeg,.png,.pdf,.doc,.docx" multiple onChange={(event) => {
                  handleAttachmentFile(event.target.files);
                  event.target.value = "";
                }} />
                <div className="ev-attachment-drop-inner">
                  <UploadCloud size={18} />
                  <span>{uploadingAttachment ? "Uploading..." : "Drag & drop files here"}</span>
                  <span className="ev-attachment-drop-sub">or click to choose JPG, JPEG, PNG, PDF, DOC or DOCX files</span>
                </div>
              </label>
              {attachmentWarning ? <div className="ev-warning-inline">{attachmentWarning}</div> : null}
              {form.attachments.length > 0 ? (
                <>
                  {formImageAttachments.length > 0 ? (
                    <div className="ev-form-preview-block">
                      <span className="ev-form-preview-title">Image Preview</span>
                      <div className="ev-form-preview-list">
                        {formImageAttachments.map((item, index) => (
                          <button
                            type="button"
                            key={`${item.name}-${index}`}
                            className="ev-form-preview-btn"
                            onClick={() => setPreviewImage({ src: item.previewUrl || item.url || item.value, alt: item.name })}
                            aria-label={`Preview ${item.name}`}
                          >
                            <img src={item.previewUrl || item.url || item.value} alt={item.name} className="ev-form-preview-thumb" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div className="ev-attachment-pill-list">
                    {form.attachments.map((item, index) => (
                      <div key={`${item.name}-${index}`} className="ev-attachment-pill">
                        <span className="ev-attachment-pill-name">{item.name}</span>
                        <button type="button" onClick={() => removeAttachment(index)}>Remove</button>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </section>
          </div>

          {formError ? <div className="ev-error">{formError}</div> : null}

          <div className="ev-form-actions">
            <button className="ev-secondary-btn" onClick={() => {
              resetEventForm();
              goToEventsList();
            }} type="button">
              Cancel
            </button>
            <button className="ev-add-btn" onClick={handleCreate} disabled={saving} type="button">
              {saving ? "Saving..." : editingEventId ? "Update Event" : "Save Event"}
            </button>
          </div>
        </div>
      ) : null}

      {!isFormRoute && loading ? <div className="ev-empty">Loading events...</div> : null}

      {!isFormRoute && !loading && events.length === 0 ? (
        <div className="ev-empty">
          <div>Not found</div>
        </div>
      ) : null}

      {!isFormRoute && mobileGateOpen && showMobileWizard ? (
        <section className="noticeboard-mobile-flow">
          <div className="noticeboard-mobile-flow-head">
            <h3>Events</h3>
            <p>Manage event updates and details.</p>
          </div>
          <button type="button" className="ev-add-btn" onClick={() => navigate("/quick-access/events/create_event", { state: routeState })} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for events" : ""}>
            Add Event
          </button>
          <div className="ev-left-total-size ev-mobile-total-size">
            <span>Total Size</span>
            <strong>{formatAttachmentSize(totalEventsSizeKb) || "0 KB"}</strong>
          </div>

          <div className="noticeboard-mobile-stepper" aria-hidden="true">
            <span className={mobileStep >= 1 ? "active" : ""}>1</span>
            <i />
            <span className={mobileStep >= 2 ? "active" : ""}>2</span>
          </div>

          {mobileStep === 1 ? (
            <>
              <div className="noticeboard-mobile-section">
                <h4>Select Time Period</h4>
                <p>Choose one time period to continue.</p>
              </div>
              <button type="button" className={statusTab === "past" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setStatusTab("past")}><span>Past</span><b>{pastEvents.length}</b></button>
              <button type="button" className={statusTab === "current" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setStatusTab("current")}><span>Current</span><b>{currentEvents.length}</b></button>
              <button type="button" className={statusTab === "upcoming" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setStatusTab("upcoming")}><span>Upcoming</span><b>{upcomingEvents.length}</b></button>
              <button type="button" className="ev-add-btn" onClick={() => setMobileStep(2)}>Continue</button>
            </>
          ) : null}

          {mobileStep === 2 ? (
            <>
              <div className="noticeboard-mobile-section">
                <h4>Select Status</h4>
                <p>Choose the event status to view.</p>
              </div>
              <button type="button" className={statusFilter === "active" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setStatusFilter((prev) => (prev === "active" ? "all" : "active"))}><span>Active</span><b>{filteredStatusCounts.active}</b></button>
              <button type="button" className={statusFilter === "paused" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setStatusFilter((prev) => (prev === "paused" ? "all" : "paused"))}><span>Paused</span><b>{filteredStatusCounts.paused}</b></button>
              <div className="noticeboard-flow-actions">
                <button type="button" className="noticeboard-mobile-back" onClick={() => setMobileStep(1)}>
                  <ArrowLeft size={16} />
                  <span>Back</span>
                </button>
                <button type="button" className="ev-add-btn" onClick={() => setMobileGateOpen(false)}>View Events</button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

          {showMobileListScreen ? (
        <div className="noticeboard-layout">
          <aside className="noticeboard-sidebar">
              <div className="noticeboard-sidebar-top">
              <div className="ev-left-total-size ev-mobile-total-size">
                <span>Total Size</span>
                <strong>{formatAttachmentSize(totalEventsSizeKb) || "0 KB"}</strong>
              </div>
              <div className="noticeboard-selected-filters noticeboard-selected-filters-inline">
                <strong>Selected Filters</strong>
                <button
                  type="button"
                  className="noticeboard-reset-link"
                onClick={() => {
                  setStatusTab("current");
                  setStatusFilter("all");
                  setListSearch("");
                  setSortBy("start_date");
                    setSelectedEventId("");
                    setMobileGateOpen(true);
                    setMobileStep(1);
                    navigate("/quick-access/events");
                  }}
                >
                  Reset
                </button>
              </div>
              <div className="noticeboard-active-path">
                <span className="ev-filter-chip">{statusTab === "past" ? "Past" : statusTab === "upcoming" ? "Upcoming" : "Current"}</span>
                <span className="ev-filter-chip">{statusFilter === "paused" ? "Paused" : "Active"}</span>
              </div>
              <label className="noticeboard-search-box">
                <Search size={16} />
                <input placeholder="Search event..." value={listSearch} onChange={(event) => setListSearch(event.target.value)} />
              </label>
              <div className="noticeboard-sort-row">
                <span>Sort By</span>
                <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="noticeboard-list">
              {filteredEvents.length === 0 ? <div className="noticeboard-empty">No event matched your filters.</div> : null}
              {paginatedEvents.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  className={`noticeboard-list-card ${(routeSelectedEventId || eventId || selectedEventId) === event.id ? "active" : ""}`}
                  onClick={() => {
                    setSelectedEventId(event.id);
                    navigate("/quick-access/events", {
                      replace: true,
                      state: { selectedEventId: event.id, trustId }
                    });
                  }}
                >
                  <div className="noticeboard-list-icon">{String(event?.title || "E").trim().charAt(0).toUpperCase()}</div>
                  <div className="noticeboard-list-copy">
                    <strong>{event.title}</strong>
                    <span>{formatDate(event.startEventDate)}</span>
                  </div>
                </button>
              ))}
              {filteredEvents.length > 0 ? (
                <div className="noticeboard-pagination">
                  <button type="button" className="noticeboard-page-btn" onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))} disabled={currentPage === 1}>
                    Prev
                  </button>
                  <span>Page {currentPage} / {totalPages}</span>
                  <button type="button" className="noticeboard-page-btn" onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))} disabled={currentPage === totalPages}>
                    Next
                  </button>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}

      {showMobileDetailScreen ? (
        <section className="ev-profile-layout ev-mobile-detail-layout">
          <section className="ev-right-panel">
            <button type="button" className="ev-mobile-back" onClick={goToEventsList}>
              <ArrowLeft size={16} />
              <span>Back to events</span>
            </button>
            {detailLoading ? <div className="ev-empty">Loading event details...</div> : null}
            {!detailLoading && detailError ? <div className="ev-error">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedEvent ? <div className="ev-empty">Select an event to view details.</div> : null}

            {!detailLoading && selectedEvent ? (
              <article className="ev-unified-card">
                <div className="ev-profile-hero ev-unified-hero">
                  <div className="ev-profile-hero-left">
                    <div className="ev-profile-avatar">{String(selectedEvent?.title || "E").trim().charAt(0).toUpperCase()}</div>
                    <div>
                      <h3>{selectedEvent.title}</h3>
                      <div className="ev-profile-hero-actions">
                        <span className={`ev-chip ${toUiStatus(selectedEvent.status) === "paused" ? "inactive" : ""}`}>{toUiStatus(selectedEvent.status)}</span>
                        <button className="ev-secondary-btn" type="button" onClick={() => setPreviewEvent(selectedEvent)}>
                          View Details
                        </button>
                        <button
                          type="button"
                          className="ev-card-menu-btn ev-inline-pencil-btn"
                          title="Edit"
                          onClick={(event) => {
                            event.stopPropagation();
                            setActiveEventMenuId((prev) => (prev === selectedEvent.id ? "" : selectedEvent.id));
                          }}
                          disabled={!permissions.can_edit && !permissions.can_delete}
                        >
                          <Pencil size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="ev-card-menu-wrap ev-card-menu-wrap-mobile">
                    <button
                      type="button"
                      className="ev-card-menu-btn"
                      title="Edit"
                      onClick={(event) => {
                        event.stopPropagation();
                        setActiveEventMenuId((prev) => (prev === selectedEvent.id ? "" : selectedEvent.id));
                      }}
                      disabled={!permissions.can_edit && !permissions.can_delete}
                    >
                      <Pencil size={15} />
                    </button>
                    {activeEventMenuId === selectedEvent.id ? (
                      <div className="ev-card-menu">
                        <button type="button" onClick={() => handleEditEventDetails(selectedEvent)} disabled={updatingEventId === selectedEvent.id || !permissions.can_edit}>Edit Details</button>
                        <button type="button" className="danger" onClick={handleDeleteEvent} disabled={!permissions.can_delete}>Delete</button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <section className="ev-profile-details ev-unified-details">
                  <h4>Event Details</h4>
                  <div className="ev-profile-detail-grid">
                    <div><span>Name</span><strong>{selectedEvent.title}</strong></div>
                    <div><span>Status</span><strong>{toUiStatus(selectedEvent.status)}</strong></div>
                    <div><span>Type</span><strong>{selectedEvent.type}</strong></div>
                    <div><span>Start Date</span><strong>{formatDate(selectedEvent.startEventDate)}</strong></div>
                    <div><span>Start Time</span><strong>{formatTime(selectedEvent.startTime)}</strong></div>
                    <div><span>End Time</span><strong>{formatTime(selectedEvent.endTime)}</strong></div>
                    <div><span>End Date</span><strong>{formatDate(selectedEvent.endEventDate)}</strong></div>
                    <div><span>Location</span><strong>{selectedEvent.location || "-"}</strong></div>
                    <div className="ev-detail-span-2"><span>Description</span><strong>{selectedEvent.description || "No description added."}</strong></div>
                    <div className="ev-detail-span-2">
                      <span>Total Attachments</span>
                      <strong>{selectedAttachmentMeta.count}</strong>
                    </div>
                    <div>
                      <span>Total Size</span>
                      <strong>{formatAttachmentSize(selectedEvent.size) || formatAttachmentSize(selectedAttachmentMeta.totalSizeKb) || "0 KB"}</strong>
                    </div>
                  </div>
                </section>
              </article>
            ) : null}
          </section>
        </section>
      ) : null}

      {!isFormRoute && !loading && !isMobileLayout ? (
        <section className="ev-profile-layout">
          {showListPane ? (
          <aside className="ev-left-panel">
            <div className="ev-left-head">
              <div className="ev-left-head-copy">
                <h3>All Events</h3>
              </div>
              <span className="ev-left-count">{events.length}</span>
            </div>
            <div className="ev-left-total-size">
              <span>Total Size</span>
              <strong>{formatAttachmentSize(totalEventsSizeKb) || "0 KB"}</strong>
            </div>

            <div className="ev-tabs">
              <button type="button" className={`ev-tab ${statusTab === "past" ? "active" : ""}`} onClick={() => setStatusTab("past")}>
                <span>Past</span><b>{pastEvents.length}</b>
              </button>
              <button type="button" className={`ev-tab ${statusTab === "current" ? "active" : ""}`} onClick={() => setStatusTab("current")}>
                <span>Current</span><b>{currentEvents.length}</b>
              </button>
              <button type="button" className={`ev-tab ${statusTab === "upcoming" ? "active" : ""}`} onClick={() => setStatusTab("upcoming")}>
                <span>Upcoming</span><b>{upcomingEvents.length}</b>
              </button>
            </div>

            <div className="ev-status-summary">
              <button type="button" className={`ev-status-summary-item active ${statusFilter === "active" ? "selected" : ""}`} onClick={() => setStatusFilter((prev) => (prev === "active" ? "all" : "active"))}>
                <span>Active</span><b>{filteredStatusCounts.active}</b>
              </button>
              <button type="button" className={`ev-status-summary-item paused ${statusFilter === "paused" ? "selected" : ""}`} onClick={() => setStatusFilter((prev) => (prev === "paused" ? "all" : "paused"))}>
                <span>Paused</span><b>{filteredStatusCounts.paused}</b>
              </button>
            </div>

            <label className="noticeboard-search-box">
              <Search size={16} />
              <input placeholder="Search event..." value={listSearch} onChange={(event) => setListSearch(event.target.value)} />
            </label>

            <label className="ev-inline-field ev-sort-block">
              <span>Sort By</span>
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="ev-add-btn ev-inline-add-btn"
              onClick={() => navigate("/quick-access/events/create_event", { state: routeState })}
              disabled={!permissions.can_add}
              title={!permissions.can_add ? "You do not have add access for events" : ""}
            >
              Add Event
            </button>

            <div className="ev-left-list">
              {filteredEvents.length === 0 ? (
                <div className="ev-empty">Not found</div>
              ) : null}
              {paginatedEvents.map((event) => (
                <button
                  key={event.id}
                  className={`ev-left-item ${(routeSelectedEventId || eventId || selectedEventId) === event.id ? "active" : ""}`}
                  onClick={() => {
                    setSelectedEventId(event.id);
                    navigate("/quick-access/events", {
                      replace: true,
                      state: { selectedEventId: event.id, trustId }
                    });
                  }}
                  type="button"
                >
                  <div className="ev-left-avatar">{String(event?.title || "E").trim().charAt(0).toUpperCase()}</div>
                  <div className="ev-left-item-body">
                    <div className="ev-left-item-title">{event.title}</div>
                    <div className="ev-left-item-sub">{formatDate(event.startEventDate)}</div>
                  </div>
                </button>
              ))}
            </div>

            {filteredEvents.length > 0 ? (
              <div className="ev-left-pagination">
                <button type="button" onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))} disabled={currentPage === 1}>Prev</button>
                <span>Page {currentPage} / {totalPages}</span>
                <button type="button" onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))} disabled={currentPage === totalPages}>Next</button>
              </div>
            ) : null}
          </aside>
          ) : null}

          {showDetailPane ? (
          <section className="ev-right-panel">
            {showDetailScreen ? (
              <button type="button" className="ev-mobile-back" onClick={goToEventsList}>
                <ArrowLeft size={16} />
                <span>Back to events</span>
              </button>
            ) : null}
            {detailLoading ? <div className="ev-empty">Loading event details...</div> : null}
            {!detailLoading && detailError ? <div className="ev-error">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedEvent ? <div className="ev-empty">Select an event to view details.</div> : null}

            {!detailLoading && selectedEvent ? (
              <article className="ev-unified-card">
                <div className="ev-profile-hero ev-unified-hero">
                  <div className="ev-profile-hero-left">
                    <div className="ev-profile-avatar">{String(selectedEvent?.title || "E").trim().charAt(0).toUpperCase()}</div>
                    <div>
                      <h3>{selectedEvent.title}</h3>
                      <div className="ev-profile-hero-actions">
                        <span className={`ev-chip ${toUiStatus(selectedEvent.status) === "paused" ? "inactive" : ""}`}>{toUiStatus(selectedEvent.status)}</span>
                        <button className="ev-secondary-btn" type="button" onClick={() => setPreviewEvent(selectedEvent)}>
                          View Details
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="ev-card-menu-wrap">
                    <button
                      type="button"
                      className="ev-card-menu-btn"
                      title="Edit"
                      onClick={(event) => {
                        event.stopPropagation();
                        setActiveEventMenuId((prev) => (prev === selectedEvent.id ? "" : selectedEvent.id));
                      }}
                      disabled={!permissions.can_edit && !permissions.can_delete}
                    >
                      <Pencil size={15} />
                    </button>
                    {activeEventMenuId === selectedEvent.id ? (
                      <div className="ev-card-menu">
                        <button type="button" onClick={() => handleEditEventDetails(selectedEvent)} disabled={updatingEventId === selectedEvent.id || !permissions.can_edit}>Edit Details</button>
                        <button type="button" className="danger" onClick={() => handleDeleteEvent(selectedEvent)} disabled={updatingEventId === selectedEvent.id || !permissions.can_delete}>Delete</button>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="ev-profile-details ev-unified-details">
                  <div className="ev-profile-details-head">
                    <h3>Event Details</h3>
                  </div>
                  <div className="ev-profile-detail-grid">
                    <div><span>Name</span><strong>{selectedEvent.title || "-"}</strong></div>
                    <div><span>Status</span><strong>{toUiStatus(selectedEvent.status)}</strong></div>
                    <div><span>Type</span><strong>{formatTypeLabel(selectedEvent.type)}</strong></div>
                    <div><span>Start Date</span><strong>{formatDate(selectedEvent.startEventDate)}</strong></div>
                    <div><span>Start Time</span><strong>{formatTime(selectedEvent.startTime)}</strong></div>
                    <div><span>End Time</span><strong>{formatTime(selectedEvent.endTime)}</strong></div>
                    <div><span>End Date</span><strong>{formatDate(selectedEvent.endEventDate)}</strong></div>
                    <div><span>Location</span><strong>{selectedEvent.location || "-"}</strong></div>
                    <div className="ev-detail-span-2"><span>Description</span><strong>{selectedEvent.description || "No description added."}</strong></div>
                    <div><span>Total Attachments</span><strong>{selectedAttachmentMeta.count}</strong></div>
                    <div><span>Total Size</span><strong>{formatAttachmentSize(selectedEvent.size) || formatAttachmentSize(selectedAttachmentMeta.totalSizeKb) || "0 KB"}</strong></div>
                    <div className="ev-detail-span-2">
                      <span>Image Preview</span>
                      {selectedAttachmentMeta.images.length > 0 ? (
                        <div className="ev-attachment-preview-list">
                          {selectedAttachmentMeta.images.map((item, index) => (
                            <button
                              key={`${item.value}-${index}`}
                              type="button"
                              className="ev-attachment-preview-btn"
                              onClick={() => setPreviewImage({ src: item.value, alt: item.name || "Event attachment preview" })}
                            >
                              <img src={item.value} alt={item.name || "Event attachment preview"} className="ev-attachment-preview-thumb" />
                              {item.sizeKb ? <span className="ev-attachment-size">{formatAttachmentSize(item.sizeKb)}</span> : null}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <strong>-</strong>
                      )}
                    </div>
                    {selectedDocumentAttachments.length > 0 ? (
                      <div className="ev-detail-span-2">
                        <span>Other Attachments</span>
                        <div className="ev-document-list">
                          {selectedDocumentAttachments.map((item, index) => (
                            <button
                              key={`${item.value}-${index}`}
                              type="button"
                            className="ev-document-card"
                            onClick={() => window.open(item.value, "_blank", "noopener,noreferrer")}
                          >
                            <Paperclip size={16} />
                            <div className="ev-document-copy">
                              <strong>{item.name || "Document"}</strong>
                              <span>{item.isPdf ? "PDF attachment" : item.isDoc ? "DOC / DOCX attachment" : "Attachment"}</span>
                            </div>
                            {item.sizeKb ? <span className="ev-document-size">{formatAttachmentSize(item.sizeKb)}</span> : null}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  </div>
                </div>
              </article>
            ) : null}
          </section>
          ) : null}
        </section>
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
        <div className="ev-preview-backdrop" onClick={() => setPreviewImage(null)}>
          <article className="ev-image-lightbox" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Image preview">
            <button type="button" className="ev-preview-close" onClick={() => setPreviewImage(null)}>
              <X size={16} />
              <span>Close</span>
            </button>
            <div className="ev-image-lightbox-title">{previewImage.alt || "Image preview"}</div>
            <img src={previewImage.src} alt={previewImage.alt || "Event attachment preview"} className="ev-image-lightbox-img" />
          </article>
        </div>
      ) : null}
    </section>
  );
}
