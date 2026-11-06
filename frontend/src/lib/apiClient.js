import { getAuthHeaders } from "../services/authHeaders.js";

export const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function encodePathSegment(value) {
  return encodeURIComponent(String(value ?? ""));
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: getAuthHeaders(options.headers || {}),
    });
  } catch (fetchError) {
    // The browser reports both "server unreachable" and "server rejected the
    // request before it could attach CORS headers" (e.g. a proxy-level 413)
    // as this same opaque failure — there is no way to tell them apart here.
    const error = new Error("Could not reach the server. Please try again.");
    error.isNetworkError = true;
    throw error;
  }
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json() : null;
  if (!res.ok) {
    const error = new Error(body?.message || `Request failed: ${res.status}`);
    error.code = body?.code;
    error.count = body?.count;
    error.rowErrors = body?.rowErrors;
    error.status = res.status;
    error.body = body;
    throw error;
  }
  return body;
}

// ---- Bulk product save contract -------------------------------------------------
// POST /products/bulk, multipart/form-data (the browser sets the boundary).
//   products                  JSON array of serializeBulkProductRow() objects
//   productImages__<tempId>   that product's image files, primary image first;
//                             <tempId> equals the row's `tempId` in `products`
// Success:  { success: true, savedCount, results: [{ tempId, productId, status: "saved" }] }
// Failure:  { success: false, message }                                  (batch level)
//           { success: false, savedCount, failedCount,
//             results: [{ tempId, status: "saved", productId } | { tempId, status: "failed", error }] }
// `ok` is accepted in place of `success`, matching the other product endpoints.
// The backend route may not exist yet; nothing here fakes a response.
const BULK_PRODUCTS_PATH = "/products/bulk";
const BULK_IMAGE_FIELD_PREFIX = "productImages__";

// kind: "contract" (rejected before sending) | "network" | "batch" (server rejected the whole
// batch) | "rows" (some or all products failed individually, see `results` / `rowErrors`).
export class BulkSaveError extends Error {
  constructor(message, { kind, status, code, savedCount = 0, failedCount = 0, results = [] } = {}) {
    super(message);
    this.name = "BulkSaveError";
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.savedCount = savedCount;
    this.failedCount = failedCount;
    this.results = results;
    this.rowErrors = Object.fromEntries(results.filter((r) => r.status === "failed").map((r) => [r.tempId, r.error || "Failed to save this product."]));
  }
}

// Explicit whitelist: only backend-relevant fields, never File objects or UI state.
export function serializeBulkProductRow(row) {
  const pricing = row.pricing || {};
  return {
    tempId: row.tempId,
    sort_order: row.sort_order ?? 0,
    product_name: row.product_name,
    category_id: row.category_id,
    product_code: row.product_code ?? "",
    alias_name: row.alias_name ?? "",
    product_type: row.product_type || "Product",
    pricing: {
      mrp: pricing.mrp,
      gst_pct: pricing.gst_pct,
      discount_pct: pricing.discount_pct,
      transport_fee: pricing.transport_fee,
      member_price: pricing.member_price,
      billing_type: pricing.billing_type,
    },
    specs: (row.specs || []).map((spec) => ({ attribute_id: spec.attribute_id, value: spec.value, status: spec.status || "active" })),
  };
}

function buildBulkFormData(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new BulkSaveError("There are no products to save.", { kind: "contract" });
  }
  const seen = new Set();
  for (const row of rows) {
    const tempId = typeof row?.tempId === "string" ? row.tempId.trim() : "";
    if (!tempId) throw new BulkSaveError("Every product needs a tempId before it can be saved.", { kind: "contract" });
    if (seen.has(tempId)) throw new BulkSaveError(`Duplicate tempId "${tempId}" in this batch.`, { kind: "contract" });
    seen.add(tempId);
    for (const file of row.newImageFiles || []) {
      if (!(file instanceof Blob)) throw new BulkSaveError(`An image for product "${tempId}" is not a valid file.`, { kind: "contract" });
    }
  }
  let productsJson;
  try {
    productsJson = JSON.stringify(rows.map(serializeBulkProductRow));
  } catch {
    throw new BulkSaveError("Products could not be serialized.", { kind: "contract" });
  }
  const formData = new FormData();
  formData.append("products", productsJson);
  rows.forEach((row) => {
    (row.newImageFiles || []).forEach((file) => formData.append(`${BULK_IMAGE_FIELD_PREFIX}${row.tempId}`, file));
  });
  return formData;
}

