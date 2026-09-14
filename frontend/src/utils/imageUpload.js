const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function getAllowedImageFormatsMessage() {
  return 'Please upload a JPG, PNG, WEBP, or GIF image.';
}

export async function prepareImageFileForUpload(file) {
  if (!file) {
    return { file: null, error: { message: 'No image file selected.' } };
  }

  const mimeType = String(file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) {
    return { file: null, error: { message: getAllowedImageFormatsMessage() } };
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return { file: null, error: { message: 'Image must be 5 MB or smaller.' } };
  }

  return { file, warning: '' };
}
