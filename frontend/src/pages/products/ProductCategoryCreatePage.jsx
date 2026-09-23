import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Box, CloudUpload, Image as ImageIcon, LayoutPanelTop, Sparkles, TreePine } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { ToastContainer, toast } from "react-toastify";
import PageShell from "../../components/layout/PageShell";
import { api } from "../../lib/apiClient";
import { usePermissions } from "../../context/PermissionsContext";
import "react-toastify/dist/ReactToastify.css";

const DEFAULT_PERMISSIONS = { can_view: true, can_add: true, can_edit: true, can_delete: true };
import "../../components/products/ProductCreateWizard.css";
import "./ProductsPage.css";

const MAX_IMAGE_BYTES = 1024 * 1024;

function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function formatFileSize(bytes) {
  const size = Number(bytes);
  if (!Number.isFinite(size) || size <= 0) return "";
  const kb = size / 1024;
  if (kb >= 1024) return `${(kb / 1024).toFixed(2)} MB`;
  return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
}

function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

const CATEGORY_IMAGE_BASE = 800;
const CROP_MAX_ZOOM = 2.5;
const SLIDER_RATIO = 1 / 1;
const CARDS_RATIO = 0.95 / 1.18;

function getCropRatioForDisplayType(displayType) {
  if (displayType === "slider") return SLIDER_RATIO;
  if (displayType === "cards" || displayType === "both") return CARDS_RATIO;
  return SLIDER_RATIO;
}

function getCropRatioLabel(ratio) {
  return ratio === SLIDER_RATIO ? "1:1 square" : "0.95:1.18";
}

function getSecondaryCropInfo(ratio) {
  return ratio === SLIDER_RATIO
    ? { ratio: CARDS_RATIO, label: "Cards preview" }
    : { ratio: SLIDER_RATIO, label: "Slider preview" };
}

function getCropOutputSize(ratio) {
  const height = CATEGORY_IMAGE_BASE;
  const width = Math.round(height * ratio);
  return { width, height };
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Image could not be loaded."));
    img.src = src;
  });
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getCategoryCropAxis({ sourceSize, canvasSize, scale, focusPct }) {
  const renderSize = sourceSize * scale;
  if (renderSize <= canvasSize) {
    return { sOffset: 0, sSize: sourceSize, dOffset: (canvasSize - renderSize) / 2, dSize: renderSize };
  }
  const sSize = canvasSize / scale;
  const center = (focusPct / 100) * sourceSize;
  const sOffset = clamp(center - sSize / 2, 0, Math.max(0, sourceSize - sSize));
  return { sOffset, sSize, dOffset: 0, dSize: canvasSize };
}

async function createCroppedCategoryImage({ file, previewUrl, focusX, focusY, zoom, ratio }) {
  const { width: outputWidth, height: outputHeight } = getCropOutputSize(ratio);
  const sourceImage = await loadImageElement(previewUrl);
  const sourceWidth = sourceImage.naturalWidth || sourceImage.width;
  const sourceHeight = sourceImage.naturalHeight || sourceImage.height;
  const coverBaseScale = Math.max(outputWidth / sourceWidth, outputHeight / sourceHeight);
  const scale = coverBaseScale * zoom;

  const x = getCategoryCropAxis({ sourceSize: sourceWidth, canvasSize: outputWidth, scale, focusPct: focusX });
  const y = getCategoryCropAxis({ sourceSize: sourceHeight, canvasSize: outputHeight, scale, focusPct: focusY });

  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext("2d");

  if (x.dSize < outputWidth || y.dSize < outputHeight) {
    const bg = getCategoryCropAxis({ sourceSize: sourceWidth, canvasSize: outputWidth, scale: coverBaseScale, focusPct: focusX });
    const bgY = getCategoryCropAxis({ sourceSize: sourceHeight, canvasSize: outputHeight, scale: coverBaseScale, focusPct: focusY });
    ctx.save();
    ctx.filter = "blur(18px) brightness(0.82)";
    const pad = 16;
    ctx.drawImage(
      sourceImage,
      bg.sOffset, bgY.sOffset, bg.sSize, bgY.sSize,
      -pad, -pad, outputWidth + pad * 2, outputHeight + pad * 2,
    );
    ctx.restore();
  }

  ctx.drawImage(sourceImage, x.sOffset, y.sOffset, x.sSize, y.sSize, x.dOffset, y.dOffset, x.dSize, y.dSize);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) throw new Error("Cropped image could not be created.");

  const baseName = file.name.replace(/\.[^.]+$/, "") || "category-image";
  return new File([blob], `${baseName}-${outputWidth}x${outputHeight}.jpg`, { type: "image/jpeg" });
}

