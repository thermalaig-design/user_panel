import { supabase } from "../config/supabaseClient.js";
import { ensureModuleEnabledForTrust, getUserFeaturePermissions } from "../services/permissionService.js";
import { getOrSetServerCache, invalidateServerCache } from "../utils/serverResponseCache.js";
import { deleteGalleryImageFromBucket, uploadGalleryImageToBucket } from "../utils/galleryImageStorage.js";

const FOLDERS_TABLE = process.env.GALLERY_FOLDERS_TABLE || "gallery_folders";
const PHOTOS_TABLE = process.env.GALLERY_PHOTOS_TABLE || "gallery_photos";
const GALLERY_FEATURE_KEYS = [
  process.env.GALLERY_FEATURE_KEY,
  "feature_gallery",
  "gallery",
  "gallery_folders",
  "gallery_photos"
].filter(Boolean);
const GALLERY_CACHE_TTL_MS = 60 * 1000;

async function getGalleryPermissions(userId) {
  for (const featureKey of GALLERY_FEATURE_KEYS) {
    const permissions = await getUserFeaturePermissions(userId, featureKey);
    if (permissions.can_view || permissions.can_add || permissions.can_edit || permissions.can_delete) {
      return permissions;
    }
  }

  return { can_view: false, can_add: false, can_edit: false, can_delete: false };
}

