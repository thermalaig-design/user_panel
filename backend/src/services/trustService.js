
import { supabase } from "../config/supabaseClient.js";
import { supabaseAdmin } from "../supabaseAdmin.js";

const TRUST_TABLE_CANDIDATES = [
  process.env.TRUSTS_TABLE,
  "trusts",
  "trust",
  "mst_trusts"
].filter(Boolean);
const USER_TABLE_CANDIDATES = [
  process.env.USERS_TABLE,
  "users",
  "Users",
  "user"
].filter(Boolean);
const USER_ID_KEYS = ["user_id", "userId", "userid", "member_id", "members_id", "id"];
const USER_EMAIL_KEYS = ["email", "email_id", "support_email", "developer_email"];
const USER_MOBILE_KEYS = ["mobile_no", "mobile", "phone", "contact_no", "contactnumber1"];
const TRUST_EMAIL_KEYS = ["support_email", "email", "email_id", "developer_email"];
const TRUST_MOBILE_KEYS = ["support_mobile", "mobile_no", "mobile", "phone", "contact_no"];

const nameKeys = ["name", "trust_name", "title"];
const noteKeys = ["note", "description", "tagline", "about", "summary"];

function pickValue(row, keys, fallback = "") {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== "") {
      return String(row[key]);
    }
  }
  return fallback;
}

