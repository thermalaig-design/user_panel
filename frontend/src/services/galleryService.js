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
  const res = await fetch(`${API_BASE_URL}/gallery/folders?${params.toString()}`);
  return parse(res, "Failed to fetch folders");
}

export async function createFolder(input) {
  const res = await fetch(`${API_BASE_URL}/gallery/folders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  return parse(res, "Failed to create folder");
}

export async function fetchPhotos(folderId, userId) {
  const params = new URLSearchParams();
  if (folderId) params.set("folderId", folderId);
  if (userId) params.set("userId", userId);
  const res = await fetch(`${API_BASE_URL}/gallery/photos?${params.toString()}`);
  return parse(res, "Failed to fetch photos");
}

export async function createPhoto(input) {
  const res = await fetch(`${API_BASE_URL}/gallery/photos`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  return parse(res, "Failed to create photo");
}

export async function updateFolder(folderId, input) {
  const res = await fetch(`${API_BASE_URL}/gallery/folders/${folderId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  return parse(res, "Failed to update folder");
}

export async function deleteFolder(folderId, userId) {
  const params = new URLSearchParams();
  if (userId) params.set("userId", userId);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE_URL}/gallery/folders/${folderId}${suffix}`, {
    method: "DELETE"
  });
  return parse(res, "Failed to delete folder");
}

export async function deletePhoto(photoId, userId) {
  const params = new URLSearchParams();
  if (userId) params.set("userId", userId);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE_URL}/gallery/photos/${photoId}${suffix}`, {
    method: "DELETE"
  });
  return parse(res, "Failed to delete photo");
}
