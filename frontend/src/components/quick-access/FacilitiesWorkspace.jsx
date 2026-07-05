import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Paperclip, Pencil, Search, UploadCloud, X } from "lucide-react";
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
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./NoticeboardWorkspace.css";

const initialForm = {
  name: "",
  description: "",
  type: "general",
  status: "active",
  attachments: []
};

const MAX_ATTACHMENTS = 3;
const MAX_IMAGE_BYTES = 20 * 1024;
const ITEMS_PER_PAGE = 10;
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const FACILITIES_CACHE_TTL_MS = 15 * 60 * 1000;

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

  throw new Error("Image could not be compressed near 20KB.");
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
  const cachedList = useMemo(() => peekCachedQuery(initialListCacheKey), [initialListCacheKey]);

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
  const [form, setForm] = useState(initialForm);
  const [editingFacilityId, setEditingFacilityId] = useState("");
  const [isDragActive, setIsDragActive] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState("");
  const [previewFacility, setPreviewFacility] = useState(null);
  const [isMobileLayout, setIsMobileLayout] = useState(() => window.innerWidth <= 720);
  const [mobileStep, setMobileStep] = useState(1);
  const [mobileGateOpen, setMobileGateOpen] = useState(true);
  const [mobileDraftStatus, setMobileDraftStatus] = useState("");
  const [mobileDraftType, setMobileDraftType] = useState("");

  const persistFacilityList = (nextFacilities, nextPermissions = permissions) => {
    primeCachedQuery(
      initialListCacheKey,
      {
        data: nextFacilities,
        permissions: nextPermissions
      },
      FACILITIES_CACHE_TTL_MS
    );
  };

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
    if (!isMobileLayout) {
      setMobileGateOpen(false);
      return;
    }
    setMobileGateOpen(true);
    setMobileStep(1);
    setMobileDraftStatus("");
    setMobileDraftType("");
  }, [isMobileLayout]);

  useEffect(() => {
    if (!isMobileLayout || isFormRoute) return;
    if (selectedFacilityRouteId) {
      setMobileGateOpen(false);
    }
  }, [isFormRoute, isMobileLayout, selectedFacilityRouteId]);

  useEffect(() => {
    if (!trustId) {
      navigate("/dashboard", { replace: true });
    }
  }, [navigate, trustId]);

  const routeState = useMemo(() => ({ trustId }), [trustId]);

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
      persistFacilityList(nextFacilities, payload.permissions || DEFAULT_PERMISSIONS);
    } catch (err) {
      setError(err.message || "Failed to load facilities");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (cachedList?.data) {
      setFacilities(cachedList.data || []);
      setPermissions(cachedList.permissions || DEFAULT_PERMISSIONS);
    }
    loadFacilities();
  }, [trustId, userId, deferredSearch, sortBy, statusFilter, typeFilter]);

  const counts = useMemo(() => buildCounts(facilities), [facilities]);
  const totalPages = Math.max(1, Math.ceil(facilities.length / ITEMS_PER_PAGE));
  const paginatedFacilities = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return facilities.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [currentPage, facilities]);
  const showMobileDetailScreen = isMobileLayout && !isFormRoute && Boolean(selectedFacilityRouteId);
  const showMobileWizard = isMobileLayout && !isFormRoute && mobileGateOpen;
  const showMobileListScreen = isMobileLayout && !isFormRoute && !showMobileWizard && !showMobileDetailScreen;

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, sortBy, statusFilter, typeFilter]);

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
        type: form.type,
        status: form.status,
        attachments: form.attachments.map((item) => serializeAttachmentItem(item)).filter(Boolean)
      };

      const saved = editingFacilityId
        ? await updateFacilityEntry(editingFacilityId, payload)
        : await createFacilityEntry(payload);

      await loadFacilities();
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
      await loadFacilities();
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
      await loadFacilities();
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
  const showListPane = !showMobileDetailScreen;
  const showDetailPane = !isMobileLayout || showMobileDetailScreen;

  if (!trustId) return null;

  return (
    <section className="noticeboard-workspace facilities-workspace">
      {isFormRoute ? (
        <section className="noticeboard-create-panel">
          <div className="noticeboard-create-top">
            <div className="noticeboard-modal-head">
              <h3>{editingFacilityId ? "Update Facility" : "Create Facility"}</h3>
              <p>{editingFacilityId ? "Update facility details for this trust." : "Add a new facility for this trust."}</p>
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
                  <input
                    type="text"
                    placeholder="Enter facility name"
                    value={form.name}
                    onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                  />
                </label>

                <div className="noticeboard-type-field">
                  <span>Type</span>
                  <div className="noticeboard-radio-row">
                    {["general", "vip"].map((type) => (
                      <label key={type} className={form.type === type ? "noticeboard-radio active" : "noticeboard-radio"}>
                        <input
                          type="radio"
                          name="facilityType"
                          checked={form.type === type}
                          onChange={() => setForm((prev) => ({ ...prev, type }))}
                        />
                        <span>{type === "vip" ? "VIP" : "General"}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <label>
                  <span>Status</span>
                  <select value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value }))}>
                    <option value="active">active</option>
                    <option value="paused">paused</option>
                  </select>
                </label>
              </div>
            </section>

            <section className="noticeboard-form-section">
              <h4>DESCRIPTION</h4>
              <label>
                <span>Description</span>
                <textarea
                  rows={5}
                  placeholder="Enter facility description"
                  value={form.description}
                  onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                />
              </label>
            </section>

            <section className="noticeboard-form-section">
              <h4>ATTACHMENTS</h4>
              <div className="noticeboard-attachment-help">
                <span>Upload attachments</span>
                <p>Only images allowed. Max 3 images. Images auto-compress near 20KB.</p>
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
                <span>or click to choose JPG, JPEG, PNG or WEBP images</span>
                <input type="file" accept=".jpg,.jpeg,.png,.webp,.jfif" multiple onChange={handleFileChange} hidden />
              </label>
            </section>

            {form.attachments.length > 0 ? (
              <div className="noticeboard-picked-attachments">
                <div className="noticeboard-form-attachment-list">
                  {form.attachments.map((item, index) => (
                    <div key={`${item.name}-${index}`} className="noticeboard-form-attachment-item">
                      <div className="noticeboard-form-attachment-media">
                        {item.previewUrl ? <img src={item.previewUrl} alt={item.name} className="noticeboard-form-attachment-thumb" /> : <Paperclip size={16} />}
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
                {saving ? "Saving..." : editingFacilityId ? "Update Facility" : "Save Facility"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {!isFormRoute ? (
        <>
          {!loading && showMobileWizard ? (
            <section className="noticeboard-mobile-flow">
          <div className="noticeboard-mobile-flow-head">
            <h3>Facilities</h3>
            <p>Manage facility records from your trust database.</p>
          </div>
          <button type="button" className="noticeboard-add-btn" onClick={() => navigate("/facilities/create_facility", { state: routeState })} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for facilities" : ""}>
            <span>Add Facility</span>
          </button>
          <div className="noticeboard-mobile-stepper" aria-hidden="true">
            <span className={mobileStep >= 1 ? "active" : ""}>1</span>
            <i />
            <span className={mobileStep >= 2 ? "active" : ""}>2</span>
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
                setMobileStep(2);
              }}>Continue</button>
            </>
          ) : null}
          {mobileStep === 2 ? (
            <>
              <div className="noticeboard-mobile-section">
                <h4>Select Type</h4>
                <p>Choose the facility type to view.</p>
              </div>
              <button type="button" className={mobileDraftType === "general" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftType("general")}><span>General</span><b>{counts.general}</b></button>
              <button type="button" className={mobileDraftType === "vip" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftType("vip")}><span>VIP</span><b>{counts.vip}</b></button>
              <div className="noticeboard-flow-actions">
                <button type="button" className="noticeboard-mobile-back" onClick={() => setMobileStep(1)}>
                  <ArrowLeft size={16} />
                  <span>Back</span>
                </button>
              <button type="button" className="noticeboard-add-btn" disabled={!mobileDraftType} onClick={() => {
                  if (!mobileDraftType) return;
                  setTypeFilter(mobileDraftType);
                  setMobileGateOpen(false);
                }}>View Facilities</button>
            </div>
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
                  setTypeFilter("all");
                  setSearch("");
                  setSortBy("newest");
                  setMobileGateOpen(true);
                  setMobileStep(1);
                  setMobileDraftStatus("");
                  setMobileDraftType("");
                  navigate("/facilities", { replace: true, state: routeState });
                }}>
                  Reset
                </button>
              </div>
              <div className="noticeboard-active-path">
                <span className="ev-filter-chip">{statusFilter === "all" ? "All" : statusFilter === "paused" ? "Paused" : "Active"}</span>
                <span className="ev-filter-chip">{typeFilter === "all" ? "General" : "VIP"}</span>
              </div>
              <label className="noticeboard-search-box">
                <Search size={16} />
                <input type="search" placeholder="Search facility..." value={search} onChange={(event) => setSearch(event.target.value)} />
              </label>
              <div className="noticeboard-sort-row facilities-sort-row">
                <span>Sort By</span>
                <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                  <option value="newest">Newest</option>
                  <option value="name_asc">Name A-Z</option>
                  <option value="oldest">Oldest</option>
                </select>
              </div>
            </div>

            <div className="noticeboard-list facilities-list">
              {loading ? <div className="noticeboard-empty">Loading facilities...</div> : null}
              {!loading && error ? <div className="noticeboard-error">{error}</div> : null}
              {!loading && !error && facilities.length === 0 ? <div className="noticeboard-empty">No facilities found for this trust.</div> : null}
              {!loading && !error
                ? paginatedFacilities.map((facility) => (
                    <button
                      key={facility.id}
                      type="button"
                      className={selectedFacility?.id === facility.id ? "noticeboard-list-card facilities-list-card active" : "noticeboard-list-card facilities-list-card"}
                      onClick={() => navigate("/facilities", { state: { ...routeState, selectedFacilityId: facility.id } })}
                    >
                      <div className="noticeboard-list-icon facilities-list-icon">{String(facility.name || "F").slice(0, 1).toUpperCase()}</div>
                      <div className="noticeboard-list-copy">
                        <strong>{facility.name}</strong>
                        <span>{formatDate(facility.created_at)}</span>
                      </div>
                    </button>
                  ))
                : null}
              {!loading && !error && facilities.length > 0 ? (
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
        <div className="noticeboard-detail-pane facilities-detail-pane">
          <button type="button" className="noticeboard-mobile-back" onClick={() => navigate("/facilities", { state: routeState })}>
            <ArrowLeft size={16} />
            <span>Back to facilities</span>
          </button>
          {detailLoading ? <div className="noticeboard-empty noticeboard-detail-card">Loading facility details...</div> : null}
          {!detailLoading && detailError ? <div className="noticeboard-empty noticeboard-detail-card">{detailError}</div> : null}
          {!detailLoading && !detailError && !selectedFacility ? <div className="noticeboard-empty noticeboard-detail-card">Select a facility to view details.</div> : null}
          {selectedFacility ? (
            <article className="noticeboard-detail-card noticeboard-unified-card facilities-detail-stack facilities-unified-card">
              <div className="noticeboard-hero-card facilities-hero-card facilities-unified-hero">
                <div className="noticeboard-hero-avatar facilities-hero-avatar">{String(selectedFacility.name || "F").slice(0, 1).toUpperCase()}</div>
                <div className="noticeboard-hero-copy facilities-hero-copy">
                  <h3>{selectedFacility.name}</h3>
                  <div className="noticeboard-hero-actions">
                    <span className={`noticeboard-status-pill ${getStatusTone(selectedFacility.status)}`}>{selectedFacility.status}</span>
                    <button type="button" className="noticeboard-view-btn facilities-view-btn" onClick={() => setPreviewFacility(selectedFacility)}>View Details</button>
                  </div>
                </div>
                <div className="noticeboard-card-menu facilities-card-menu">
                  <button type="button" className="noticeboard-pencil-btn facilities-pencil-btn" onClick={() => setOpenActionMenuId((value) => (value === selectedFacility.id ? "" : selectedFacility.id))} disabled={!permissions.can_edit && !permissions.can_delete}>
                    <Pencil size={14} />
                  </button>
                  {openActionMenuId === selectedFacility.id ? (
                    <div className="noticeboard-action-menu">
                      <button type="button" onClick={() => startEditFacility(selectedFacility)} disabled={!permissions.can_edit}>Edit Details</button>
                      <button type="button" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                        {selectedFacility.status === "active" ? "Set Paused" : "Set Active"}
                      </button>
                      <button type="button" className="danger" onClick={handleDeleteFacility} disabled={!permissions.can_delete}>Delete</button>
                    </div>
                  ) : null}
                </div>
              </div>
              <section className="facilities-section-card facilities-combined-card facilities-unified-section">
                <h4>Facility Details</h4>
                <div className="noticeboard-detail-grid">
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Name</span><strong>{selectedFacility.name}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Status</span><strong>{selectedFacility.status}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Type</span><strong>{selectedFacility.type}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Created Date</span><strong>{formatDate(selectedFacility.created_at)}</strong></div>
                  <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box"><span>Description</span><p>{selectedFacility.description || "No description added."}</p></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Total Attachments</span><strong>{parsedAttachments.length}</strong></div>
                  {parsedAttachments.length > 0 ? (
                    <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box">
                      <span>Image Preview</span>
                      <div className="noticeboard-attachment-preview-grid facilities-preview-grid">
                        {parsedAttachments.map((item, index) => (
                          <div key={`${item.url || item.value}-${index}`} className="noticeboard-attachment-preview-card facilities-preview-card">
                            <img src={item.previewUrl || item.url || item.value} alt={item.name} className="noticeboard-attachment-preview-image facilities-preview-image" />
                            <div className="noticeboard-attachment-meta"><strong>{item.name}</strong></div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box">
                      <span>Image Preview</span>
                      <p className="noticeboard-muted">No attachments added yet.</p>
                    </div>
                  )}
                </div>
              </section>
            </article>
          ) : null}
        </div>
      ) : null}

      {!isMobileLayout ? (
        <div className="noticeboard-layout facilities-layout">
          {showListPane ? (
          <aside className="noticeboard-sidebar facilities-sidebar">
            <div className="noticeboard-sidebar-top facilities-sidebar-top">
              <div className="facilities-sidebar-head">
                <h3>All Facilities</h3>
                <span className="noticeboard-count-badge facilities-count-badge">{counts.all}</span>
              </div>
              <div className="noticeboard-meta-grid facilities-filter-grid facilities-status-grid">
                <button
                  type="button"
                  className={statusFilter === "all" ? "facilities-filter-chip is-green is-active" : "facilities-filter-chip"}
                  onClick={() => setStatusFilter("all")}
                >
                  All <strong>{counts.all}</strong>
                </button>
                <button
                  type="button"
                  className={statusFilter === "active" ? "facilities-filter-chip is-blue is-active" : "facilities-filter-chip"}
                  onClick={() => setStatusFilter("active")}
                >
                  Active <strong>{counts.active}</strong>
                </button>
                <button
                  type="button"
                  className={statusFilter === "paused" ? "facilities-filter-chip is-slate is-active" : "facilities-filter-chip"}
                  onClick={() => setStatusFilter("paused")}
                >
                  Paused <strong>{counts.paused}</strong>
                </button>
              </div>
              <div className="noticeboard-meta-grid facilities-filter-grid facilities-type-grid">
                <button
                  type="button"
                  className={typeFilter === "general" ? "facilities-filter-chip is-indigo is-active" : "facilities-filter-chip"}
                  onClick={() => setTypeFilter((value) => (value === "general" ? "all" : "general"))}
                >
                  General <strong>{counts.general}</strong>
                </button>
                <button
                  type="button"
                  className={typeFilter === "vip" ? "facilities-filter-chip is-indigo is-active" : "facilities-filter-chip"}
                  onClick={() => setTypeFilter((value) => (value === "vip" ? "all" : "vip"))}
                >
                  VIP <strong>{counts.vip}</strong>
                </button>
              </div>
              <button type="button" className="noticeboard-add-btn facilities-add-btn" onClick={() => navigate("/facilities/create_facility", { state: routeState })} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for facilities" : ""}>
                <span>Add Facility</span>
              </button>
              <div className="noticeboard-sort-row facilities-sort-row">
                <span>Sort By</span>
                <select value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                  <option value="newest">Newest</option>
                  <option value="name_asc">Name A-Z</option>
                  <option value="oldest">Oldest</option>
                </select>
              </div>
            </div>

            <div className="noticeboard-list facilities-list">
              {loading ? <div className="noticeboard-empty">Loading facilities...</div> : null}
              {!loading && error ? <div className="noticeboard-error">{error}</div> : null}
              {!loading && !error && facilities.length === 0 ? <div className="noticeboard-empty">No facilities found for this trust.</div> : null}
              {!loading && !error
                ? paginatedFacilities.map((facility) => (
                    <button
                      key={facility.id}
                      type="button"
                      className={selectedFacility?.id === facility.id ? "noticeboard-list-card facilities-list-card active" : "noticeboard-list-card facilities-list-card"}
                      onClick={() => navigate("/facilities", { state: { ...routeState, selectedFacilityId: facility.id } })}
                    >
                      <div className="noticeboard-list-icon facilities-list-icon">{String(facility.name || "F").slice(0, 1).toUpperCase()}</div>
                      <div className="noticeboard-list-copy">
                        <strong>{facility.name}</strong>
                        <span>{formatDate(facility.created_at)}</span>
                      </div>
                    </button>
                  ))
                : null}
              {!loading && !error && facilities.length > 0 ? (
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
              <button type="button" className="noticeboard-mobile-back" onClick={() => navigate("/facilities", { state: routeState })}>
                <ArrowLeft size={16} />
                <span>Back to facilities</span>
              </button>
            ) : null}
            {detailLoading ? <div className="noticeboard-empty noticeboard-detail-card">Loading facility details...</div> : null}
            {!detailLoading && detailError ? <div className="noticeboard-empty noticeboard-detail-card">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedFacility ? <div className="noticeboard-empty noticeboard-detail-card">Select a facility to view details.</div> : null}
            {selectedFacility ? (
              <article className="noticeboard-detail-card noticeboard-unified-card facilities-detail-stack facilities-unified-card">
                <div className="noticeboard-hero-card facilities-hero-card facilities-unified-hero">
                  <div className="noticeboard-hero-avatar facilities-hero-avatar">{String(selectedFacility.name || "F").slice(0, 1).toUpperCase()}</div>
                  <div className="noticeboard-hero-copy facilities-hero-copy">
                    <h3>{selectedFacility.name}</h3>
                    <div className="noticeboard-hero-actions">
                      <span className={`noticeboard-status-pill ${getStatusTone(selectedFacility.status)}`}>{selectedFacility.status}</span>
                      <button type="button" className="noticeboard-view-btn facilities-view-btn" onClick={() => setPreviewFacility(selectedFacility)}>View Details</button>
                    </div>
                  </div>
                  <div className="noticeboard-card-menu facilities-card-menu">
                    <button type="button" className="noticeboard-pencil-btn facilities-pencil-btn" onClick={() => setOpenActionMenuId((value) => (value === selectedFacility.id ? "" : selectedFacility.id))} disabled={!permissions.can_edit && !permissions.can_delete}>
                      <Pencil size={14} />
                    </button>
                    {openActionMenuId === selectedFacility.id ? (
                      <div className="noticeboard-action-menu">
                        <button type="button" onClick={() => startEditFacility(selectedFacility)} disabled={!permissions.can_edit}>Edit Details</button>
                        <button type="button" onClick={handleToggleStatus} disabled={!permissions.can_edit}>
                          {selectedFacility.status === "active" ? "Set Paused" : "Set Active"}
                        </button>
                        <button type="button" className="danger" onClick={handleDeleteFacility} disabled={!permissions.can_delete}>Delete</button>
                      </div>
                    ) : null}
                  </div>
                </div>
                <section className="facilities-section-card facilities-combined-card facilities-unified-section">
                  <h4>Facility Details</h4>
                  <div className="noticeboard-detail-grid">
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Name</span><strong>{selectedFacility.name}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Status</span><strong>{selectedFacility.status}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Type</span><strong>{selectedFacility.type}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Created Date</span><strong>{formatDate(selectedFacility.created_at)}</strong></div>
                    <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box"><span>Description</span><p>{selectedFacility.description || "No description added."}</p></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Total Attachments</span><strong>{parsedAttachments.length}</strong></div>
                    {parsedAttachments.length > 0 ? (
                      <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box">
                        <span>Image Preview</span>
                        <div className="noticeboard-attachment-preview-grid facilities-preview-grid">
                          {parsedAttachments.map((item, index) => (
                            <div key={`${item.url || item.value}-${index}`} className="noticeboard-attachment-preview-card facilities-preview-card">
                              <img src={item.previewUrl || item.url || item.value} alt={item.name} className="noticeboard-attachment-preview-image facilities-preview-image" />
                              <div className="noticeboard-attachment-meta"><strong>{item.name}</strong></div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box">
                        <span>Image Preview</span>
                        <p className="noticeboard-muted">No attachments added yet.</p>
                      </div>
                    )}
                  </div>
                </section>
              </article>
            ) : null}
          </div>
          ) : null}
        </div>
        ) : null}
        {previewFacility ? (
          <div className="ev-preview-backdrop" onClick={() => setPreviewFacility(null)}>
            <article className="ev-preview-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
              <button type="button" className="ev-preview-close" onClick={() => setPreviewFacility(null)} aria-label="Close facility details">
                <X size={16} />
              </button>
              <div className="ev-preview-head">
                <span className={`ev-chip ${getStatusTone(previewFacility.status) === "paused" ? "inactive" : ""}`}>{previewFacility.status}</span>
                <span className="ev-date">{formatDate(previewFacility.created_at)}</span>
              </div>
              <h3 className="ev-detail-title">{previewFacility.name}</h3>
              <p className="ev-detail-message">{previewFacility.description || "No description added."}</p>
              <div className="ev-detail-meta">
                <div>Type: {previewFacility.type || "-"}</div>
                <div>Attachments: {(previewFacility.attachments || []).length}</div>
                <div>Updated: {formatDate(previewFacility.updated_at)}</div>
              </div>
              {previewImageAttachments.length > 0 ? (
                <div className="ev-attachment-list">
                  {previewImageAttachments.map((item, index) => (
                    <a
                      key={`${item.value}-${index}`}
                      href={item.value}
                      target={item.isDataUrl ? undefined : "_blank"}
                      rel={item.isDataUrl ? undefined : "noreferrer"}
                      download={item.name}
                      className="ev-attachment-thumb-link"
                    >
                      <img src={item.previewUrl || item.value} alt={item.name} className="ev-attachment-thumb" />
                    </a>
                  ))}
                </div>
              ) : null}
            </article>
          </div>
        ) : null}
        </>
      ) : null}
    </section>
  );
}

export default FacilitiesWorkspace;
