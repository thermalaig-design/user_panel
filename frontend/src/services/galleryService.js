import { cachedQuery, invalidateCache } from "../utils/responseCache";
import { getAuthHeaders } from "./authHeaders";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

async function parse(res, fallback) {
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(payload.message || fallback);
  return payload;
}

export async function fetchFolders(trustId, userId) {
  const params = new URLSearchParams();
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  return cachedQuery(
    `gallery:folders:${trustId}:${userId}`,
    async () => {
      const res = await fetch(`${API_BASE_URL}/gallery/folders?${params.toString()}`, { headers: getAuthHeaders() });
      return parse(res, "Failed to fetch folders");
    },
    15000
  );
}

export async function createFolder(input) {
  const res = await fetch(`${API_BASE_URL}/gallery/folders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(input)
  });
  const payload = await parse(res, "Failed to create folder");
  invalidateCache("gallery:folders:");
  return payload;
}

export async function fetchPhotos(folderId, userId) {
  const params = new URLSearchParams();
  if (folderId) params.set("folderId", folderId);
  if (userId) params.set("userId", userId);
  return cachedQuery(
    `gallery:photos:${folderId}:${userId}`,
    async () => {
      const res = await fetch(`${API_BASE_URL}/gallery/photos?${params.toString()}`, { headers: getAuthHeaders() });
      return parse(res, "Failed to fetch photos");
    },
    15000
  );
}

export async function createPhoto(input) {
  const res = await fetch(`${API_BASE_URL}/gallery/photos`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(input)
  });
  const payload = await parse(res, "Failed to create photo");
  invalidateCache("gallery:photos:");
  invalidateCache("gallery:folders:");
  return payload;
}

export async function uploadGalleryPhoto(value, { trustId, folderId, userId, name = "" } = {}) {
  const res = await fetch(`${API_BASE_URL}/gallery/photos/upload`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify({ value, trustId, folderId, userId, name })
  });
  const payload = await parse(res, "Failed to upload gallery image");
  return payload.data;
}

export async function updateFolder(folderId, input) {
  const res = await fetch(`${API_BASE_URL}/gallery/folders/${folderId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...getAuthHeaders() },
    body: JSON.stringify(input)
  });
  const payload = await parse(res, "Failed to update folder");
  invalidateCache("gallery:folders:");
  return payload;
}

export async function deleteFolder(folderId, userId) {
  const params = new URLSearchParams();
  if (userId) params.set("userId", userId);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE_URL}/gallery/folders/${folderId}${suffix}`, {
    method: "DELETE",
    headers: getAuthHeaders()
  });
  const payload = await parse(res, "Failed to delete folder");
  invalidateCache("gallery:folders:");
  invalidateCache("gallery:photos:");
  return payload;
}

export async function deletePhoto(photoId, userId) {
  const params = new URLSearchParams();
  if (userId) params.set("userId", userId);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE_URL}/gallery/photos/${photoId}${suffix}`, {
    method: "DELETE",
    headers: getAuthHeaders()
  });
  const payload = await parse(res, "Failed to delete photo");
  invalidateCache("gallery:photos:");
  invalidateCache("gallery:folders:");
  return payload;
}
