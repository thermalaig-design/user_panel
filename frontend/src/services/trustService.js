import { cachedQuery } from "../utils/responseCache";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

export function getTrustsCacheKey(search = "", trustId = "", userId = "", identifier = "") {
  return `trusts:list:${search}:${trustId}:${userId}:${identifier}`;
}

export async function fetchTrusts(search = "", trustId = "", userId = "", identifier = "") {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  if (identifier) params.set("identifier", identifier);
  const query = params.toString() ? `?${params.toString()}` : "";
  const payload = await cachedQuery(
    getTrustsCacheKey(search, trustId, userId, identifier),
    async () => {
      const res = await fetch(`${API_BASE_URL}/trusts${query}`);
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.message || "Failed to fetch trusts");
      }
      return res.json();
    },
    30000
  );
  return payload.data || [];
}

export async function fetchTrustDetails(trustId) {
  const normalizedTrustId = String(trustId || "").trim();
  if (!normalizedTrustId) {
    throw new Error("Trust id is required");
  }

  try {
    const trusts = await fetchTrusts("", normalizedTrustId);
    const found = trusts.find((item) => String(item?.id || "") === normalizedTrustId);
    if (found) return found;
  } catch {
    // fall through to local storage fallback
  }

  const raw = typeof window !== "undefined" ? window.localStorage.getItem("selectedTrust") : "";
  if (!raw) throw new Error("Unable to load trust details");

  const parsed = JSON.parse(raw);
  if (String(parsed?.id || "") !== normalizedTrustId) {
    throw new Error("Unable to load trust details");
  }

  return parsed;
}
