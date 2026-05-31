const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

export async function fetchTrusts(search = "", trustId = "", userId = "") {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (trustId) params.set("trustId", trustId);
  if (userId) params.set("userId", userId);
  const query = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE_URL}/trusts${query}`);

  if (!res.ok) {
    const errPayload = await res.json().catch(() => ({}));
    throw new Error(errPayload.message || "Failed to fetch trusts");
  }

  const payload = await res.json();
  return payload.data || [];
}
