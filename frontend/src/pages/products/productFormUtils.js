// Small helpers shared by the Product Variants and Bulk Product Upload pages.
// Kept free of React/page state so both flows validate and format identically.

export const GST_OPTIONS = ["0", "5", "12", "18", "28"].map((value) => ({ value, label: `${value}%` }));

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // same per-file limit the product image upload enforces

export const text = (value) => (value == null ? "" : String(value));

export function readSelectedTrust() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getTrustId(trust) {
  if (!trust) return "";
  return String(trust.id ?? trust.trust_id ?? trust.trustId ?? "").trim();
}

export function readDraft(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeDraft(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // storage unavailable - nothing to clear
  }
}

export function formatAgo(savedAt, now) {
  if (!savedAt) return "Draft not saved yet";
  const seconds = Math.max(0, Math.round((now - savedAt) / 1000));
  if (seconds < 10) return "Draft auto-saved · just now";
  if (seconds < 60) return `Draft auto-saved · ${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Draft auto-saved · ${minutes}m ago`;
  return `Draft auto-saved · ${Math.round(minutes / 60)}h ago`;
}

// "" -> null (not entered), valid number -> number, anything else -> NaN.
export function parseMoney(value) {
  if (text(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

export function newTempId() {
  return `temp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// Splits picked files into accepted images and human-readable rejections.
export function validateImageFiles(files) {
  const accepted = [];
  const rejected = [];
  for (const file of files) {
    if (!file.type.startsWith("image/")) rejected.push(`${file.name}: not an image`);
    else if (file.size > MAX_IMAGE_BYTES) rejected.push(`${file.name}: larger than ${MAX_IMAGE_BYTES / 1024 / 1024}MB`);
    else accepted.push(file);
  }
  return { accepted, rejected };
}

export const fileSignature = (file) => `${file.name}|${file.size}|${file.lastModified}`;

export function calcPayable({ mrp, gst, discountPct, transportFee }) {
  const price = parseFloat(mrp) || 0;
  const disc = parseFloat(discountPct) || 0;
  const transport = parseFloat(transportFee) || 0;
  const gstPct = parseFloat(gst) || 0;
  const afterDisc = Math.round((price - (price * disc) / 100) * 100) / 100;
  const gstAmt = Math.round((((afterDisc + transport) * gstPct) / 100) * 100) / 100;
  return { mrp: price, gstAmt, total: Math.round((afterDisc + transport + gstAmt) * 100) / 100 };
}

export function formatMoney(value) {
  return Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
