import { supabase } from "../config/supabaseClient.js";

const TEMPLATE_TABLE_CANDIDATES = [
  process.env.APP_TEMPLATES_TABLE,
  "app_templates"
].filter(Boolean);

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function mapTemplateRow(row) {
  return {
    id: row.id,
    name: row.name || "Unnamed Theme",
    description: row.description || "",
    home_layout: row.home_layout || [],
    animations: row.animations || {},
    custom_css: row.custom_css || "",
    template_key: row.template_key || "mahila",
    trust_id: row.trust_id ?? "",
    theme_config: row.theme_config || {},
    created_at: row.created_at || null,
    updated_at: row.updated_at || null
  };
}

export async function fetchThemes(req, res) {
  try {
    let lastError = null;

    for (const table of TEMPLATE_TABLE_CANDIDATES) {
      const { data, error } = await supabase
        .from(table)
        .select("*")
        .order("created_at", { ascending: false });

      if (error) {
        if (isMissingTableError(error)) {
          lastError = error;
          continue;
        }
        throw new Error(error.message);
      }

      return res.status(200).json({
        success: true,
        data: (data || []).map(mapTemplateRow)
      });
    }

    if (lastError) {
      return res.status(500).json({
        success: false,
        message: "No app_templates table found. Set APP_TEMPLATES_TABLE if your table name differs."
      });
    }

    return res.status(200).json({ success: true, data: [] });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}