function mapTrustRow(row, index) {
  return {
    id: row.id ?? row.trust_id ?? index + 1,
    name: pickValue(row, nameKeys, "Unnamed Trust"),
    note: pickValue(row, noteKeys, ""),
    template_id: row.template_id ?? row.templateId ?? null
  };
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function uniqueStrings(values = []) {
  return [...new Set(values.map((item) => String(item || "").trim()).filter(Boolean))];
}

function findMatchingUserRows(rows = [], userId = "", identifier = "") {
  const cleanUserId = String(userId || "").trim();
  const rawIdentifier = String(identifier || "").trim();
  const normalizedEmail = normalizeEmail(rawIdentifier);
  const normalizedMobile = normalizeMobile(rawIdentifier);

  return (rows || []).filter((row) => {
    if (cleanUserId && USER_ID_KEYS.some((key) => String(row?.[key] || "").trim() === cleanUserId)) {
      return true;
    }

    if (rawIdentifier) {
      if (normalizedEmail && USER_EMAIL_KEYS.some((key) => normalizeEmail(row?.[key]) === normalizedEmail)) {
        return true;
      }

      if (normalizedMobile && USER_MOBILE_KEYS.some((key) => normalizeMobile(row?.[key]) === normalizedMobile)) {
        return true;
      }
    }

    return false;
  });
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeMobile(value) {
  return String(value || "").replace(/[^\d]/g, "").trim();
}

function matchesTrustAccess(row, identifier = "") {
  const raw = String(identifier || "").trim();
  if (!raw) return false;
  const email = normalizeEmail(raw);
  const mobile = normalizeMobile(raw);

  return TRUST_EMAIL_KEYS.some((key) => normalizeEmail(row?.[key]) === email) ||
    TRUST_MOBILE_KEYS.some((key) => normalizeMobile(row?.[key]) === mobile && mobile.length > 0);
}

export async function getUserTrustIds(userId = "", fallbackTrustId = "", identifier = "") {
  const cleanUserId = String(userId || "").trim();
  const cleanIdentifier = String(identifier || "").trim();
  const trustIds = [];

  if (!cleanUserId && !cleanIdentifier) {
    return uniqueStrings([fallbackTrustId]);
  }

  for (const table of USER_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").limit(500);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    const matchedRows = findMatchingUserRows(data || [], cleanUserId, cleanIdentifier);
    if (!matchedRows.length) continue;

    for (const row of matchedRows) {
      trustIds.push(
        row.trust_id,
        row.trustId,
        row.primary_trust_id,
        row.primaryTrustId
      );
    }
  }

  return uniqueStrings([...trustIds, fallbackTrustId]);
}

// Same matching logic as getUserTrustIds, but keeps each row's own `id` alongside
// its trust_id — needed because this schema has one `users` row per (trust, person),
// so the correct per-request userId depends on which trust is currently selected.
// Kept separate from getUserTrustIds (which trustAccess.js relies on for the
// flat trustId array) so that function's return shape stays unchanged.
export async function getUserTrustIdentities(userId = "", identifier = "") {
  const cleanUserId = String(userId || "").trim();
  const cleanIdentifier = String(identifier || "").trim();
  const identities = [];

  if (!cleanUserId && !cleanIdentifier) {
    return identities;
  }

  for (const table of USER_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").limit(500);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    const matchedRows = findMatchingUserRows(data || [], cleanUserId, cleanIdentifier);
    if (!matchedRows.length) continue;

    for (const row of matchedRows) {
      const rowTrustId = String(
        row.trust_id ?? row.trustId ?? row.primary_trust_id ?? row.primaryTrustId ?? ""
      ).trim();
      const rowUserId = String(row.id ?? "").trim();
      if (rowTrustId && rowUserId) {
        identities.push({ trustId: rowTrustId, userId: rowUserId });
      }
    }
  }

  return identities;
}

async function getTrustsByIds(trustIds = []) {
  const normalizedIds = uniqueStrings(trustIds);
  if (!normalizedIds.length) return [];

  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .in("id", normalizedIds);

    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    if (data?.length) {
      return data.map(mapTrustRow);
    }
  }

  return [];
}

export async function getTrusts(search = "", trustId = "", userId = "", identifier = "") {
  let lastError = null;
  const normalizedSearch = String(search || "").trim().toLowerCase();
  const explicitTrustId = String(trustId || "").trim();
  const cleanUserId = String(userId || "").trim();
  const cleanIdentifier = String(identifier || "").trim();

  if (cleanUserId || explicitTrustId || cleanIdentifier) {
    const assignedTrustIds = await getUserTrustIds(cleanUserId, explicitTrustId, cleanIdentifier);
    const rawAssignedTrusts = await getTrustsByIds(assignedTrustIds);

    const identities = await getUserTrustIdentities(cleanUserId, cleanIdentifier);
    const userIdByTrustId = new Map(identities.map((item) => [item.trustId, item.userId]));
    // Fall back to the userId that was passed in when no per-trust match is found
    // (e.g. the explicitTrustId-only case), so this never regresses existing behaviour.
    const assignedTrusts = rawAssignedTrusts.map((trust) => ({
      ...trust,
      userId: userIdByTrustId.get(String(trust.id)) || cleanUserId || ""
    }));

    if (!normalizedSearch) {
      return assignedTrusts;
    }

    return assignedTrusts.filter(
      (item) =>
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.note.toLowerCase().includes(normalizedSearch)
    );
  }

  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .limit(200);

    if (error) {
      if (isMissingTableError(error)) {
        lastError = error;
        continue;
      }

      throw new Error(error.message);
    }

    const mapped = (data || []).map(mapTrustRow);

    if (!normalizedSearch) {
      return mapped;
    }

    return mapped.filter(
      (item) =>
        item.name.toLowerCase().includes(normalizedSearch) ||
        item.note.toLowerCase().includes(normalizedSearch)
    );
  }

  if (lastError) {
    throw new Error(
      "No trust table found. Set TRUSTS_TABLE in backend/.env to your actual table name."
    );
  }

  return [];
}

export async function updateTrustTemplate(trustId = "", templateId = "") {
  const normalizedTrustId = String(trustId || "").trim();
  const normalizedTemplateId = String(templateId || "").trim();
  if (!normalizedTrustId) throw new Error("Trust id is required");
  if (!normalizedTemplateId) throw new Error("Template id is required");

  let lastError = null;
  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabaseAdmin
      .from(table)
      .update({ template_id: normalizedTemplateId })
      .eq("id", normalizedTrustId)
      .select("*")
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        lastError = error;
        continue;
      }
      throw new Error(error.message);
    }

    if (data) return mapTrustRow(data, 0);
  }

  if (lastError) {
    throw new Error("No trust table found. Set TRUSTS_TABLE in backend/.env to your actual table name.");
  }

  throw new Error("Trust not found");
}
