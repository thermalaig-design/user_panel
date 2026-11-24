import {
  createCustomTheme,
  getCustomTheme,
  listCustomThemes,
  updateCustomTheme
} from "../services/trustService.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";

function readThemePayload(body = {}) {
  return {
    name: body.name ?? body.theme_name ?? "",
    description: body.description ?? body.theme_description ?? "",
    templateKey: body.template_key ?? body.templateKey ?? "",
    themeConfig: body.theme_config ?? body.themeConfig ?? {},
    homeLayout: body.home_layout ?? body.homeLayout ?? [],
    homeLayoutModes: body.home_layout_modes ?? body.homeLayoutModes ?? {},
    animations: body.animations ?? {},
    customCss: body.custom_css ?? body.customCss ?? ""
  };
}

export async function fetchCustomThemes(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const themes = await listCustomThemes(trustId);
    return res.status(200).json({ success: true, data: themes });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function fetchCustomTheme(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const themeId = String(req.params.themeId || "").trim();
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const theme = await getCustomTheme(trustId, themeId);
    return res.status(200).json({ success: true, data: theme });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function createTrustCustomTheme(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const payload = readThemePayload(req.body);
    if (!String(payload.name || "").trim()) {
      return res.status(400).json({ success: false, message: "Theme name is required" });
    }
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const theme = await createCustomTheme(trustId, payload);
    return res.status(201).json({ success: true, data: theme });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function updateTrustCustomTheme(req, res) {
  try {
    const trustId = String(req.params.id || "").trim();
    const themeId = String(req.params.themeId || "").trim();
    const payload = readThemePayload(req.body);
    if (!String(payload.name || "").trim()) {
      return res.status(400).json({ success: false, message: "Theme name is required" });
    }
    if (!(await ensureTrustAccess(req, res, trustId))) return;

    const theme = await updateCustomTheme(trustId, themeId, payload);
    return res.status(200).json({ success: true, data: theme });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
