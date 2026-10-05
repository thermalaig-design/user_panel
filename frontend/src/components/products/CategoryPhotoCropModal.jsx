import { useEffect, useRef, useState } from "react";
import "./ProductCreateWizard.css";

const CATEGORY_IMAGE_BASE = 800;
const CATEGORY_IMAGE_MAX_OUTPUT_BYTES = 500 * 1024;
const CROP_MAX_ZOOM = 2.5;
const CROP_DRAG_AXIS_LOCK_THRESHOLD = 6;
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

async function computeMinZoomForRatio(previewUrl, ratio) {
  const { width: outputWidth, height: outputHeight } = getCropOutputSize(ratio);
  const img = await loadImageElement(previewUrl);
  const naturalWidth = img.naturalWidth || img.width;
  const naturalHeight = img.naturalHeight || img.height;
  const coverBase = Math.max(outputWidth / naturalWidth, outputHeight / naturalHeight);
  const containBase = Math.min(outputWidth / naturalWidth, outputHeight / naturalHeight);
  return containBase / coverBase;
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
function CategoryPhotoCropModal({ file, onConfirm, onCancel, onError }) {
  const [cropDraft, setCropDraft] = useState(null);
  const [cropViewMode, setCropViewMode] = useState("cards");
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

  useEffect(() => {
    const previewUrl = URL.createObjectURL(file);
    const ratio = CARDS_RATIO;
    setCropViewMode("cards");
    setCropDraft({ file, previewUrl, focusX: 50, focusY: 50, zoom: 1, minZoom: 1, ratio });
    let active = true;
    computeMinZoomForRatio(previewUrl, ratio)
      .then((minZoom) => {
        if (active) setCropDraft((prev) => (prev && prev.previewUrl === previewUrl ? { ...prev, minZoom } : prev));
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
        return { ...prev, zoom: clamp(Number(prev.zoom || 1) + zoomDelta, prev.minZoom ?? 1, CROP_MAX_ZOOM) };
      });
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [wheelActive]);

  if (!cropDraft) return null;

  const switchCropViewMode = (nextMode) => {
    if (cropSaving || cropViewMode === nextMode) return;
    const ratio = getCropRatioForViewMode(nextMode);
    const { previewUrl } = cropDraft;
    setCropViewMode(nextMode);
    setCropDraft((prev) => (prev ? { ...prev, ratio } : prev));
    computeMinZoomForRatio(previewUrl, ratio)
      .then((minZoom) => {
        setCropDraft((prev) => {
          if (!prev || prev.previewUrl !== previewUrl) return prev;
          return { ...prev, minZoom, zoom: clamp(prev.zoom ?? 1, minZoom, CROP_MAX_ZOOM) };
        });
      })
      .catch(() => {});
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
    if (cropSaving) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    cropGestureRef.current.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    cropGestureRef.current.lockedAxis = null;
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
    let deltaX = center.x - gesture.startCenterX;
    let deltaY = center.y - gesture.startCenterY;
    const frameWidth = gesture.frameWidth || event.currentTarget.clientWidth || 1;
    const frameHeight = gesture.frameHeight || event.currentTarget.clientHeight || 1;
    const nextZoom = points.length >= 2 && gesture.startDistance > 0
      ? clamp(gesture.startZoom * (getCropGestureDistance(points) / gesture.startDistance), cropDraft.minZoom ?? 1, CROP_MAX_ZOOM)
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
        focusX: clamp(gesture.startFocusX + (deltaX / frameWidth) * (100 / dragScale), 0, 100),
        focusY: clamp(gesture.startFocusY + (deltaY / frameHeight) * (100 / dragScale), 0, 100),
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
    <div className="category-modal-overlay">
      <div className="category-modal crop-modal" onClick={(e) => e.stopPropagation()}>
        <div className="category-modal-header">
          <div>
            <h3>Adjust Category Photo</h3>
            <p>{getCropViewModeCopy(cropViewMode)}</p>
          </div>
          <button className="category-modal-close" type="button" onClick={handleCancel}>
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
          <button className="btn-outline" type="button" onClick={handleCancel} disabled={cropSaving}>
            Cancel
          </button>
          <button className="btn-primary" type="button" onClick={handleConfirm} disabled={cropSaving}>
            {cropSaving ? "Preparing..." : "Use This Crop"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default CategoryPhotoCropModal;
