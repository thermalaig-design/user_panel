const ATTACHMENT_SEPARATOR = "||::||";

function tryParseJson(value) {
  const text = String(value || "").trim();
  if (!text || !(text.startsWith("{") && text.endsWith("}"))) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function guessMimeType(value = "", fileName = "") {
  const source = `${String(value || "")} ${String(fileName || "")}`.toLowerCase();
  if (source.includes(".pdf")) return "application/pdf";
  if (source.includes(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (source.includes(".doc")) return "application/msword";
  if (source.includes(".png")) return "image/png";
  if (source.includes(".webp")) return "image/webp";
  if (source.includes(".gif")) return "image/gif";
  if (source.includes(".jpg") || source.includes(".jpeg") || source.includes(".jfif")) return "image/jpeg";
  return "";
}

function toAttachmentShape(source = {}, index = 0) {
  const nested = tryParseJson(source.value || source.url);
  const candidate = nested && typeof nested === "object" ? { ...source, ...nested } : source;
  const value = String(candidate.value || candidate.url || "").trim();

  if (!value) return null;

  const mimeType = String(candidate.mimeType || guessMimeType(value, candidate.name)).trim();
  const isImage = Boolean(candidate.isImage) || mimeType.startsWith("image/");
  const isPdf = mimeType === "application/pdf" || /\.pdf(\?|$)/i.test(value);
  const isDoc =
    mimeType === "application/msword" ||
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    /\.docx(\?|$)/i.test(value) ||
    /\.doc(\?|$)/i.test(value);

  return {
    name: String(candidate.name || getNameFromUrl(value, `Attachment-${index + 1}`)).trim(),
    value,
    url: String(candidate.url || value).trim(),
    isDataUrl: value.startsWith("data:"),
    isImage,
    isPdf,
    isDoc,
    mimeType,
    sizeKb: Number.isFinite(Number(candidate.sizeKb)) ? Number(candidate.sizeKb) : null,
    previewUrl: isImage ? String(candidate.previewUrl || candidate.url || value).trim() : ""
  };
}

function getNameFromUrl(url = "", fallback = "Attachment") {
  try {
    const parsed = new URL(url, window.location.origin);
    const lastPart = parsed.pathname.split("/").filter(Boolean).pop();
    return decodeURIComponent(lastPart || fallback);
  } catch {
    return fallback;
  }
}

export function parseAttachmentItem(rawValue = "", index = 0) {
  if (rawValue && typeof rawValue === "object") {
    return toAttachmentShape(rawValue, index);
  }

  const raw = String(rawValue || "").trim();
  if (!raw) {
    return null;
  }

  const unquoted = raw.replace(/^"(.*)"$/, "$1").trim();
  const parsedJson = tryParseJson(unquoted);
  if (parsedJson && typeof parsedJson === "object") {
    const parsedAttachment = toAttachmentShape(parsedJson, index);
    if (parsedAttachment) {
      return parsedAttachment;
    }
  }

  if (unquoted.includes(ATTACHMENT_SEPARATOR)) {
    const [encodedName, ...rest] = unquoted.split(ATTACHMENT_SEPARATOR);
    const value = rest.join(ATTACHMENT_SEPARATOR).trim();
    if (!value) return null;
    const mimeType = guessMimeType(value, decodeURIComponent(encodedName || ""));
    const isImage = mimeType.startsWith("image/");
    return {
      name: decodeURIComponent(encodedName || `Attachment-${index + 1}`),
      value,
      url: value,
      isDataUrl: value.startsWith("data:"),
      isImage,
      isPdf: mimeType === "application/pdf",
      mimeType,
      sizeKb: null,
      previewUrl: isImage ? value : ""
    };
  }

  if (unquoted.startsWith("data:")) {
    return {
      name: `Attachment-${index + 1}`,
      value: unquoted,
      url: unquoted,
      isDataUrl: true,
      isImage: true,
      isPdf: false,
      isDoc: false,
      mimeType: "",
      sizeKb: null,
      previewUrl: unquoted
    };
  }

  const mimeType = guessMimeType(unquoted);
  const isImage = mimeType.startsWith("image/");

  return {
    name: getNameFromUrl(unquoted, `Attachment-${index + 1}`),
    value: unquoted,
    url: unquoted,
    isDataUrl: false,
    isImage,
    isPdf: mimeType === "application/pdf",
    isDoc:
      mimeType === "application/msword" ||
      mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    mimeType,
    sizeKb: null,
    previewUrl: isImage ? unquoted : ""
  };
}

export function serializeAttachmentItem(item = {}) {
  const value = String(item.value || item.url || "").trim();
  if (!value) return null;
  return String(item.url || value).trim();
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        name: file?.name || "Attachment",
        value: String(reader.result || ""),
        url: String(reader.result || ""),
        isDataUrl: true,
        isImage: String(file?.type || "").startsWith("image/"),
        mimeType: String(file?.type || "").trim(),
        sizeKb: Number.isFinite(Number(file?.size)) ? Number((Number(file.size) / 1024).toFixed(2)) : null,
        previewUrl: String(reader.result || "")
      });
    };
    reader.onerror = () => reject(new Error("Unable to read selected file."));
    reader.readAsDataURL(file);
  });
}
