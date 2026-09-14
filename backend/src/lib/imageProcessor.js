import sharp from "sharp";

const MAX_BYTES = 100 * 1024;
const ALLOWED_EXTS = new Set(["jpeg", "jpg", "png"]);
const ALLOWED_MIMES = new Set(["image/jpeg", "image/jpg", "image/png"]);

// PNG palette quantization is extremely slow on photographic/high-entropy
// pixels (tens of seconds), so active compression always targets JPEG —
// it's already an allowed format and encodes in well under a second.
async function compressToLimit(buffer) {
  let width = (await sharp(buffer).metadata()).width;

  // Most oversized uploads are just high-resolution photos — downscaling
  // first shrinks both the output size and the cost of every later encode.
  if (width > 1600) {
    width = 1600;
    buffer = await sharp(buffer).resize({ width, withoutEnlargement: true }).toBuffer();
  }

  let current = buffer;
  for (const quality of [80, 60, 40, 20]) {
    current = await sharp(buffer).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (current.length <= MAX_BYTES) return current;
  }

  // Still too big (e.g. very high-entropy image): shrink dimensions,
  // halving each step so this converges in a handful of iterations.
  for (let attempt = 0; attempt < 6 && current.length > MAX_BYTES && width > 200; attempt++) {
    width = Math.round(width / 1.5);
    current = await sharp(buffer).resize({ width, withoutEnlargement: true }).jpeg({ quality: 40, mozjpeg: true }).toBuffer();
  }

  return current;
}

// Converts to jpeg (if original format isn't jpeg/jpg/png), compresses down
// to 100KB when larger, and leaves images already <=100KB untouched.
export async function processImage(file) {
  const originalExt = (file.originalname.split(".").pop() || "").toLowerCase();
  const isAllowedFormat = ALLOWED_EXTS.has(originalExt) && ALLOWED_MIMES.has(file.mimetype);

  let buffer = file.buffer;
  let mimetype = file.mimetype;
  let ext = originalExt;

  if (!isAllowedFormat) {
    buffer = await sharp(file.buffer).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    mimetype = "image/jpeg";
    ext = "jpg";
  }

  if (buffer.length > MAX_BYTES) {
    buffer = await compressToLimit(buffer);
    mimetype = "image/jpeg";
    ext = "jpg";
  }

  return { buffer, mimetype, ext, sizeKb: Math.round(buffer.length / 1024) };
}
