import { requireAuth } from "../middleware/authMiddleware.js";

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

function toCsv(rows = []) {
  const headers = ["contact_name", "phone", "trust_name", "member_id", "member_role", "phone_no", "legal_name"];
  const lines = [headers.join(",")];

  for (const row of rows) {
    lines.push(
      [
        csvEscape(row.contact_name ?? ""),
        csvEscape(row.phone ?? ""),
        csvEscape(row.trust_name ?? ""),
        csvEscape(row.membership_number ?? ""),
        csvEscape(row.member_role ?? ""),
        csvEscape(row.phone_no ?? ""),
        csvEscape(row.legal_name ?? "")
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

export async function fetchAppDownloads(req, res) {
  try {
    const trustId = cleanText(req.auth?.trustId);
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
    const trustId = cleanText(req.auth?.trustId);
    const group = cleanText(req.query?.group).toLowerCase();

    if (!trustId) {
      return res.status(401).json({ success: false, message: "Trust not found in session" });
    }

    if (!["downloaded", "not_downloaded"].includes(group)) {
      return res.status(400).json({ success: false, message: "Invalid group" });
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

export const appDownloadsAuth = requireAuth;