function normalizeBulkResults(body) {
  const results = (Array.isArray(body?.results) ? body.results : [])
    .filter((item) => item && item.tempId != null)
    .map((item) => {
      const failed = String(item.status || "").toLowerCase() === "failed" || (item.error && item.status !== "saved");
      return {
        tempId: String(item.tempId),
        productId: item.productId ?? item.product_id ?? null,
        status: failed ? "failed" : "saved",
        error: failed ? String(item.error || "Failed to save this product.") : null,
      };
    });
  const savedCount = Number.isFinite(Number(body?.savedCount)) ? Number(body.savedCount) : results.filter((r) => r.status === "saved").length;
  const failedCount = Number.isFinite(Number(body?.failedCount)) ? Number(body.failedCount) : results.filter((r) => r.status === "failed").length;
  return { results, savedCount, failedCount };
}

export const api = {
  getTrusts: () => request("/trusts"),

  // Single endpoint mirroring the backend's page_tracking_rpc 1:1 ("1 RPC, 6
  // actions" — route_view/add/edit/delete + activity_add/view).
  trackPage: (action, payload) =>
    request("/page-tracking", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, payload }),
    }),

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

  getProductVariants: (parentId) => request(`/products/${encodePathSegment(parentId)}/variants`),
  getProductVariantCount: (parentId) => request(`/products/${encodePathSegment(parentId)}/variants/count`),

  // One multipart request for every dirty variant row: `variants` carries the
  // row data as JSON, and each row's new images go under variantImages__<rowKey>
  // (rowKey = variant_id for saved rows, tempId for new ones). Content-Type is
  // left unset so the browser adds the multipart boundary.
  saveProductVariantsBulk: (parentId, rows) => {
    const formData = new FormData();
    const serializable = rows.map(({ newImageFiles, dirty, ...row }) => row);
    formData.append("variants", JSON.stringify(serializable));
    rows.forEach((row) => {
      const rowKey = row.variant_id || row.tempId;
      (row.newImageFiles || []).forEach((file) => formData.append(`variantImages__${rowKey}`, file));
    });
    return request(`/products/${encodePathSegment(parentId)}/variants/bulk`, { method: "POST", body: formData });
  },

  // The only bulk-save entry point (contract above). `rows` are plain objects carrying
  // `newImageFiles` (File[]). Resolves with { success: true, savedCount, failedCount: 0, results }
  // only when the server confirms every product saved; otherwise throws a BulkSaveError,
  // so callers never mistake a failure for success. The trust comes from the auth headers,
  // as for the other product endpoints.
  saveProductsBulk: async (rows) => {
    const formData = buildBulkFormData(rows);
    if (import.meta.env.DEV) {
      console.debug("[bulk-save] POST", BULK_PRODUCTS_PATH, {
        rows: rows.length,
        products: rows.map((row) => ({ tempId: row.tempId, images: (row.newImageFiles || []).length })),
      });
    }

    let body;
    try {
      body = await request(BULK_PRODUCTS_PATH, { method: "POST", body: formData });
    } catch (error) {
      const failure = normalizeBulkResults(error.body);
      const kind = error.isNetworkError ? "network" : failure.results.length > 0 ? "rows" : "batch";
      throw new BulkSaveError(error.message || "Failed to save products.", { kind, status: error.status, code: error.code, ...failure });
    }

    const normalized = normalizeBulkResults(body);
    const succeeded = (body?.success ?? body?.ok) === true;
    if (!succeeded || normalized.failedCount > 0) {
      throw new BulkSaveError(body?.message || "Some products could not be saved.", {
        kind: normalized.results.length > 0 ? "rows" : "batch",
        ...normalized,
      });
    }
    return { success: true, message: body?.message ?? null, ...normalized };
  },

  saveProductSpecs: (id, specs, removedSpecIds = []) =>
    request(`/products/${encodePathSegment(id)}/specs`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ specs, removedSpecIds }),
    }),

  uploadProductImages: async (id, imageFiles = [], removedImageIds = []) => {
    const formData = new FormData();
    imageFiles.forEach((file) => formData.append("images", file));
    if (removedImageIds.length > 0) {
      formData.append("removedImageIds", JSON.stringify(removedImageIds));
    }
    try {
      return await request(`/products/${encodePathSegment(id)}/images`, { method: "PATCH", body: formData });
    } catch (error) {
      // A raw network-level failure on this specific request is almost always
      // the proxy's request-size limit rejecting the upload before it reaches
      // the app (that response carries no CORS header, so the browser can't
      // tell us it was a 413) — the pre-upload size check should catch this
      // first, so reaching here means the batch snuck past that estimate.
      if (error?.isNetworkError) {
        const sizeError = new Error("Image size exceeded the 25MB upload limit. Please reduce image sizes and try again.");
        sizeError.code = "IMAGE_UPLOAD_TOO_LARGE";
        throw sizeError;
      }
      throw error;
    }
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