function ProductCategoryCreatePage() {
  const navigate = useNavigate();
  const { permissions: allPermissions } = usePermissions();
  const permissions = allPermissions?.products || DEFAULT_PERMISSIONS;
  const location = useLocation();
  const returnTo = location.state?.returnTo ?? "/products/category-hierarchy";
  const [selectedTrust, setSelectedTrust] = useState(() => readSelectedTrust());
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState(location.state?.parentId ?? "");
  const [imageFile, setImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const [displayType, setDisplayType] = useState("");
  const [displayOrder, setDisplayOrder] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const redirectTimerRef = useRef(null);
  const [cropDraft, setCropDraft] = useState(null);
  const [cropSaving, setCropSaving] = useState(false);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const cropGestureRef = useRef({
    pointers: new Map(),
    startFocusX: 50,
    startFocusY: 50,
    startZoom: 1,
    startCenterX: 0,
    startCenterY: 0,
    startDistance: 0,
    lockedAxis: null,
  });
  const CROP_DRAG_AXIS_LOCK_THRESHOLD = 6;

  const trustId = useMemo(() => getTrustId(selectedTrust), [selectedTrust]);

  const notifyError = (message) => {
    setError(message);
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches) {
      toast.error(message, {
        position: "top-center",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        theme: "light",
      });
    }
  };

  const activateCropDraft = (item) => {
    if (!item) {
      setCropDraft(null);
      return;
    }
    const ratio = getCropRatioForDisplayType(displayType);
    const { width: outputWidth, height: outputHeight } = getCropOutputSize(ratio);
    setCropDraft({ ...item, ratio, minZoom: item.minZoom ?? 1 });
    loadImageElement(item.previewUrl)
      .then((img) => {
        const naturalWidth = img.naturalWidth || img.width;
        const naturalHeight = img.naturalHeight || img.height;
        const coverBase = Math.max(outputWidth / naturalWidth, outputHeight / naturalHeight);
        const containBase = Math.min(outputWidth / naturalWidth, outputHeight / naturalHeight);
        const minZoom = containBase / coverBase;
        setCropDraft((prev) => (prev && prev.previewUrl === item.previewUrl ? { ...prev, minZoom } : prev));
      })
      .catch(() => {});
  };

  const cancelCrop = () => {
    if (cropDraft?.previewUrl) URL.revokeObjectURL(cropDraft.previewUrl);
    setCropDraft(null);
    setCropSaving(false);
    setIsDraggingCrop(false);
    cropGestureRef.current.pointers.clear();
  };

  const getCropGesturePoints = () => Array.from(cropGestureRef.current.pointers.values());

  const getCropGestureCenter = (points) => {
    if (points.length === 0) return { x: 0, y: 0 };
    const total = points.reduce(
      (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }),
      { x: 0, y: 0 }
    );
    return { x: total.x / points.length, y: total.y / points.length };
  };

  const getCropGestureDistance = (points) => {
    if (points.length < 2) return 0;
    return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
  };

  const resetCropGestureBaseline = (frameElement, draft = cropDraft) => {
    const points = getCropGesturePoints();
    const center = getCropGestureCenter(points);
    const gesture = cropGestureRef.current;
    gesture.startFocusX = Number(draft?.focusX ?? 50);
    gesture.startFocusY = Number(draft?.focusY ?? 50);
    gesture.startZoom = Number(draft?.zoom ?? 1);
    gesture.startCenterX = center.x;
    gesture.startCenterY = center.y;
    gesture.startDistance = getCropGestureDistance(points);
    gesture.frameWidth = frameElement?.clientWidth || 1;
    gesture.frameHeight = frameElement?.clientHeight || 1;
  };

  const handleCropPointerDown = (event) => {
    if (!cropDraft || cropSaving) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    cropGestureRef.current.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    cropGestureRef.current.lockedAxis = null;
    resetCropGestureBaseline(event.currentTarget);
    setIsDraggingCrop(true);
  };

  const handleCropPointerMove = (event) => {
    const gesture = cropGestureRef.current;
    if (!cropDraft || cropSaving || !gesture.pointers.has(event.pointerId)) return;
    event.preventDefault();
    gesture.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    const points = getCropGesturePoints();
    const center = getCropGestureCenter(points);
    let deltaX = center.x - gesture.startCenterX;
    let deltaY = center.y - gesture.startCenterY;
    const frameWidth = gesture.frameWidth || event.currentTarget.clientWidth || 1;
    const frameHeight = gesture.frameHeight || event.currentTarget.clientHeight || 1;
    const nextZoom = points.length >= 2 && gesture.startDistance > 0
      ? clamp(gesture.startZoom * (getCropGestureDistance(points) / gesture.startDistance), cropDraft?.minZoom ?? 1, CROP_MAX_ZOOM)
      : gesture.startZoom;
    const dragScale = Math.max(nextZoom, 1);

    if (points.length < 2) {
      if (!gesture.lockedAxis && Math.hypot(deltaX, deltaY) >= CROP_DRAG_AXIS_LOCK_THRESHOLD) {
        gesture.lockedAxis = Math.abs(deltaX) >= Math.abs(deltaY) ? "x" : "y";
      }
      if (gesture.lockedAxis === "x") deltaY = 0;
      else if (gesture.lockedAxis === "y") deltaX = 0;
    }

    setCropDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        focusX: clamp(gesture.startFocusX - (deltaX / frameWidth) * (100 / dragScale), 0, 100),
        focusY: clamp(gesture.startFocusY - (deltaY / frameHeight) * (100 / dragScale), 0, 100),
        zoom: nextZoom,
      };
    });
  };

  const handleCropPointerEnd = (event) => {
    const gesture = cropGestureRef.current;
    if (!gesture.pointers.has(event.pointerId)) return;
    gesture.pointers.delete(event.pointerId);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (gesture.pointers.size > 0) {
      gesture.lockedAxis = null;
      setCropDraft((current) => {
        resetCropGestureBaseline(event.currentTarget, current);
        return current;
      });
      return;
    }
    setIsDraggingCrop(false);
  };

  const handleCropWheel = (event) => {
    if (!cropDraft || cropSaving) return;
    event.preventDefault();
    const zoomDelta = event.deltaY > 0 ? -0.08 : 0.08;
    setCropDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        zoom: clamp(Number(prev.zoom || 1) + zoomDelta, prev.minZoom ?? 1, CROP_MAX_ZOOM),
      };
    });
  };

  const confirmCategoryCrop = async () => {
    if (!cropDraft || cropSaving) return;
    setCropSaving(true);
    setError("");
    try {
      const croppedFile = await createCroppedCategoryImage(cropDraft);
      setImageFile(croppedFile);
      URL.revokeObjectURL(cropDraft.previewUrl);
      setCropDraft(null);
    } catch (e) {
      notifyError(e.message || "Could not crop image. Please try another photo.");
    } finally {
      setCropSaving(false);
      setIsDraggingCrop(false);
      cropGestureRef.current.pointers.clear();
    }
  };

  useEffect(() => {
    const syncTrust = () => setSelectedTrust(readSelectedTrust());
    syncTrust();
    window.addEventListener("storage", syncTrust);
    return () => window.removeEventListener("storage", syncTrust);
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      if (!trustId) return;
      try {
        const rows = await api.getCategories(trustId);
        if (!active) return;
        setCategories(rows || []);
      } catch {
        if (!active) return;
        setCategories([]);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [trustId]);

  useEffect(() => {
    if (!imageFile) {
      setImagePreviewUrl("");
      return undefined;
    }

    const url = URL.createObjectURL(imageFile);
    setImagePreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const categoryOptionGroups = useMemo(() => {
    const byId = new Map(categories.map((cat) => [String(cat.id), cat]));
    const buildPath = (cat) => {
      const parts = [cat?.name].filter(Boolean);
      let current = cat;
      let guard = 0;

      while (current?.parent_id && guard < 25) {
        const parent = byId.get(String(current.parent_id));
        if (!parent) break;
        parts.unshift(parent.name);
        current = parent;
        guard += 1;
      }

      return parts.join(" > ");
    };

    const roots = [];
    const children = [];

    categories.forEach((cat) => {
      const option = {
        id: cat.id,
        label: cat.name,
      };

      if (!cat.parent_id) {
        roots.push(option);
      } else {
        children.push({
          ...option,
          label: buildPath(cat),
        });
      }
    });

    return { roots, children };
  }, [categories]);

  const topLevel = categories.filter((cat) => !cat.parent_id);

  const handleCreate = async () => {
    if (!name.trim()) {
      notifyError("Category name is required.");
      return;
    }

    const isRootCategory = !parentId;
    const resolvedDisplayType = displayType || (isRootCategory ? "both" : "");
    const targetDisplayTypes =
      resolvedDisplayType === "both"
        ? ["slider", "cards"]
        : resolvedDisplayType
          ? [resolvedDisplayType]
          : [];

    const orderToUse = isRootCategory && !displayType ? "1" : displayOrder;

    if (targetDisplayTypes.length > 0 && orderToUse === "") {
      notifyError("Display order is required when a display type is selected.");
      return;
    }
    if (targetDisplayTypes.length > 0) {
      const orderNumber = Number(orderToUse);
      if (!Number.isFinite(orderNumber) || orderNumber < 0) {
        notifyError("Display order must be a valid number greater than or equal to 0.");
        return;
      }
    }

    setBusy(true);
    setError("");

    try {
      const result = await api.createCategory({
        name: name.trim(),
        parentId: parentId || null,
        trustId,
        imageFile,
      });
      if (!result?.ok) throw new Error(result?.message || "Failed to create category.");

      let displayWarning = "";
      if (targetDisplayTypes.length > 0) {
        try {
          for (const type of targetDisplayTypes) {
            const displayResult = await api.createAppDisplayItem({
              category_id: result.id,
              display_type: type,
              order: Number(orderToUse),
              display_name: displayName.trim() || name.trim(),
            });
            if (!displayResult?.ok && !displayResult?.item) {
              throw new Error(displayResult?.message || "Display setting failed to save.");
            }
          }
        } catch (displayError) {
          displayWarning =
            displayError.message ||
            "Category created, but display setting failed to save.";
        }
      }
      setName("");
      setParentId("");
      setImageFile(null);
      setImagePreviewUrl("");
      setDisplayType("");
      setDisplayOrder("");
      setDisplayName("");
      const notify = displayWarning ? toast.warn : toast.success;
      notify(displayWarning || "Category created successfully.", {
        position: "top-center",
        autoClose: 3000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
        theme: "light",
      });

      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }

      redirectTimerRef.current = window.setTimeout(() => {
        navigate(returnTo);
      }, 3000);
    } catch (e) {
      notifyError(e.message || "Failed to create category.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  return (
    <PageShell
      title="Products"
      hideMobileMenu
      headerContent={
        <div className="module-page-header">
          <button
            type="button"
            className="module-page-back products-back-btn"
            aria-label="Back"
            onClick={() => navigate(returnTo)}
          >
            <ArrowLeft size={16} />
            <span>Back</span>
          </button>
          <div className="module-page-copy">
            <h2>Create Category</h2>
            <p>Add new categories & build your product tree.</p>
          </div>
        </div>
      }
    >
      <section className="category-create-shell">
        <div className="category-create-main">
          <div className="category-create-card-head">
            <div className="category-create-title-badge">
              <TreePine size={22} />
            </div>
            <div>
              <h2>New Category</h2>
              <p>Build your product tree step by step</p>
            </div>
          </div>

          <label className="category-create-field">
            <span>
              <Sparkles size={16} /> Category Name *
            </span>
            <input
              className="setu-input"
              placeholder="e.g. mini skirt"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <label className="category-create-field">
            <span>
              <Box size={16} /> Parent Category
            </span>
            <select className="setu-input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Root / Top Level Category</option>
              {categoryOptionGroups.roots.length > 0 ? (
                <optgroup label="Root Categories">
                  {categoryOptionGroups.roots.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {categoryOptionGroups.children.length > 0 ? (
                <optgroup label="Child Categories">
                  {categoryOptionGroups.children.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </label>

          <div className="category-create-display-block">
            <label className="category-create-field">
              <span>
                <LayoutPanelTop size={16} /> App Display
              </span>
              <select className="setu-input" value={displayType} onChange={(e) => setDisplayType(e.target.value)}>
                <option value="">None</option>
                <option value="slider">Slider</option>
                <option value="cards">Cards</option>
                <option value="both">Both</option>
              </select>
            </label>

            <div className="category-create-display-grid">
              <label className="category-create-field">
                <span>Display Order</span>
                <input
                  className="setu-input"
                  type="number"
                  min="0"
                  placeholder={displayType ? "Required" : "Optional"}
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value)}
                  disabled={!displayType}
                />
              </label>

              <label className="category-create-field">
                <span>Display Name</span>
                <input
                  className="setu-input"
                  type="text"
                  placeholder="Optional"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={!displayType}
                />
              </label>
            </div>
          </div>

          <label className="category-create-field">
            <span>
              <ImageIcon size={16} /> Category Image
            </span>
            <div className="category-upload-zone">
              {imagePreviewUrl ? (
                <div className="category-upload-selected">
                  <div className="category-upload-selected-left">
                    <img className="category-upload-thumb" src={imagePreviewUrl} alt={name || "Selected category"} />
                    <span className="category-upload-file-name">
                      {imageFile?.name || "Selected image"}
                      {imageFile?.size ? ` — ${formatFileSize(imageFile.size)}` : ""}
                    </span>
                  </div>
                  <span className="category-upload-change">Change</span>
                </div>
              ) : (
                <>
                  <CloudUpload size={30} />
                  <strong>Click to upload image</strong>
                  <span>PNG, JPG — max 1MB</span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  if (file && !file.type.startsWith("image/")) {
                    notifyError("Only image files are allowed (PNG, JPG). PDF/DOC files cannot be uploaded.");
                    e.target.value = "";
                    setImageFile(null);
                    return;
                  }
                  if (file && file.size > MAX_IMAGE_BYTES) {
                    notifyError("Image size must be under 1MB.");
                    e.target.value = "";
                    setImageFile(null);
                    return;
                  }
                  setError("");
                  if (file) {
                    activateCropDraft({
                      file,
                      previewUrl: URL.createObjectURL(file),
                      focusX: 50,
                      focusY: 50,
                      zoom: 1,
                    });
                  }
                  e.target.value = "";
                }}
              />
            </div>
          </label>

          <div className="category-create-actions">
            <button
              type="button"
              className="products-action-btn"
              onClick={handleCreate}
              disabled={busy || !permissions.can_add}
              title={!permissions.can_add ? "You do not have add access for products" : ""}
            >
              <Sparkles size={16} />
              {busy ? "Saving..." : "Add Category"}
            </button>
            <button type="button" className="products-mini-btn" onClick={() => navigate("/products/category-hierarchy")}>
              Reset
            </button>
          </div>
          {error ? <div className="products-error">{error}</div> : null}
        </div>

        <aside className="category-create-sidebar">
          <div className="category-preview-card">
            <div className="category-preview-header">
              <span>LIVE PREVIEW</span>
              <span className="preview-dot" />
            </div>
            <div className="category-preview-body">
              <div className="preview-icon">
                {imagePreviewUrl ? (
                  <img className="category-preview-image" src={imagePreviewUrl} alt={name || "Preview"} />
                ) : (
                  <ImageIcon size={34} />
                )}
              </div>
              <strong>{name || "Category Name"}</strong>
            </div>
          </div>

          <div className="category-stats-card">
            <div className="category-stat-row">
              <strong>{categories.length}</strong>
              <span>Total Categories</span>
            </div>
            <div className="category-stat-row">
              <strong>{topLevel.length}</strong>
              <span>Root Categories</span>
            </div>
            <div className="category-stat-row">
              <strong>{Math.max(categories.length - topLevel.length, 0)}</strong>
              <span>Sub-Categories</span>
            </div>
          </div>

          <button type="button" className="category-hierarchy-link" onClick={() => navigate("/products/category-hierarchy")}>
            <TreePine size={18} />
            View Full Hierarchy
          </button>
        </aside>
      </section>

      {cropDraft ? (
        <div className="category-modal-overlay">
          <div className="category-modal crop-modal" onClick={(e) => e.stopPropagation()}>
            <div className="category-modal-header">
              <div>
                <h3>Adjust Category Photo</h3>
                <p>Set the square crop before upload.</p>
              </div>
              <button className="category-modal-close" type="button" onClick={cancelCrop}>
                ✕
              </button>
            </div>

            <div className="crop-modal-body">
              <div className="crop-editor">
                <div
                  className={`crop-frame crop-frame-square ${isDraggingCrop ? "is-dragging" : ""}`}
                  style={{ aspectRatio: cropDraft.ratio }}
                  onPointerDown={handleCropPointerDown}
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerEnd}
                  onPointerCancel={handleCropPointerEnd}
                  onWheel={handleCropWheel}
                  role="presentation"
                >
                  {cropDraft.zoom < 1 && (
                    <img
                      className="crop-frame-bg"
                      src={cropDraft.previewUrl}
                      alt=""
                      aria-hidden="true"
                      style={{ objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%` }}
                    />
                  )}
                  <img
                    src={cropDraft.previewUrl}
                    alt="Selected category crop"
                    style={{
                      objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transformOrigin: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transform: `scale(${cropDraft.zoom / (cropDraft.minZoom ?? 1)})`,
                    }}
                  />
                  <div className="crop-shade" />
                  <span className="crop-ratio-label">{getCropRatioLabel(cropDraft.ratio)}</span>
                </div>
              </div>

              <div className="crop-guidance-panel">
                <div
                  className="crop-frame crop-frame-detail"
                  style={{ aspectRatio: getSecondaryCropInfo(cropDraft.ratio).ratio }}
                >
                  {cropDraft.zoom < 1 && (
                    <img
                      className="crop-frame-bg"
                      src={cropDraft.previewUrl}
                      alt=""
                      aria-hidden="true"
                      style={{ objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%` }}
                    />
                  )}
                  <img
                    src={cropDraft.previewUrl}
                    alt="Other display preview"
                    style={{
                      objectPosition: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transformOrigin: `${cropDraft.focusX}% ${cropDraft.focusY}%`,
                      transform: `scale(${cropDraft.zoom / (cropDraft.minZoom ?? 1)})`,
                    }}
                  />
                  <span className="crop-ratio-label">{getSecondaryCropInfo(cropDraft.ratio).label}</span>
                </div>
                <div className="crop-guidance">
                  <strong>Upload standard</strong>
                  <span>
                    {getCropOutputSize(cropDraft.ratio).width} x {getCropOutputSize(cropDraft.ratio).height} px
                  </span>
                  <span>{getCropRatioLabel(cropDraft.ratio)}</span>
                  <span>Keep the subject centered with a little breathing room</span>
                </div>
              </div>
            </div>

            <div className="crop-modal-actions">
              <button className="btn-outline" type="button" onClick={cancelCrop} disabled={cropSaving}>
                Cancel
              </button>
              <button className="btn-primary" type="button" onClick={confirmCategoryCrop} disabled={cropSaving}>
                {cropSaving ? "Preparing..." : "Use This Crop"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ToastContainer />
    </PageShell>
  );
}

export default ProductCategoryCreatePage;
