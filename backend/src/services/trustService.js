import { supabase } from "../config/supabaseClient.js";

const candidateTables = [
  process.env.TRUSTS_TABLE,
  "trusts",
  "trust",
  "mst_trusts",
  "user_trusts"
].filter(Boolean);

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
  return error?.message?.toLowerCase().includes("could not find the table");
}

export async function getTrusts(search = "") {
  let lastError = null;

  for (const table of candidateTables) {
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

    if (!search) {
      return mapped;
    }

    const term = search.toLowerCase();
    return mapped.filter(
      (item) =>
        item.name.toLowerCase().includes(term) ||
        item.note.toLowerCase().includes(term)
    );
  }

  if (lastError) {
    throw new Error(
      "No trust table found. Set TRUSTS_TABLE in backend/.env to your actual table name."
    );
  }

  return [];
}
