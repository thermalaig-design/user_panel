// Shared free-position crop model for the category and product photo croppers.
//
// zoom = 1 means the image just covers the output frame; below/above that it
// shrinks/grows between CROP_MIN_ZOOM and CROP_MAX_ZOOM.
// offsetX/offsetY move the image centre away from the frame centre, as a
// fraction of the frame width/height, so dragging follows the pointer. Per
// axis the image never leaves the frame: when it is larger than the frame its
// edges can't pull inside the frame (no gaps), and when it is smaller it can't
// slide partly outside.

export const CROP_MIN_ZOOM = 0.1;
export const CROP_MAX_ZOOM = 10;

export function clampZoom(value) {
  return Math.min(CROP_MAX_ZOOM, Math.max(CROP_MIN_ZOOM, value));
}

// Keeps offsetX/offsetY within the range described above for this zoom.
export function clampCropOffsets({ naturalWidth, naturalHeight, outputWidth, outputHeight, zoom, offsetX, offsetY }) {
  if (!naturalWidth || !naturalHeight) return { offsetX, offsetY };
  const coverScale = Math.max(outputWidth / naturalWidth, outputHeight / naturalHeight);
  const renderWidth = naturalWidth * coverScale * zoom;
  const renderHeight = naturalHeight * coverScale * zoom;
  const maxX = Math.abs(outputWidth - renderWidth) / (2 * outputWidth);
  const maxY = Math.abs(outputHeight - renderHeight) / (2 * outputHeight);
  return {
    offsetX: Math.min(maxX, Math.max(-maxX, offsetX)),
    offsetY: Math.min(maxY, Math.max(-maxY, offsetY)),
  };
}

// Returns the draft with its offsets clamped for its current zoom.
export function clampCropDraft(draft, outputWidth, outputHeight) {
  return { ...draft, ...clampCropOffsets({ ...draft, outputWidth, outputHeight }) };
}

export function getCropLayout({ naturalWidth, naturalHeight, outputWidth, outputHeight, zoom, offsetX, offsetY }) {
  const coverScale = Math.max(outputWidth / naturalWidth, outputHeight / naturalHeight);
  const scale = coverScale * zoom;
  const renderWidth = naturalWidth * scale;
  const renderHeight = naturalHeight * scale;
  const clamped = clampCropOffsets({ naturalWidth, naturalHeight, outputWidth, outputHeight, zoom, offsetX, offsetY });
  return {
    coverScale,
    renderWidth,
    renderHeight,
    x: (outputWidth - renderWidth) / 2 + clamped.offsetX * outputWidth,
    y: (outputHeight - renderHeight) / 2 + clamped.offsetY * outputHeight,
  };
}

// Inline style that positions the preview <img> exactly like the exported crop
// (percentages of the frame, whose aspect ratio matches the output).
export function getCropPreviewStyle({ naturalWidth, naturalHeight, outputWidth, outputHeight, zoom, offsetX, offsetY }) {
  if (!naturalWidth || !naturalHeight) return { visibility: "hidden" };
  const layout = getCropLayout({ naturalWidth, naturalHeight, outputWidth, outputHeight, zoom, offsetX, offsetY });
  return {
    inset: "auto",
    left: `${(layout.x / outputWidth) * 100}%`,
    top: `${(layout.y / outputHeight) * 100}%`,
    width: `${(layout.renderWidth / outputWidth) * 100}%`,
    height: `${(layout.renderHeight / outputHeight) * 100}%`,
    maxWidth: "none",
    objectFit: "fill",
    transform: "none",
  };
}

// Draws the crop onto a new canvas. When the image doesn't cover the whole
// frame, the gaps get a blurred, stretched-to-cover copy of the same photo.
export function drawCroppedCanvas({ sourceImage, outputWidth, outputHeight, zoom, offsetX, offsetY, blurPx, pad }) {
  const naturalWidth = sourceImage.naturalWidth || sourceImage.width;
  const naturalHeight = sourceImage.naturalHeight || sourceImage.height;
  const layout = getCropLayout({ naturalWidth, naturalHeight, outputWidth, outputHeight, zoom, offsetX, offsetY });

  const canvas = document.createElement("canvas");
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext("2d");

  const coversFrame =
    layout.x <= 0 &&
    layout.y <= 0 &&
    layout.x + layout.renderWidth >= outputWidth &&
    layout.y + layout.renderHeight >= outputHeight;

  if (!coversFrame) {
    const coverWidth = naturalWidth * layout.coverScale;
    const coverHeight = naturalHeight * layout.coverScale;
    ctx.save();
    ctx.filter = `blur(${blurPx}px) brightness(0.82)`;
    ctx.drawImage(
      sourceImage,
      (outputWidth - coverWidth) / 2 - pad,
      (outputHeight - coverHeight) / 2 - pad,
      coverWidth + pad * 2,
      coverHeight + pad * 2,
    );
    ctx.restore();
  }

  ctx.drawImage(sourceImage, layout.x, layout.y, layout.renderWidth, layout.renderHeight);
  return canvas;
}
