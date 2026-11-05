import { fetchCustomThemes, fetchTemplates } from "../services/themeService";
import { fetchTrustDetails } from "../services/trustService";
import { safeGetItem, safeSetItem } from "./safeStorage";

const LOADER_COLOR_KEY = "loaderThemeColor";
const LOADER_COLOR_EVENT = "loader-color-change";
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

// Last-used trust's theme color, so the select-trust loader can match it
// before the next trust's theme is known.
export function getLoaderColor() {
  const value = String(safeGetItem(LOADER_COLOR_KEY) || "").trim();
  return HEX_COLOR.test(value) ? value : "";
}

// Lets mounted loaders pick up a theme color that arrives after they rendered.
export function subscribeLoaderColor(listener) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(LOADER_COLOR_EVENT, listener);
  return () => window.removeEventListener(LOADER_COLOR_EVENT, listener);
}

// White or near-black text, whichever reads better on the given hex color.
export function readableTextOn(hex) {
  let value = String(hex || "").replace("#", "");
  if (value.length === 3) value = value.split("").map((ch) => ch + ch).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) > 0.5 ? "#111827" : "#ffffff";
}

function pickThemeColor(config = {}) {
  const candidates = [config.primary_color, config.accent_color, config.app_buttons?.bg_color_1];
  return candidates.map((value) => String(value || "").trim()).find((value) => HEX_COLOR.test(value)) || "";
}

// The trust's applied theme: custom theme first, then the preset template it points at.
export async function fetchAppliedTheme(trustId) {
  const id = String(trustId || "").trim();
  if (!id) return null;
  const [trust, customThemes, templates] = await Promise.all([
    fetchTrustDetails(id),
    fetchCustomThemes(id).catch(() => []),
    fetchTemplates().catch(() => [])
  ]);
  const templateId = String(trust?.template_id || "");
  return (
    (customThemes || []).find((theme) => theme?.is_applied) ||
    (customThemes || []).find((theme) => templateId && String(theme?.id) === templateId) ||
    (templates || []).find((theme) => templateId && String(theme?.id) === templateId) ||
    null
  );
}

const syncedTrustIds = new Set();

// Resolves the trust's applied theme (custom or preset) and remembers its primary color.
// Pass { force: true } after the trust applies a different theme.
export async function syncLoaderColor(trustId, { force = false } = {}) {
  const id = String(trustId || "").trim();
  if (!id || (syncedTrustIds.has(id) && !force)) return;
  syncedTrustIds.add(id);

  try {
    const applied = await fetchAppliedTheme(id);
    const color = pickThemeColor(applied?.theme_config);
    if (color && color !== getLoaderColor()) {
      safeSetItem(LOADER_COLOR_KEY, color);
      window.dispatchEvent(new Event(LOADER_COLOR_EVENT));
    }
  } catch {
    syncedTrustIds.delete(id);
  }
}
