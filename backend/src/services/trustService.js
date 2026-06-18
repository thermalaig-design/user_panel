
import { supabase } from "../config/supabaseClient.js";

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
    note: pickValue(row, noteKeys, "")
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

async function getUserTrustIds(userId = "", fallbackTrustId = "", identifier = "") {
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

  if (cleanIdentifier) {
    for (const table of TRUST_TABLE_CANDIDATES) {
      const { data, error } = await supabase.from(table).select("*").limit(500);
      if (error) {
        if (isMissingTableError(error)) continue;
        throw new Error(error.message);
      }

      const matched = (data || [])
        .filter((row) => matchesTrustAccess(row, cleanIdentifier))
        .map(mapTrustRow);

      const filtered = normalizedSearch
        ? matched.filter(
            (item) =>
              item.name.toLowerCase().includes(normalizedSearch) ||
              item.note.toLowerCase().includes(normalizedSearch)
          )
        : matched;

      if (filtered.length) return filtered;
    }
  }

  if (cleanUserId || explicitTrustId || cleanIdentifier) {
    const assignedTrustIds = await getUserTrustIds(cleanUserId, explicitTrustId, cleanIdentifier);
    const assignedTrusts = await getTrustsByIds(assignedTrustIds);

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

