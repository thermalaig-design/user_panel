export function getAuthToken() {
  if (typeof window === "undefined") return "";
  return String(window.localStorage.getItem("sessionToken") || "").trim();
}

export function getAuthHeaders(extraHeaders = {}) {
  const token = getAuthToken();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extraHeaders
  };
}

