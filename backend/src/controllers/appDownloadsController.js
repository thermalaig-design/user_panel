import { requireAuth } from "../middleware/authMiddleware.js";
import { viewTrustPanelDetails } from "../services/trustService.js";

const SUPABASE_URL = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").trim();
const SUPABASE_SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE || "").trim();

function cleanText(value) {
  return String(value || "").trim();
}

function normalizeBool(value) {
  if (value === true) return true;
  if (value === false) return false;
  const text = cleanText(value).toLowerCase();
  return text === "true" || text === "1" || text === "yes";
}

function csvEscape(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function pickValue(row, keys = []) {
  for (const key of keys) {
    const value = row?.[key];
    if (value !== null && value !== undefined && String(value).trim() !== "") {
      return value;
    }
  }
  return "";
}

function toCsv(rows = []) {
  const headers = [
    "contact_name",
    "phone",
    "phone_no",
    "trust_name",
    "legal_name",
    "member_role",
    "gender",
    "membership_no",
    "DOB",
    "Marital status",
    "home_address",
    "Nationality",
    "Whatsapp",
    "insta",
    "linkedin",
    "fb",
    "twitter",
    "emergency name & number",
    "spouse_name",
    "app_download"
  ];
  const lines = [headers.join(",")];

  for (const row of rows) {
    lines.push(
      [
        csvEscape(pickValue(row, ["contact_name", "name", "member_name", "full_name"])),
        csvEscape(pickValue(row, ["phone", "mobile", "phone_no", "mobile_no", "mobile_number"])),
        csvEscape(pickValue(row, ["phone_no", "mobile_no", "mobile_number", "phone"])),
        csvEscape(pickValue(row, ["trust_name"])),
        csvEscape(pickValue(row, ["legal_name", "organization_name", "company_name"])),
        csvEscape(pickValue(row, ["member_role", "role", "role_type"])),
        csvEscape(pickValue(row, ["gender"])),
        csvEscape(pickValue(row, ["membership_no", "membership_number", "membership_id"])),
        csvEscape(pickValue(row, ["DOB", "date_of_birth", "dob"])),
        csvEscape(pickValue(row, ["Marital status", "marital_status"])),
        csvEscape(pickValue(row, ["home_address", "address_home", "address"])),
        csvEscape(pickValue(row, ["Nationality", "nationality"])),
        csvEscape(pickValue(row, ["Whatsapp", "whatsapp"])),
        csvEscape(pickValue(row, ["insta", "instagram"])),
        csvEscape(pickValue(row, ["linkedin"])),
        csvEscape(pickValue(row, ["fb", "facebook"])),
        csvEscape(pickValue(row, ["twitter"])),
        csvEscape(
          pickValue(row, ["emergency name & number", "emergency_contact_name", "emergency_contact_number"])
        ),
        csvEscape(pickValue(row, ["spouse_name"])),
        csvEscape(normalizeBool(row.app_download) ? "true" : "false")
      ].join(",")
    );
  }

  return `\ufeff${lines.join("\r\n")}\r\n`;
}

async function fetchMembersByTrustId(trustId) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Supabase service role credentials are not configured");
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_members_by_trust_id`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ trust_id_param: trustId })
  });

  const text = await response.text().catch(() => "");
  let payload = [];
  try {
    payload = text ? JSON.parse(text) : [];
  } catch {
    payload = [];
  }

  if (!response.ok) {
    const message = payload?.message || payload?.error || text || "Failed to load app downloads";
    throw new Error(message);
  }

  return Array.isArray(payload) ? payload : [];
}

function splitByDownloadStatus(rows = []) {
  const downloaded = [];
  const notDownloaded = [];

  for (const row of rows) {
    if (normalizeBool(row.app_download)) downloaded.push(row);
    else notDownloaded.push(row);
  }

  return { downloaded, notDownloaded };
}

async function requirePremiumSubscription(trustId) {
  const trust = await viewTrustPanelDetails(trustId);
  const subscriptionType = cleanText(trust?.subscription_type).toLowerCase();
  return subscriptionType === "premium";
}

export async function fetchAppDownloads(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.auth?.trustId);
    if (!trustId) {
      return res.status(401).json({ success: false, message: "Trust not found in session" });
    }

    const rows = await fetchMembersByTrustId(trustId);
    const { downloaded, notDownloaded } = splitByDownloadStatus(rows);

    return res.status(200).json({
      success: true,
      data: {
        trust_id: trustId,
        downloaded_count: downloaded.length,
        not_downloaded_count: notDownloaded.length
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to load app downloads" });
  }
}

export async function exportAppDownloadsCsv(req, res) {
  try {
    const trustId = cleanText(req.query?.trustId || req.auth?.trustId);
    const group = cleanText(req.query?.group).toLowerCase();

    if (!trustId) {
      return res.status(401).json({ success: false, message: "Trust not found in session" });
    }

    if (!["downloaded", "not_downloaded"].includes(group)) {
      return res.status(400).json({ success: false, message: "Invalid group" });
    }

    const isPremium = await requirePremiumSubscription(trustId);
    if (!isPremium) {
      return res.status(402).json({ success: false, message: "This is a premium feature" });
    }

    const rows = await fetchMembersByTrustId(trustId);
    const selectedRows = rows.filter((row) => {
      const isDownloaded = normalizeBool(row.app_download);
      return group === "downloaded" ? isDownloaded : !isDownloaded;
    });

    const csv = toCsv(selectedRows);
    const filename = group === "downloaded" ? "downloaded_members.csv" : "not_downloaded_members.csv";

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    return res.status(200).send(csv);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || "Unable to export CSV" });
  }
}

export function appDownloadsAuth(req, res, next) {
  const hasToken = Boolean(String(req.headers.authorization || "").trim());
  const hasTrustId = Boolean(cleanText(req.query?.trustId));

  if (hasToken) {
    return requireAuth(req, res, next);
  }

  if (hasTrustId) {
    req.auth = { trustId: cleanText(req.query.trustId) };
    return next();
  }

  return res.status(401).json({ success: false, message: "Authentication required" });
}
