import { useEffect, useRef, useState } from "react";
import { Check, ImageIcon, Info, Move, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { getLoaderColor, readableTextOn } from "../../utils/loaderTheme";
import { CROP_MAX_ZOOM, CROP_MIN_ZOOM, clampCropDraft, drawCroppedCanvas, getCropPreviewStyle } from "./cropMath";
import "./ProductCreateWizard.css";

const CATEGORY_IMAGE_BASE = 800;
const CATEGORY_IMAGE_MAX_OUTPUT_BYTES = 500 * 1024;
const SLIDER_RATIO = 1 / 1;
const CARDS_RATIO = 0.95 / 1.18;

function getCropRatioForViewMode(viewMode) {
  return viewMode === "slider" ? SLIDER_RATIO : CARDS_RATIO;
}

function getCropRatioLabel(ratio) {
  return ratio === SLIDER_RATIO ? "1:1 square" : "0.95:1.18";
}

function getCropViewModeCopy(viewMode) {
  return viewMode === "slider"
    ? "Set the circle crop shown in the Slider."
    : "Set the card crop shown in Cards.";
}

// Applies a crop change and keeps the image inside its allowed range.
function updateCropDraft(draft, patch) {
  const next = { ...draft, ...patch };
  const { outputWidth, outputHeight } = getCropOutputDims(next.ratio);
  return clampCropDraft(next, outputWidth, outputHeight);
}

function getCropOutputDims(ratio) {
  const { width, height } = getCropOutputSize(ratio);
  return { outputWidth: width, outputHeight: height };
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

async function createCroppedCategoryImage({ file, previewUrl, offsetX, offsetY, zoom, ratio }) {
  const { width: outputWidth, height: outputHeight } = getCropOutputSize(ratio);
  const sourceImage = await loadImageElement(previewUrl);
  const canvas = drawCroppedCanvas({ sourceImage, outputWidth, outputHeight, zoom, offsetX, offsetY, blurPx: 18, pad: 16 });

  // Step quality down until the file fits the target size.
  let blob = null;
  for (const quality of [0.92, 0.82, 0.74, 0.66]) {
    blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= CATEGORY_IMAGE_MAX_OUTPUT_BYTES) break;
  }
  if (!blob) throw new Error("Cropped image could not be created.");

  const baseName = file.name.replace(/\.[^.]+$/, "") || "category-image";
  return new File([blob], `${baseName}-${outputWidth}x${outputHeight}.jpg`, { type: "image/jpeg" });
}

// "Adjust Category Photo" modal. Mount it only while a file is being cropped;
// it owns the crop state and calls onConfirm(croppedFile) / onCancel().
// A rejected onConfirm promise keeps the modal open and is reported via onError.
function CategoryPhotoCropModal({ file, categoryName = "", onConfirm, onCancel, onError }) {
  const [cropDraft, setCropDraft] = useState(null);
  const [cropViewMode, setCropViewMode] = useState("cards");
  const [cropSaving, setCropSaving] = useState(false);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const cropGestureRef = useRef({
    pointers: new Map(),
    startOffsetX: 0,
    startOffsetY: 0,
    startZoom: 1,
    startCenterX: 0,
    startCenterY: 0,
    startDistance: 0,
  });

  useEffect(() => {
    const previewUrl = URL.createObjectURL(file);
    const ratio = CARDS_RATIO;
    setCropViewMode("cards");
    setCropDraft({ file, previewUrl, offsetX: 0, offsetY: 0, zoom: 1, ratio });
    let active = true;
    loadImageElement(previewUrl)
      .then((img) => {
        const naturalWidth = img.naturalWidth || img.width;
        const naturalHeight = img.naturalHeight || img.height;
        if (active) setCropDraft((prev) => (prev && prev.previewUrl === previewUrl ? { ...prev, naturalWidth, naturalHeight } : prev));
      })
      .catch(() => {});
    return () => {
      active = false;
      URL.revokeObjectURL(previewUrl);
    };
  }, [file]);

  // Native, non-passive wheel listener: React's onWheel is passive, so
  // preventDefault there is ignored and a trackpad pinch (ctrl+wheel) would
  // zoom the whole browser page instead of the crop.
  const cropFrameRef = useRef(null);
  const wheelActive = Boolean(cropDraft) && !cropSaving;
  useEffect(() => {
    const frame = cropFrameRef.current;
    if (!frame || !wheelActive) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      const zoomDelta = event.ctrlKey
        ? clamp(-event.deltaY * 0.01, -0.2, 0.2)
        : event.deltaY > 0 ? -0.08 : 0.08;
      setCropDraft((prev) => {
        if (!prev) return prev;
        return updateCropDraft(prev, { zoom: clamp(Number(prev.zoom || 1) + zoomDelta, CROP_MIN_ZOOM, CROP_MAX_ZOOM) });
      });
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [wheelActive]);

  if (!cropDraft) return null;

  const switchCropViewMode = (nextMode) => {
    if (cropSaving || cropViewMode === nextMode) return;
    const ratio = getCropRatioForViewMode(nextMode);
    setCropViewMode(nextMode);
    setCropDraft((prev) => (prev ? updateCropDraft(prev, { ratio }) : prev));
  };

  const getCropGesturePoints = () => Array.from(cropGestureRef.current.pointers.values());

  const getCropGestureCenter = (points) => {
    if (points.length === 0) return { x: 0, y: 0 };
    const total = points.reduce((sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y }), { x: 0, y: 0 });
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
    gesture.startOffsetX = Number(draft?.offsetX ?? 0);
    gesture.startOffsetY = Number(draft?.offsetY ?? 0);
    gesture.startZoom = Number(draft?.zoom ?? 1);
    gesture.startCenterX = center.x;
    gesture.startCenterY = center.y;
    gesture.startDistance = getCropGestureDistance(points);
    gesture.frameWidth = frameElement?.clientWidth || 1;
    gesture.frameHeight = frameElement?.clientHeight || 1;
  };

  const handleCropPointerDown = (event) => {
    if (cropSaving) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    cropGestureRef.current.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    resetCropGestureBaseline(event.currentTarget);
    setIsDraggingCrop(true);
  };

  const handleCropPointerMove = (event) => {
    const gesture = cropGestureRef.current;
    if (cropSaving || !gesture.pointers.has(event.pointerId)) return;
    event.preventDefault();
    gesture.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    const points = getCropGesturePoints();
    const center = getCropGestureCenter(points);
    const deltaX = center.x - gesture.startCenterX;
    const deltaY = center.y - gesture.startCenterY;
    const frameWidth = gesture.frameWidth || event.currentTarget.clientWidth || 1;
    const frameHeight = gesture.frameHeight || event.currentTarget.clientHeight || 1;
    const nextZoom = points.length >= 2 && gesture.startDistance > 0
      ? clamp(gesture.startZoom * (getCropGestureDistance(points) / gesture.startDistance), CROP_MIN_ZOOM, CROP_MAX_ZOOM)
      : gesture.startZoom;

    setCropDraft((prev) => {
      if (!prev) return prev;
      return updateCropDraft(prev, {
        offsetX: gesture.startOffsetX + deltaX / frameWidth,
        offsetY: gesture.startOffsetY + deltaY / frameHeight,
        zoom: nextZoom,
      });
    });
  };

  const handleCropPointerEnd = (event) => {
    const gesture = cropGestureRef.current;
    if (!gesture.pointers.has(event.pointerId)) return;
    gesture.pointers.delete(event.pointerId);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (gesture.pointers.size > 0) {
      setCropDraft((current) => {
        resetCropGestureBaseline(event.currentTarget, current);
        return current;
      });
      return;
    }
    setIsDraggingCrop(false);
  };

  const isInitialCrop =
    cropViewMode === "cards" &&
    Number(cropDraft.zoom) === 1 &&
    Number(cropDraft.offsetX) === 0 &&
    Number(cropDraft.offsetY) === 0;

  // Back to how the photo first opened: Cards view, centred, no zoom.
  const handleReset = () => {
    if (cropSaving) return;
    cropGestureRef.current.pointers.clear();
    setIsDraggingCrop(false);
    setCropViewMode("cards");
    setCropDraft((prev) => (prev ? updateCropDraft(prev, { ratio: CARDS_RATIO, offsetX: 0, offsetY: 0, zoom: 1 }) : prev));
  };

  const viewLabel = cropViewMode === "slider" ? "Slider" : "Cards";
  const outputSize = getCropOutputSize(cropDraft.ratio);
  const previewImageStyle = getCropPreviewStyle({ ...cropDraft, ...getCropOutputDims(cropDraft.ratio) });
  const setZoom = (value) => {
    if (cropSaving) return;
    setCropDraft((prev) => (prev ? updateCropDraft(prev, { zoom: clamp(Number(value), CROP_MIN_ZOOM, CROP_MAX_ZOOM) }) : prev));
  };

  const themeColor = getLoaderColor();
  const themeStyle = themeColor ? { "--ta": themeColor, "--ta-text": readableTextOn(themeColor) } : undefined;

  const handleCancel = () => {
    if (cropSaving) return;
    cropGestureRef.current.pointers.clear();
    onCancel?.();
  };

  const handleConfirm = async () => {
    if (cropSaving) return;
    setCropSaving(true);
    try {
      const croppedFile = await createCroppedCategoryImage(cropDraft);
      cropGestureRef.current.pointers.clear();
      await onConfirm?.(croppedFile);
    } catch (e) {
      onError?.(e?.message || "Could not crop image. Please try another photo.");
      setCropSaving(false);
      setIsDraggingCrop(false);
    }
  };

  return (
    <div className="category-modal-overlay crop-overlay">
      <div className="category-modal crop-modal" style={themeStyle} onClick={(e) => e.stopPropagation()}>
        <div className="category-modal-header">
          <div>
            <h3>Adjust Category Photo</h3>
            <p className="crop-mobile-sub">{getCropViewModeCopy(cropViewMode)}</p>
            <p className="crop-desk-sub">
              Set the crop shown in <strong>{viewLabel}</strong>
              {categoryName ? ` for the “${categoryName}” category` : ""}.
            </p>
          </div>
          <button className="category-modal-close" type="button" onClick={() => !cropSaving && setConfirmClose(true)} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="crop-view-toggle" role="group" aria-label="Preview as">
          <button
            type="button"
            className={cropViewMode === "cards" ? "crop-view-toggle-btn active" : "crop-view-toggle-btn"}
            onClick={() => switchCropViewMode("cards")}
            disabled={cropSaving}
          >
            Cards
          </button>
          <button
            type="button"
            className={cropViewMode === "slider" ? "crop-view-toggle-btn active" : "crop-view-toggle-btn"}
            onClick={() => switchCropViewMode("slider")}
            disabled={cropSaving}
          >
            Slider
          </button>
        </div>

        <div className="crop-modal-body crop-modal-body-single">
          <div className="crop-editor">
            <div
              className={`crop-frame crop-frame-square ${cropViewMode === "slider" ? "is-circle" : ""} ${isDraggingCrop ? "is-dragging" : ""}`}
              style={{ aspectRatio: cropDraft.ratio }}
              onPointerDown={handleCropPointerDown}
              onPointerMove={handleCropPointerMove}
              onPointerUp={handleCropPointerEnd}
              onPointerCancel={handleCropPointerEnd}
              ref={cropFrameRef}
              role="presentation"
            >
              <img className="crop-frame-bg" src={cropDraft.previewUrl} alt="" aria-hidden="true" />
              <img
                src={cropDraft.previewUrl}
                alt="Selected category crop"
                draggable={false}
                style={getCropPreviewStyle({
                  ...cropDraft,
                  ...getCropOutputDims(cropDraft.ratio),
                })}
              />
              <span className="crop-ratio-label">{getCropRatioLabel(cropDraft.ratio)}</span>
              <span className="crop-edit-badge" aria-hidden="true" title="Drag to move, pinch or scroll to zoom">
                <Move size={16} />
              </span>
            </div>
            <p className="crop-hint">Drag the photo to reposition · scroll or use the slider to zoom</p>
          </div>

          <div className="crop-guidance-panel">
            <div className="crop-guidance">
              <strong>Upload standard</strong>
              <span>
                {getCropOutputSize(cropDraft.ratio).width} x {getCropOutputSize(cropDraft.ratio).height} px
              </span>
              <span>{getCropRatioLabel(cropDraft.ratio)}</span>
              <span>Keep the subject centered with a little breathing room</span>
            </div>
          </div>

          {/* Desktop-only side panel (hidden on phones, which keep the layout above). */}
          <div className="crop-side">
            <p className="crop-side-label">Where it shows</p>
            <div className="crop-view-toggle crop-side-toggle" role="group" aria-label="Where it shows">
              {["cards", "slider"].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={cropViewMode === mode ? "crop-view-toggle-btn active" : "crop-view-toggle-btn"}
                  onClick={() => switchCropViewMode(mode)}
                  disabled={cropSaving}
                >
                  {mode === "slider" ? "Slider" : "Cards"}
                </button>
              ))}
            </div>

            <div className="crop-side-card">
              <strong>Upload standard</strong>
              <div className="crop-side-specs">
                <div>
                  <span>Size</span>
                  <b>
                    {outputSize.width} × {outputSize.height} px
                  </b>
                </div>
                <div>
                  <span>Ratio</span>
                  <b>{getCropRatioLabel(cropDraft.ratio)}</b>
                </div>
              </div>
              <p className="crop-side-tip">
                <Info size={14} aria-hidden="true" />
                Keep the subject centered with a little breathing room
              </p>
            </div>

            <div className="crop-side-zoom">
              <div className="crop-side-zoom-head">
                <p className="crop-side-label">Zoom</p>
                <span>{Math.round(Number(cropDraft.zoom || 1) * 100)}%</span>
              </div>
              <div className="crop-side-zoom-row">
                <ZoomOut size={16} aria-hidden="true" />
                <input
                  type="range"
                  min={CROP_MIN_ZOOM}
                  max={CROP_MAX_ZOOM}
                  step="0.01"
                  value={Number(cropDraft.zoom || 1)}
                  onChange={(e) => setZoom(e.target.value)}
                  disabled={cropSaving}
                  aria-label="Zoom"
                />
                <ZoomIn size={16} aria-hidden="true" />
              </div>
            </div>

            <p className="crop-side-label">Preview in app</p>
            <div className="crop-side-preview-card">
              <span
                className={cropViewMode === "slider" ? "crop-side-thumb is-circle" : "crop-side-thumb"}
                style={{ aspectRatio: cropDraft.ratio }}
              >
                {cropDraft.naturalWidth ? (
                  <>
                    <img className="crop-side-thumb-bg" src={cropDraft.previewUrl} alt="" aria-hidden="true" />
                    <img src={cropDraft.previewUrl} alt="" aria-hidden="true" style={previewImageStyle} />
                  </>
                ) : (
                  <ImageIcon size={18} />
                )}
              </span>
              <div>
                <strong>{categoryName || "Category"}</strong>
                <span>How members see it in {viewLabel}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="crop-modal-actions">
          <button className="crop-reset-btn" type="button" onClick={handleReset} disabled={cropSaving || isInitialCrop}>
            <RotateCcw size={15} />
            Reset
          </button>
          <button className="crop-cancel-btn" type="button" onClick={() => !cropSaving && setConfirmClose(true)} disabled={cropSaving}>
            Cancel
          </button>
          <button className="btn-primary" type="button" onClick={handleConfirm} disabled={cropSaving}>
            <span className="crop-save-icon" aria-hidden="true">
              <Check size={16} />
            </span>
            {cropSaving ? "Saving..." : "Save image"}
          </button>
        </div>
      </div>

      {confirmClose ? (
        <div className="crop-confirm-overlay" role="presentation" onClick={() => setConfirmClose(false)}>
          <div className="crop-confirm" style={themeStyle} role="alertdialog" aria-modal="true" aria-labelledby="crop-confirm-title" onClick={(e) => e.stopPropagation()}>
            <h4 id="crop-confirm-title">Are you sure?</h4>
            <p>If you close now, this photo won't be saved.</p>
            <div className="crop-confirm-actions">
              <button type="button" className="crop-confirm-btn" onClick={() => setConfirmClose(false)}>
                Keep editing
              </button>
              <button
                type="button"
                className="crop-confirm-btn danger"
                onClick={() => {
                  setConfirmClose(false);
                  handleCancel();
                }}
              >
                Yes, close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default CategoryPhotoCropModal;