export async function fetchGalleryFolders(req, res) {
  try {
    const trustId = String(req.query?.trustId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }
    if (!(await ensureModuleEnabledForTrust(req, res, trustId, "gallery", "Gallery"))) return;
    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for gallery" });
    }

    const normalized = await getOrSetServerCache(
      `gallery:folders:${trustId}`,
      async () => {
        const { data: folders, error: foldersError } = await supabase
          .from(FOLDERS_TABLE)
          .select("id, trust_id, name, description, size, created_at, updated_at")
          .eq("trust_id", trustId)
          .order("created_at", { ascending: false });

        if (foldersError) throw new Error(foldersError.message);

        const folderIds = (folders || []).map((item) => item.id).filter(Boolean);
        let photos = [];
        if (folderIds.length > 0) {
          const { data: photosData, error: photosError } = await supabase
            .from(PHOTOS_TABLE)
            .select("id, folder_id, public_url, created_at, size")
            .in("folder_id", folderIds);
          if (photosError) throw new Error(photosError.message);
          photos = photosData || [];
        }

        const photoCountByFolder = photos.reduce((acc, photo) => {
          const key = photo.folder_id;
          acc[key] = (acc[key] || 0) + 1;
          return acc;
        }, {});

        const photoSizeByFolder = photos.reduce((acc, photo) => {
          const key = photo.folder_id;
          const size = Number(photo.size || 0);
          acc[key] = (acc[key] || 0) + size;
          return acc;
        }, {});

        const coverByFolder = {};
        for (const photo of photos) {
          const key = photo.folder_id;
          if (!key || !photo.public_url) continue;
          if (!coverByFolder[key]) {
            coverByFolder[key] = photo;
            continue;
          }
          const prevTs = new Date(coverByFolder[key].created_at || 0).getTime();
          const nextTs = new Date(photo.created_at || 0).getTime();
          if (nextTs < prevTs) {
            coverByFolder[key] = photo;
          }
        }

        return (folders || []).map((folder) => ({
          ...folder,
          photos_count: photoCountByFolder[folder.id] || 0,
          photos_size_kb: Number(photoSizeByFolder[folder.id] || 0),
          cover_url: coverByFolder[folder.id]?.public_url || null
        }));
      },
      GALLERY_CACHE_TTL_MS
    );

    return res.status(200).json({ success: true, data: normalized, permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createGalleryFolder(req, res) {
  try {
    const trustId = String(req.body?.trust_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const size = req.body?.size === "" || req.body?.size === null ? null : Number(req.body?.size);

    if (!trustId || !name) {
      return res
        .status(400)
        .json({ success: false, message: "trust_id and name are required" });
    }
    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for gallery" });
    }

    const payload = {
      trust_id: trustId,
      name,
      description,
      size,
      updated_at: new Date().toISOString()
    };

    const { data, error } = await supabase.from(FOLDERS_TABLE).insert(payload).select("*").single();
    if (error) throw new Error(error.message);
    invalidateServerCache(`gallery:folders:${trustId}`);

    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchGalleryPhotos(req, res) {
  try {
    const folderId = String(req.query?.folderId || "").trim();
    const userId = String(req.query?.userId || "").trim();
    if (!folderId) {
      return res.status(400).json({ success: false, message: "folderId is required" });
    }
    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_view) {
      return res.status(403).json({ success: false, message: "You do not have view access for gallery" });
    }

    const data = await getOrSetServerCache(
      `gallery:photos:${folderId}`,
      async () => {
        const { data, error } = await supabase
          .from(PHOTOS_TABLE)
          .select("id, storage_path, uploaded_by, folder_id, created_at, public_url, size, aspect_ratio")
          .eq("folder_id", folderId)
          .order("created_at", { ascending: false });

        if (error) throw new Error(error.message);
        return data || [];
      },
      GALLERY_CACHE_TTL_MS
    );

    return res.status(200).json({ success: true, data, permissions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createGalleryPhoto(req, res) {
  try {
    const storagePath = String(req.body?.storage_path || "").trim();
    const folderId = String(req.body?.folder_id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const uploadedBy = req.body?.uploaded_by ? String(req.body.uploaded_by).trim() : null;
    const publicUrl = req.body?.public_url ? String(req.body.public_url).trim() : null;
    const aspectRatio = req.body?.aspect_ratio ? String(req.body.aspect_ratio).trim() : null;
    const size = req.body?.size === "" || req.body?.size === null ? null : Number(req.body?.size);

    if (!storagePath || !folderId) {
      return res
        .status(400)
        .json({ success: false, message: "storage_path and folder_id are required" });
    }
    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for gallery" });
    }

    const payload = {
      storage_path: storagePath,
      folder_id: folderId,
      uploaded_by: uploadedBy,
      public_url: publicUrl,
      aspect_ratio: aspectRatio,
      size
    };

    const { data, error } = await supabase.from(PHOTOS_TABLE).insert(payload).select("*").single();
    if (error) throw new Error(error.message);
    invalidateServerCache("gallery:folders:");
    invalidateServerCache(`gallery:photos:${folderId}`);

    return res.status(201).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function uploadGalleryPhoto(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    const folderId = String(req.body?.folderId || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const value = String(req.body?.value || "").trim();
    const name = String(req.body?.name || req.body?.fileName || "").trim();

    if (!trustId || !folderId || !value) {
      return res.status(400).json({
        success: false,
        message: "trustId, folderId and value are required"
      });
    }

    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_add) {
      return res.status(403).json({ success: false, message: "You do not have add access for gallery" });
    }

    const uploaded = await uploadGalleryImageToBucket({ value, trustId, folderId, name });

    return res.status(200).json({
      success: true,
      data: uploaded
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateGalleryFolder(req, res) {
  try {
    const id = String(req.params?.id || "").trim();
    const userId = String(req.body?.userId || "").trim();
    const name = String(req.body?.name || "").trim();
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const size = req.body?.size === "" || req.body?.size === null ? null : Number(req.body?.size);
    if (!id) return res.status(400).json({ success: false, message: "folder id is required" });
    if (!name) return res.status(400).json({ success: false, message: "name is required" });
    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_edit) {
      return res.status(403).json({ success: false, message: "You do not have edit access for gallery" });
    }

    const { data, error } = await supabase
      .from(FOLDERS_TABLE)
      .update({ name, description, size, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    invalidateServerCache("gallery:folders:");
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteGalleryFolder(req, res) {
  try {
    const id = String(req.params?.id || "").trim();
    const userId = String(req.body?.userId || req.query?.userId || "").trim();
    if (!id) return res.status(400).json({ success: false, message: "folder id is required" });
    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_delete) {
      return res.status(403).json({ success: false, message: "You do not have delete access for gallery" });
    }

    const { data: existingPhotos, error: existingPhotosError } = await supabase
      .from(PHOTOS_TABLE)
      .select("storage_path")
      .eq("folder_id", id);
    if (existingPhotosError) throw new Error(existingPhotosError.message);

    for (const photo of existingPhotos || []) {
      await deleteGalleryImageFromBucket(photo?.storage_path);
    }

    const { error: photosErr } = await supabase.from(PHOTOS_TABLE).delete().eq("folder_id", id);
    if (photosErr) throw new Error(photosErr.message);

    const { error } = await supabase.from(FOLDERS_TABLE).delete().eq("id", id);
    if (error) throw new Error(error.message);
    invalidateServerCache("gallery:folders:");
    invalidateServerCache(`gallery:photos:${id}`);
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function deleteGalleryPhoto(req, res) {
  try {
    const id = String(req.params?.id || "").trim();
    const userId = String(req.body?.userId || req.query?.userId || "").trim();
    if (!id) return res.status(400).json({ success: false, message: "photo id is required" });
    const permissions = await getGalleryPermissions(userId);
    if (!permissions.can_delete) {
      return res.status(403).json({ success: false, message: "You do not have delete access for gallery" });
    }

    const { data: existingPhoto, error: existingPhotoError } = await supabase
      .from(PHOTOS_TABLE)
      .select("folder_id, storage_path")
      .eq("id", id)
      .maybeSingle();
    if (existingPhotoError) throw new Error(existingPhotoError.message);

    await deleteGalleryImageFromBucket(existingPhoto?.storage_path);

    const { error } = await supabase.from(PHOTOS_TABLE).delete().eq("id", id);
    if (error) throw new Error(error.message);
    invalidateServerCache("gallery:folders:");
    if (existingPhoto?.folder_id) {
      invalidateServerCache(`gallery:photos:${existingPhoto.folder_id}`);
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
