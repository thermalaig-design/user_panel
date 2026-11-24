import { useEffect, useMemo } from "react";

// Shared image helpers for a variant row. A row keeps its images in three lists
// (saved images, images copied from the base product, newly picked files); each
// carries a sort_order so the three can be shown and saved as one ordered set
// whose first entry is the cover photo.

export function useFileUrls(files) {
  const urls = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);
  useEffect(() => () => urls.forEach((url) => URL.revokeObjectURL(url)), [urls]);
  return urls;
}

function baseOrder(row) {
  const orders = [
    ...row.existingImages.map((image) => Number(image.sort_order) || 0),
    ...(row.inheritedImages || []).map((image) => Number(image.sort_order) || 0),
  ];
  return orders.length ? Math.max(...orders) + 1 : 0;
}

// Sort orders of row.newImageFiles, index-aligned. Falls back to "after everything else".
export function newImageOrders(row) {
  const aligned = Array.isArray(row.newImageOrders) && row.newImageOrders.length === row.newImageFiles.length;
  const base = baseOrder(row);
  return row.newImageFiles.map((_, index) => (aligned ? row.newImageOrders[index] : base + index));
}

// All of the row's images as one list, cover first.
export function getRowImages(row) {
  const orders = newImageOrders(row);
  const items = [
    ...row.existingImages.map((image) => ({ kind: "existing", uid: `e-${image.id}`, url: image.image_url, order: Number(image.sort_order) || 0, ref: image })),
    ...(row.inheritedImages || []).map((image) => ({ kind: "inherited", uid: `i-${image.source_image_id}`, url: image.image_url, order: Number(image.sort_order) || 0, ref: image })),
    ...row.newImageFiles.map((file, index) => ({ kind: "new", uid: `n-${index}-${file.name}-${file.size}`, file, order: orders[index] })),
  ];
  return items.map((item, position) => ({ ...item, position })).sort((a, b) => a.order - b.order || a.position - b.position);
}

// Row patch that stores `items` (in display order, cover first) back onto the row.
export function applyImageItems(row, items, removedIds = []) {
  const placed = items.map((item, position) => ({ ...item, order: position }));
  const fresh = placed.filter((item) => item.kind === "new");
  return {
    existingImages: placed.filter((item) => item.kind === "existing").map((item) => ({ ...item.ref, sort_order: item.order })),
    inheritedImages: placed.filter((item) => item.kind === "inherited").map((item) => ({ ...item.ref, sort_order: item.order })),
    newImageFiles: fresh.map((item) => item.file),
    newImageOrders: fresh.map((item) => item.order),
    removedImageIds: [...new Set([...row.removedImageIds, ...removedIds])],
  };
}

export function appendNewFiles(row, files) {
  const current = newImageOrders(row);
  const next = Math.max(baseOrder(row), ...current.map((order) => order + 1), 0);
  return {
    newImageFiles: [...row.newImageFiles, ...files],
    newImageOrders: [...current, ...files.map((_, index) => next + index)],
  };
}

export function dropNewFile(row, index) {
  return {
    newImageFiles: row.newImageFiles.filter((_, i) => i !== index),
    newImageOrders: newImageOrders(row).filter((_, i) => i !== index),
  };
}
