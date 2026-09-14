export function getAuthToken() {
  if (typeof window === "undefined") return "";
  return String(window.localStorage.getItem("sessionToken") || "").trim();
}

function getEffectiveUserId() {
  if (typeof window === "undefined") return "";
  return String(window.localStorage.getItem("userId") || "").trim();
}

export function getAuthHeaders(extraHeaders = {}) {
  const token = getAuthToken();
  const userId = getEffectiveUserId();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    // The JWT only carries the userId captured at login; user_roles rows are
    // keyed to the trust-specific id SelectTrustPage swaps into localStorage
    // after a trust is picked, so it's sent explicitly for permission checks
    // that key off the *current* identity (see permissionService.getEffectiveUserId).
    ...(userId ? { "X-User-Id": userId } : {}),
    ...extraHeaders
  };
}

