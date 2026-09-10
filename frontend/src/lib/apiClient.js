import { getAuthHeaders } from "../services/authHeaders.js";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function encodePathSegment(value) {
  return encodeURIComponent(String(value ?? ""));
}

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: getAuthHeaders(options.headers || {}),
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json() : null;
  if (!res.ok) {
    const error = new Error(body?.message || `Request failed: ${res.status}`);
    error.code = body?.code;
    error.count = body?.count;
    throw error;
  }
  return body;
}

export const api = {
  getTrusts: () => request("/trusts"),

  getProducts: (trustId) => request(`/products?trustId=${encodeURIComponent(trustId)}`),

  createDraftProduct: (basic) =>
    request("/products/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(basic),
    }),

  updateDraftProduct: (id, basic) =>
    request(`/products/${encodePathSegment(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(basic),
    }),

  updateProductStatus: (id, status) =>
    request(`/products/${encodePathSegment(id)}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  getProduct: (id) => request(`/products/${encodePathSegment(id)}`),

  saveProductSpecs: (id, specs, removedSpecIds = []) =>
    request(`/products/${encodePathSegment(id)}/specs`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ specs, removedSpecIds }),
    }),

  uploadProductImages: (id, imageFiles = [], removedImageIds = []) => {
    const formData = new FormData();
    imageFiles.forEach((file) => formData.append("images", file));
    if (removedImageIds.length > 0) {
      formData.append("removedImageIds", JSON.stringify(removedImageIds));
    }
    return request(`/products/${encodePathSegment(id)}/images`, { method: "PATCH", body: formData });
  },

  saveProductPricing: (id, pricing) =>
    request(`/products/${encodePathSegment(id)}/pricing`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pricing),
    }),

  saveProductSubscription: (id, subscription) =>
    request(`/products/${encodePathSegment(id)}/subscription`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription),
    }),

  deactivateProductSubscription: (id, subscriptionId) =>
    request(`/products/${encodePathSegment(id)}/subscription/deactivate`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: subscriptionId }),
    }),

  finalizeProduct: (id) => request(`/products/${encodePathSegment(id)}/finalize`, { method: "PATCH" }),

  deleteProduct: (id) => request(`/products/${encodePathSegment(id)}`, { method: "DELETE" }),

  getCategories: (trustId) => {
    if (!trustId) return Promise.resolve([]);
    return request(`/categories?trustId=${encodeURIComponent(trustId)}`);
  },

  createCategory: ({ name, parentId, trustId, imageFile }) => {
    const formData = new FormData();
    formData.append("name", name);
    if (parentId != null) formData.append("parentId", parentId);
    formData.append("trustId", trustId || "");
    if (imageFile) formData.append("image", imageFile);
    return request("/categories", { method: "POST", body: formData });
  },

  updateCategory: (id, payload) =>
    request(`/categories/${encodePathSegment(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteCategory: (id) => request(`/categories/${encodePathSegment(id)}`, { method: "DELETE" }),

  updateCategoryStatus: (id, status) =>
    request(`/categories/${encodePathSegment(id)}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  updateCategoryImage: (id, imageFile) => {
    const formData = new FormData();
    formData.append("image", imageFile);
    return request(`/categories/${encodePathSegment(id)}/image`, { method: "PATCH", body: formData });
  },

  removeCategoryImage: (id) => {
    const formData = new FormData();
    formData.append("remove", "true");
    return request(`/categories/${encodePathSegment(id)}/image`, { method: "PATCH", body: formData });
  },

  getAttributes: () => request("/attributes"),

  getAttributeValueSuggestions: (trustId) => {
    if (!trustId) return Promise.resolve([]);
    return request(`/attributes/values?trustId=${encodeURIComponent(trustId)}`);
  },

  createAttribute: (categoryId, name, attributeType = "display") =>
    request("/attributes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category_id: categoryId, attribute_name: name, attribute_type: attributeType }),
    }),

  updateAttribute: (id, name, attributeType) =>
    request(`/attributes/${encodePathSegment(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attribute_name: name,
        ...(attributeType ? { attribute_type: attributeType } : {}),
      }),
    }),

  deleteAttribute: (id) => request(`/attributes/${encodePathSegment(id)}`, { method: "DELETE" }),

  // Populates the read-only Category Hierarchy and Product List views.
  // Backend fetches this from Supabase and returns it already flattened.
  getCatalogSnapshot: (trustId) => {
    if (!trustId) return Promise.resolve({ categories: [], attributes: [], products: [] });
    return request(`/catalog-snapshot?trustId=${encodeURIComponent(trustId)}`);
  },

  getAppDisplayOrder: (trustId) => {
    if (!trustId) return Promise.resolve([]);
    return request(`/app-display?trustId=${encodeURIComponent(trustId)}`);
  },

  createAppDisplayItem: (payload) =>
    request("/app-display", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  updateAppDisplayItem: (id, payload) =>
    request(`/app-display/${encodePathSegment(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  deleteAppDisplayItem: (id) =>
    request(`/app-display/${encodePathSegment(id)}`, {
      method: "DELETE",
    }),

  updateAppDisplayOrder: (updates) =>
    request("/app-display", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updates }),
    }),

  searchMemberForPurchase: (search, trustId, { page = 1, limit = 5 } = {}) =>
    request(`/purchases/search?search=${encodeURIComponent(search)}&trustId=${encodeURIComponent(trustId)}&page=${encodeURIComponent(page)}&limit=${encodeURIComponent(limit)}`),

  getAllPurchases: (trustId) =>
    trustId ? request(`/purchases?trustId=${encodeURIComponent(trustId)}`) : Promise.resolve({ ok: true, purchases: [] }),

  getMemberPurchases: (memberId, trustId) =>
    request(`/purchases/${encodePathSegment(memberId)}?trustId=${encodeURIComponent(trustId)}`),

  getPurchaseCatalog: (trustId) =>
    request(`/purchases/catalog/list?trustId=${encodeURIComponent(trustId)}`),

  getProductCatalog: (trustId) =>
    request(`/products/catalog/list?trustId=${encodeURIComponent(trustId)}`),

  upsertPurchase: (memberId, trustId, purchase) =>
    request("/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, trustId, purchase }),
    }),

  upsertPurchaseInvoice: (memberId, trustId, invoice) =>
    request("/purchases/invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, trustId, invoice }),
    }),

  upsertPurchasePayment: (memberId, trustId, payment) =>
    request("/purchases/payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, trustId, payment }),
    }),

  upsertPurchaseRenewal: (memberId, trustId, renewal) =>
    request("/purchases/renewal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ memberId, trustId, renewal }),
    }),
};
