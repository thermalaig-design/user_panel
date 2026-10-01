import { ArrowLeft, Pencil, Search, UploadCloud, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  createDonationEntry,
  deleteDonationEntry,
  fetchDonationById,
  fetchDonationsByTrust,
  updateDonationEntry
} from "../../services/donationsService";
import { parseAttachmentItem, readFileAsDataUrl, serializeAttachmentItem } from "../../utils/attachmentUtils";
import { peekCachedQuery, primeCachedQuery } from "../../utils/responseCache";
import "./EventsWorkspace.css";
import "./NoticeboardWorkspace.css";

const DONATION_STATUS_OPTIONS = ["active", "inactive"];
const DONATION_AMOUNT_TYPE_OPTIONS = ["fixed", "variable", "monthly"];
const DONATION_TYPE_OPTIONS = ["general", "vip"];
const PARTIAL_MONEY_RE = /^\d*(?:\.\d{0,2})?$/;
const MONEY_RE = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;
const MAX_ATTACHMENTS = 3;
const MAX_IMAGE_BYTES = 25 * 1024;
const ITEMS_PER_PAGE = 10;
const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
const DONATIONS_CACHE_TTL_MS = 15 * 60 * 1000;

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
// entered without navigation state — e.g. the sidebar's Donations link
// navigates straight to "/donations" with no state, unlike the Quick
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

function formatMoney(value) {
  if (value === null || value === undefined || value === "") return "-";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value);
  const hasDecimals = Math.round(amount * 100) % 100 !== 0;
  return amount.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2
  });
}

function renameWithExtension(fileName, nextExtension) {
  const cleanName = String(fileName || "donation").trim() || "donation";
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

function buildStatusCounts(items) {
  return items.reduce(
    (acc, item) => {
      acc.all += 1;
      if (String(item.status || "active").toLowerCase() === "inactive") acc.inactive += 1;
      else acc.active += 1;
      return acc;
    },
    { all: 0, active: 0, inactive: 0 }
  );
}

const initialForm = {
  name: "",
  description: "",
  amount: "",
  amount_type: "",
  status: "active",
  type: "",
  attachments: []
};

export default function DonationsWorkspace({ trustId: providedTrustId = "" }) {
  const location = useLocation();
  const navigate = useNavigate();
  const trustId = useMemo(() => String(providedTrustId || getTrustIdFromLocation(location)).trim(), [location, providedTrustId]);
  const userId = useMemo(() => getUserId(), []);
  const selectedDonationRouteId = String(location.state?.selectedDonationId || "").trim();
  const isCreateRoute = location.pathname === "/donations/create_donation";
  const isEditRoute = location.pathname === "/donations/edit_details";
  const isFormRoute = isCreateRoute || isEditRoute;
  const routeEditDonationId = new URLSearchParams(location.search).get("id") || "";
  const initialListCacheKey = `donations:list:${trustId}:${userId}::date_latest:all`;
  const cachedList = useMemo(() => peekCachedQuery(initialListCacheKey), [initialListCacheKey]);

  const [donations, setDonations] = useState(() => cachedList?.data || []);
  const [selectedDonation, setSelectedDonation] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("date_latest");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(() => !cachedList);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [permissions, setPermissions] = useState(() => cachedList?.permissions || DEFAULT_PERMISSIONS);
  const [amountWarning, setAmountWarning] = useState("");
  const [form, setForm] = useState(initialForm);
  const [editingDonationId, setEditingDonationId] = useState("");
  const [isDragActive, setIsDragActive] = useState(false);
  const [openActionMenuId, setOpenActionMenuId] = useState("");
  const [previewImage, setPreviewImage] = useState(null);
  const [previewDonation, setPreviewDonation] = useState(null);
  const [isMobileLayout, setIsMobileLayout] = useState(() => window.innerWidth <= 720);
  const [mobileStep, setMobileStep] = useState(1);
  const [mobileGateOpen, setMobileGateOpen] = useState(true);
  const [mobileDraftStatus, setMobileDraftStatus] = useState("");

  const persistDonationList = (nextDonations, nextPermissions = permissions) => {
    primeCachedQuery(
      initialListCacheKey,
      {
        data: nextDonations,
        permissions: nextPermissions
      },
      DONATIONS_CACHE_TTL_MS
    );
  };

  useEffect(() => {
    const handleResize = () => setIsMobileLayout(window.innerWidth <= 720);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (!isMobileLayout || !selectedDonationRouteId || isFormRoute) return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [isFormRoute, isMobileLayout, selectedDonationRouteId]);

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
    if (selectedDonationRouteId) {
      setMobileGateOpen(false);
    }
  }, [isFormRoute, isMobileLayout, selectedDonationRouteId]);

  useEffect(() => {
    if (!trustId) {
      navigate("/dashboard", { replace: true });
    }
  }, [navigate, trustId]);

  const routeState = useMemo(() => ({ trustId }), [trustId]);

  const loadDonations = async () => {
    if (!trustId) return;
    try {
      if (!cachedList) {
        setLoading(true);
      }
      setError("");
      const payload = await fetchDonationsByTrust({ trustId, userId, search: deferredSearch, sortBy, status: statusFilter });
      const nextDonations = payload.data || [];
      setDonations(nextDonations);
      setPermissions(payload.permissions || DEFAULT_PERMISSIONS);
      persistDonationList(nextDonations, payload.permissions || DEFAULT_PERMISSIONS);
    } catch (err) {
      setError(err.message || "Failed to load donations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (cachedList?.data) {
      setDonations(cachedList.data || []);
      setPermissions(cachedList.permissions || DEFAULT_PERMISSIONS);
    }
    loadDonations();
  }, [trustId, userId, deferredSearch, sortBy, statusFilter]);

  const counts = useMemo(() => buildStatusCounts(donations), [donations]);
  const showMobileDetailScreen = isMobileLayout && !isFormRoute && Boolean(selectedDonationRouteId);
  const showMobileWizard = isMobileLayout && !isFormRoute && mobileGateOpen;
  const showMobileListScreen = isMobileLayout && !isFormRoute && !showMobileWizard && !showMobileDetailScreen;
  const totalPages = Math.max(1, Math.ceil(donations.length / ITEMS_PER_PAGE));
  const paginatedDonations = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    return donations.slice(startIndex, startIndex + ITEMS_PER_PAGE);
  }, [currentPage, donations]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, sortBy, statusFilter]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  useEffect(() => {
    if (!isFormRoute || !trustId || permissions.can_add) return;
    navigate("/donations", { replace: true, state: routeState });
  }, [isFormRoute, navigate, permissions.can_add, routeState, trustId]);

  useEffect(() => {
    if (!isEditRoute || !trustId || permissions.can_edit) return;
    navigate("/donations", { replace: true, state: routeState });
  }, [isEditRoute, navigate, permissions.can_edit, routeState, trustId]);

  useEffect(() => {
    if (isFormRoute || loading) return;

    const fromList = donations.find((item) => item.id === selectedDonationRouteId);
    if (fromList) {
      setSelectedDonation(fromList);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    if (!selectedDonationRouteId && donations[0]?.id && !isMobileLayout) {
      setSelectedDonation(donations[0]);
      navigate("/donations", { replace: true, state: { ...routeState, selectedDonationId: donations[0].id } });
      return;
    }

    if (!selectedDonationRouteId) {
      setSelectedDonation(null);
      setDetailError("");
      setDetailLoading(false);
      return;
    }

    let ignore = false;
    const loadDetail = async () => {
      try {
        setDetailLoading(true);
        setDetailError("");
        const row = await fetchDonationById(trustId, selectedDonationRouteId, userId);
        if (!ignore) {
          setSelectedDonation(row);
          setDetailError(row ? "" : "Donation details not found.");
        }
      } catch (err) {
        if (!ignore) setDetailError(err.message || "Unable to load donation details.");
      } finally {
        if (!ignore) setDetailLoading(false);
      }
    };
    loadDetail();
    return () => {
      ignore = true;
    };
  }, [donations, isFormRoute, isMobileLayout, loading, navigate, routeState, selectedDonationRouteId, trustId, userId]);

  useEffect(() => {
    if (!isFormRoute) return;

    if (isCreateRoute) {
      setForm(initialForm);
      setEditingDonationId("");
      setError("");
      setAmountWarning("");
      return;
    }

    const targetId = routeEditDonationId || selectedDonationRouteId || selectedDonation?.id || "";
    const donation = donations.find((item) => item.id === targetId) || selectedDonation;
    if (!donation) return;

    setForm({
      name: donation.name || "",
      description: donation.description || "",
      amount: donation.amount ?? "",
      amount_type: donation.amount_type || "",
      status: donation.status || "active",
      type: donation.type || "",
      attachments: (donation.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean)
    });
    setEditingDonationId(donation.id);
    setError("");
    setAmountWarning("");
  }, [donations, isCreateRoute, isFormRoute, routeEditDonationId, selectedDonation, selectedDonationRouteId]);

  const handleAmountChange = (rawValue) => {
    const value = String(rawValue || "").trim();
    if (!value) {
      setAmountWarning("");
      setForm((prev) => ({ ...prev, amount: "" }));
      return;
    }

    if (!PARTIAL_MONEY_RE.test(value)) {
      setAmountWarning("Enter a valid amount using numbers only (e.g., 345000.54).");
    } else {
      setAmountWarning("");
    }

    setForm((prev) => ({ ...prev, amount: value }));
  };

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
    setEditingDonationId("");
    setError("");
    setAmountWarning("");
    navigate("/donations", { state: routeState });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const name = String(form.name || "").trim();
    if (!name) {
      setError("Donation name is required.");
      return;
    }
    const amountValue = String(form.amount || "").trim();
    if (amountValue !== "" && !MONEY_RE.test(amountValue)) {
      setError("Enter a valid amount using numbers only (e.g., 345000.54).");
      return;
    }
    if (amountWarning) {
      setError(amountWarning);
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
        amount: amountValue,
        amount_type: form.amount_type,
        status: form.status,
        type: form.type,
        attachments: form.attachments.map((item) => serializeAttachmentItem(item)).filter(Boolean)
      };

      const saved = editingDonationId
        ? await updateDonationEntry(editingDonationId, payload)
        : await createDonationEntry(payload);

      await loadDonations();
      setForm(initialForm);
      setEditingDonationId("");
      navigate("/donations", { state: { ...routeState, selectedDonationId: saved.id } });
    } catch (err) {
      setError(err.message || "Failed to save donation.");
    } finally {
      setSaving(false);
    }
  };

  const startEditDonation = (donation) => {
    if (!permissions.can_edit || !donation?.id) return;
    setOpenActionMenuId("");
    navigate(`/donations/edit_details?id=${donation.id}`, { state: routeState });
  };

  const handleDeleteDonation = async () => {
    if (!permissions.can_delete) return;
    if (!selectedDonation?.id) return;
    const shouldDelete = window.confirm(`Delete "${selectedDonation.name}"?`);
    if (!shouldDelete) return;

    try {
      setError("");
      setOpenActionMenuId("");
      await deleteDonationEntry(selectedDonation.id, { trustId, userId });
      await loadDonations();
      navigate("/donations", { state: routeState });
    } catch (err) {
      setError(err.message || "Failed to delete donation.");
    }
  };

  const parsedAttachments = useMemo(
    () => (selectedDonation?.attachments || []).map((item, index) => parseAttachmentItem(item, index)).filter(Boolean),
    [selectedDonation]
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
              <h3>{editingDonationId ? "Update Donation" : "Create Donation"}</h3>
              <p>{editingDonationId ? "Update donation details for this trust." : "Add a new donation for this trust."}</p>
            </div>
            <button type="button" className="noticeboard-close-inline" onClick={closeForm}>
              <X size={18} />
            </button>
          </div>

          <form className="noticeboard-inline-form" onSubmit={handleSubmit}>
            <section className="noticeboard-form-section">
              <h4>DONATION FIELDS</h4>
              <div className="noticeboard-form-grid">
                <label className="noticeboard-name-field">
                  <span>Name *</span>
                  <input type="text" placeholder="Enter donation name" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} />
                </label>
                <label>
                  <span>Status</span>
                  <select value={form.status} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.value }))}>
                    {DONATION_STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
                <label>
                  <span>Amount</span>
                  <input type="text" inputMode="decimal" value={form.amount} onChange={(event) => handleAmountChange(event.target.value)} placeholder="Enter amount" />
                  {amountWarning ? <small className="dn-input-warning">{amountWarning}</small> : null}
                </label>
                <label>
                  <span>Amount Type</span>
                  <select value={form.amount_type} onChange={(event) => setForm((prev) => ({ ...prev, amount_type: event.target.value }))}>
                    <option value="">Select amount type</option>
                    {DONATION_AMOUNT_TYPE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
                <label>
                  <span>Type</span>
                  <select value={form.type} onChange={(event) => setForm((prev) => ({ ...prev, type: event.target.value }))}>
                    <option value="">Select type</option>
                    {DONATION_TYPE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
                <label className="noticeboard-wide-box">
                  <span>Description</span>
                  <textarea rows={4} placeholder="Enter description" value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
                </label>
              </div>
            </section>

            <section className="noticeboard-form-section">
              <h4>ATTACHMENTS</h4>
              <div className="noticeboard-attachment-help">
                <span>Upload attachments</span>
                <p>Only images allowed. Max 3 images. Images auto-compress near 20KB - 25KB.</p>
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
                {saving ? "Saving..." : editingDonationId ? "Update Donation" : "Save Donation"}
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
            <h3>Donations</h3>
            <p>Manage donation records from your trust database.</p>
          </div>
          <button type="button" className="noticeboard-add-btn facilities-add-btn" onClick={() => navigate("/donations/create_donation", { state: routeState })} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for donations" : ""}>
            <span>Add Donation</span>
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
              <button type="button" className={mobileDraftStatus === "inactive" ? "noticeboard-mobile-option is-active" : "noticeboard-mobile-option"} onClick={() => setMobileDraftStatus("inactive")}><span>Inactive</span><b>{counts.inactive}</b></button>
              <div className="noticeboard-flow-actions">
                <button type="button" className="noticeboard-mobile-back" onClick={() => setMobileStep(1)}>
                  <ArrowLeft size={16} />
                  <span>Back</span>
                </button>
                <button type="button" className="noticeboard-add-btn" disabled={!mobileDraftStatus} onClick={() => {
                  if (!mobileDraftStatus) return;
                  setStatusFilter(mobileDraftStatus);
                  setMobileGateOpen(false);
                }}>View Donations</button>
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
                  setSearch("");
                  setSortBy("date_latest");
                  setMobileGateOpen(true);
                  setMobileStep(1);
                  setMobileDraftStatus("");
                  navigate("/donations", { replace: true, state: routeState });
                }}>
                  Reset
                </button>
              </div>
              <div className="noticeboard-active-path">
                <span className="ev-filter-chip">{statusFilter === "all" ? "All" : statusFilter === "inactive" ? "Inactive" : "Active"}</span>
              </div>
              <label className="noticeboard-search-box">
                <Search size={16} />
                <input type="search" placeholder="Search donation..." value={search} onChange={(event) => setSearch(event.target.value)} />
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
              {loading ? <div className="noticeboard-empty">Loading donations...</div> : null}
              {!loading && error ? <div className="noticeboard-error">{error}</div> : null}
              {!loading && !error && donations.length === 0 ? <div className="noticeboard-empty">No donations found for this trust.</div> : null}
              {!loading && !error
                ? paginatedDonations.map((donation) => (
                    <button
                      key={donation.id}
                      type="button"
                      className={selectedDonation?.id === donation.id ? "noticeboard-list-card facilities-list-card active" : "noticeboard-list-card facilities-list-card"}
                      onClick={() => navigate("/donations", { state: { ...routeState, selectedDonationId: donation.id } })}
                    >
                      <div className="noticeboard-list-icon facilities-list-icon">{String(donation.name || "D").slice(0, 1).toUpperCase()}</div>
                      <div className="noticeboard-list-copy">
                        <strong>{donation.name}</strong>
                        <span>{donation.amount_type || donation.type || "-"}</span>
                      </div>
                    </button>
                  ))
                : null}
              {!loading && !error && donations.length > 0 ? (
                <div className="noticeboard-pagination">
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>Prev</button>
                  <span>Page {currentPage} / {totalPages}</span>
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>Next</button>
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}

      {showMobileDetailScreen ? (
        <div className="noticeboard-detail-pane facilities-detail-pane achievements-mobile-detail">
          <button type="button" className="noticeboard-mobile-back" onClick={() => navigate("/donations", { state: routeState })}>
            <ArrowLeft size={16} />
            <span>Back to donations</span>
          </button>
          {detailLoading ? <div className="noticeboard-empty noticeboard-detail-card">Loading donation details...</div> : null}
          {!detailLoading && detailError ? <div className="noticeboard-empty noticeboard-detail-card">{detailError}</div> : null}
          {!detailLoading && !detailError && !selectedDonation ? <div className="noticeboard-empty noticeboard-detail-card">Select a donation to view details.</div> : null}
          {selectedDonation ? (
            <article className="noticeboard-detail-card noticeboard-unified-card facilities-detail-stack facilities-unified-card">
              <div className="noticeboard-hero-card facilities-hero-card facilities-unified-hero">
                <div className="noticeboard-hero-avatar facilities-hero-avatar">{String(selectedDonation.name || "D").slice(0, 1).toUpperCase()}</div>
                <div className="noticeboard-hero-copy facilities-hero-copy">
                  <h3>{selectedDonation.name}</h3>
                  <div className="noticeboard-hero-actions">
                    <span className={`noticeboard-status-pill ${selectedDonation.status === "inactive" ? "paused" : "active"}`}>{selectedDonation.status}</span>
                    <button type="button" className="noticeboard-view-btn facilities-view-btn" onClick={() => setPreviewDonation(selectedDonation)}>View Details</button>
                    <div className="noticeboard-card-menu facilities-card-menu">
                      <button type="button" className="noticeboard-pencil-btn facilities-pencil-btn" onClick={() => setOpenActionMenuId((value) => (value === selectedDonation.id ? "" : selectedDonation.id))} disabled={!permissions.can_edit && !permissions.can_delete} aria-label="Open donation actions">
                        <Pencil size={14} />
                      </button>
                      {openActionMenuId === selectedDonation.id ? (
                        <div className="noticeboard-action-menu">
                          <button type="button" onClick={() => startEditDonation(selectedDonation)} disabled={!permissions.can_edit}>Edit Details</button>
                          <button type="button" className="danger" onClick={handleDeleteDonation} disabled={!permissions.can_delete}>Delete</button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              <section className="facilities-section-card facilities-combined-card facilities-unified-section">
                <h4>Donation Details</h4>
                <div className="noticeboard-detail-grid">
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Name</span><strong>{selectedDonation.name || "-"}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Status</span><strong>{selectedDonation.status || "-"}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Amount</span><strong>{selectedDonation.amount !== null && selectedDonation.amount !== undefined ? `Rs. ${formatMoney(selectedDonation.amount)}` : "-"}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Amount Type</span><strong>{selectedDonation.amount_type || "-"}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Type</span><strong>{selectedDonation.type || "-"}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Created Date</span><strong>{formatDate(selectedDonation.created_at)}</strong></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Updated Date</span><strong>{formatDate(selectedDonation.updated_at)}</strong></div>
                  <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box"><span>Description</span><p>{selectedDonation.description || "-"}</p></div>
                  <div className="noticeboard-detail-box facilities-detail-box"><span>Total Attachments</span><strong>{parsedAttachments.length}</strong></div>
                  {parsedAttachments.filter(isImageAttachment).length > 0 ? (
                    <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box">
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
                <h3>All Donations</h3>
                <span className="noticeboard-count-badge facilities-count-badge">{counts.all}</span>
              </div>
              <div className="noticeboard-meta-grid facilities-filter-grid facilities-status-grid">
                <button type="button" className={statusFilter === "all" ? "facilities-filter-chip is-green is-active" : "facilities-filter-chip"} onClick={() => setStatusFilter("all")}>
                  All <strong>{counts.all}</strong>
                </button>
                <button type="button" className={statusFilter === "active" ? "facilities-filter-chip is-blue is-active" : "facilities-filter-chip"} onClick={() => setStatusFilter("active")}>
                  Active <strong>{counts.active}</strong>
                </button>
                <button type="button" className={statusFilter === "inactive" ? "facilities-filter-chip is-slate is-active" : "facilities-filter-chip"} onClick={() => setStatusFilter("inactive")}>
                  Inactive <strong>{counts.inactive}</strong>
                </button>
              </div>
              <button type="button" className="noticeboard-add-btn facilities-add-btn" onClick={() => navigate("/donations/create_donation", { state: routeState })} disabled={!permissions.can_add} title={!permissions.can_add ? "You do not have add access for donations" : ""}>
                <span>Add Donation</span>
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
              {loading ? <div className="noticeboard-empty">Loading donations...</div> : null}
              {!loading && error ? <div className="noticeboard-error">{error}</div> : null}
              {!loading && !error && donations.length === 0 ? <div className="noticeboard-empty">No donations found for this trust.</div> : null}
              {!loading && !error
                ? paginatedDonations.map((donation) => (
                    <button
                      key={donation.id}
                      type="button"
                      className={selectedDonation?.id === donation.id ? "noticeboard-list-card facilities-list-card active" : "noticeboard-list-card facilities-list-card"}
                      onClick={() => navigate("/donations", { state: { ...routeState, selectedDonationId: donation.id } })}
                    >
                      <div className="noticeboard-list-icon facilities-list-icon">{String(donation.name || "D").slice(0, 1).toUpperCase()}</div>
                      <div className="noticeboard-list-copy">
                        <strong>{donation.name}</strong>
                        <span>{donation.amount_type || donation.type || "-"}</span>
                      </div>
                    </button>
                  ))
                : null}
              {!loading && !error && donations.length > 0 ? (
                <div className="noticeboard-pagination">
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === 1} onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}>Prev</button>
                  <span>Page {currentPage} / {totalPages}</span>
                  <button type="button" className="noticeboard-page-btn" disabled={currentPage === totalPages} onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}>Next</button>
                </div>
              ) : null}
            </div>
          </aside>
          ) : null}

          {showDetailPane ? (
          <div className="noticeboard-detail-pane facilities-detail-pane">
            {showMobileDetailScreen ? (
              <button type="button" className="noticeboard-mobile-back" onClick={() => navigate("/donations", { state: routeState })}>
                <ArrowLeft size={16} />
                <span>Back to donations</span>
              </button>
            ) : null}
            {detailLoading ? <div className="noticeboard-empty noticeboard-detail-card">Loading donation details...</div> : null}
            {!detailLoading && detailError ? <div className="noticeboard-empty noticeboard-detail-card">{detailError}</div> : null}
            {!detailLoading && !detailError && !selectedDonation ? <div className="noticeboard-empty noticeboard-detail-card">Select a donation to view details.</div> : null}
            {selectedDonation ? (
              <article className="noticeboard-detail-card noticeboard-unified-card facilities-detail-stack facilities-unified-card">
                <div className="noticeboard-hero-card facilities-hero-card facilities-unified-hero">
                  <div className="noticeboard-hero-avatar facilities-hero-avatar">{String(selectedDonation.name || "D").slice(0, 1).toUpperCase()}</div>
                  <div className="noticeboard-hero-copy facilities-hero-copy">
                    <h3>{selectedDonation.name}</h3>
                    <div className="noticeboard-hero-actions">
                      <span className={`noticeboard-status-pill ${selectedDonation.status === "inactive" ? "paused" : "active"}`}>{selectedDonation.status}</span>
                      <button type="button" className="noticeboard-view-btn facilities-view-btn" onClick={() => setPreviewDonation(selectedDonation)}>View Details</button>
                      <div className="noticeboard-card-menu facilities-card-menu">
                        <button type="button" className="noticeboard-pencil-btn facilities-pencil-btn" onClick={() => setOpenActionMenuId((value) => (value === selectedDonation.id ? "" : selectedDonation.id))} disabled={!permissions.can_edit && !permissions.can_delete} aria-label="Open donation actions">
                          <Pencil size={14} />
                        </button>
                        {openActionMenuId === selectedDonation.id ? (
                          <div className="noticeboard-action-menu">
                            <button type="button" onClick={() => startEditDonation(selectedDonation)} disabled={!permissions.can_edit}>Edit Details</button>
                            <button type="button" className="danger" onClick={handleDeleteDonation} disabled={!permissions.can_delete}>Delete</button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>

                <section className="facilities-section-card facilities-combined-card facilities-unified-section">
                  <h4>Donation Details</h4>
                  <div className="noticeboard-detail-grid">
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Name</span><strong>{selectedDonation.name || "-"}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Status</span><strong>{selectedDonation.status || "-"}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Amount</span><strong>{selectedDonation.amount !== null && selectedDonation.amount !== undefined ? `Rs. ${formatMoney(selectedDonation.amount)}` : "-"}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Amount Type</span><strong>{selectedDonation.amount_type || "-"}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Type</span><strong>{selectedDonation.type || "-"}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Created Date</span><strong>{formatDate(selectedDonation.created_at)}</strong></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Updated Date</span><strong>{formatDate(selectedDonation.updated_at)}</strong></div>
                    <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box"><span>Description</span><p>{selectedDonation.description || "-"}</p></div>
                    <div className="noticeboard-detail-box facilities-detail-box"><span>Total Attachments</span><strong>{parsedAttachments.length}</strong></div>
                    {parsedAttachments.filter(isImageAttachment).length > 0 ? (
                      <div className="noticeboard-detail-box noticeboard-wide-box facilities-detail-box">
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
        </>
      ) : null}

      {previewImage ? (
        <div className="ev-preview-backdrop" onClick={() => setPreviewImage(null)}>
          <article className="ev-image-lightbox" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Image preview">
            <button type="button" className="ev-preview-close" onClick={() => setPreviewImage(null)}>
              <X size={16} />
            </button>
            <img src={previewImage.src} alt={previewImage.alt || "Donation attachment preview"} className="ev-image-lightbox-img" />
          </article>
        </div>
      ) : null}

      {previewDonation ? (
        <div className="ev-preview-backdrop" onClick={() => setPreviewDonation(null)}>
          <article className="ev-preview-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
            <button type="button" className="ev-preview-close" onClick={() => setPreviewDonation(null)}>
              <X size={16} />
            </button>
            <div className="ev-preview-head">
              <span className={`ev-chip ${String(previewDonation.status || "").toLowerCase() === "inactive" ? "inactive" : ""}`}>{previewDonation.status || "-"}</span>
              <span className="ev-date">{formatDate(previewDonation.created_at)}</span>
            </div>
            <h3 className="ev-detail-title">{previewDonation.name}</h3>
            <p className="ev-detail-message">{previewDonation.description || "No description added."}</p>
            <div className="ev-detail-meta">
              <div>Amount: {previewDonation.amount !== null && previewDonation.amount !== undefined ? `Rs. ${formatMoney(previewDonation.amount)}` : "-"}</div>
              <div>Amount Type: {previewDonation.amount_type || "-"}</div>
              <div>Type: {previewDonation.type || "-"}</div>
            </div>
          </article>
        </div>
      ) : null}
    </section>
  );
}
