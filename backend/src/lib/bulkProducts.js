// Pure (no I/O) helpers for POST /products/bulk: parsing, structural validation,
// file grouping and RPC payload / result shaping. The route in routes/products.js
// owns auth, storage and the RPC call.

export const BULK_IMAGE_FIELD_PREFIX = "productImages__";
export const BULK_RPC_NAME = "upsert_products_bulk";

// The frontend caps a batch at 5 products; BULK_PRODUCTS_MAX overrides it without a code change.
// There is no per-product image cap elsewhere in the app, so the file cap is only a request-size guard.
export const MAX_BULK_PRODUCTS = Number(process.env.BULK_PRODUCTS_MAX) > 0 ? Number(process.env.BULK_PRODUCTS_MAX) : 5;
export const MAX_BULK_FILES = Number(process.env.BULK_FILES_MAX) > 0 ? Number(process.env.BULK_FILES_MAX) : MAX_BULK_PRODUCTS * 10;

const MAX_TEMP_ID_LENGTH = 128;

function normalizeId(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

export function parseOptionalNumber(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function safePathSegment(value) {
  return String(value).replace(/[^A-Za-z0-9_-]/g, "_");
}

export function parseBulkProducts(raw) {
  if (typeof raw !== "string" || !raw.trim()) return { error: "products is required." };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "products must be valid JSON." };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return { error: "At least one product is required." };
  if (parsed.length > MAX_BULK_PRODUCTS) return { error: `You can upload at most ${MAX_BULK_PRODUCTS} products at a time.` };
  return { rows: parsed };
}

// Structural checks only; business rules (duplicate codes in the DB, category rules, ...) stay in the RPC.
export function validateBulkProducts(rows) {
  const tempIds = new Set();
  const codes = new Set();
  for (const [index, row] of rows.entries()) {
    const label = `Product ${index + 1}`;
    if (!row || typeof row !== "object" || Array.isArray(row)) return `${label}: invalid row.`;

    const tempId = typeof row.tempId === "string" ? row.tempId.trim() : "";
    if (!tempId) return `${label}: tempId is required.`;
    if (tempId.length > MAX_TEMP_ID_LENGTH) return `${label}: tempId is too long.`;
    if (tempIds.has(tempId)) return `${label}: duplicate tempId "${tempId}".`;
    tempIds.add(tempId);

    if (!String(row.product_name ?? "").trim()) return `${label}: product name is required.`;
    if (!normalizeId(row.category_id)) return `${label}: category is required.`;
    if (row.product_type != null && row.product_type !== "Product") return `${label}: only standalone products can be bulk uploaded.`;

    const code = String(row.product_code ?? "").trim().toLowerCase();
    if (code) {
      if (codes.has(code)) return `${label}: product code "${row.product_code}" is used by another product in this batch.`;
      codes.add(code);
    }

    const pricing = row.pricing;
    if (!pricing || typeof pricing !== "object" || Array.isArray(pricing)) return `${label}: pricing is required.`;
    for (const [field, name] of [
      ["mrp", "MRP"],
      ["gst_pct", "GST"],
      ["discount_pct", "Discount"],
      ["transport_fee", "Transport fee"],
      ["member_price", "Member price"],
    ]) {
      const provided = pricing[field] !== null && pricing[field] !== undefined && String(pricing[field]).trim() !== "";
      const value = parseOptionalNumber(pricing[field]);
      if (provided && value === null) return `${label}: ${name} must be a number.`;
      if (value !== null && value < 0) return `${label}: ${name} cannot be negative.`;
    }
    if (parseOptionalNumber(pricing.mrp) === null) return `${label}: MRP is required.`;
    if (parseOptionalNumber(pricing.gst_pct) === null) return `${label}: GST is required.`;
    if (parseOptionalNumber(pricing.discount_pct) > 100) return `${label}: Discount cannot be more than 100.`;

    if (row.specs != null && !Array.isArray(row.specs)) return `${label}: specs must be a list.`;
    for (const spec of row.specs || []) {
      if (!normalizeId(spec?.attribute_id)) return `${label}: a specification attribute is missing.`;
      if (!String(spec?.value ?? "").trim()) return `${label}: specification values cannot be empty.`;
    }
  }
  return null;
}

// Groups multer files by the tempId in their field name (productImages__<tempId>).
// Every file must belong to a product in the batch and every product needs at least one image.
export function groupBulkFiles(files, rows) {
  const tempIds = new Set(rows.map((row) => row.tempId.trim()));
  const filesByTempId = new Map(rows.map((row) => [row.tempId.trim(), []]));
  for (const file of files || []) {
    if (!file.fieldname.startsWith(BULK_IMAGE_FIELD_PREFIX)) {
      return { error: `Unexpected file field "${file.fieldname}".` };
    }
    const tempId = file.fieldname.slice(BULK_IMAGE_FIELD_PREFIX.length);
    if (!tempIds.has(tempId)) return { error: `Image uploaded for an unknown product (${tempId}).` };
    filesByTempId.get(tempId).push(file);
  }
  for (const [index, row] of rows.entries()) {
    if (filesByTempId.get(row.tempId.trim()).length === 0) return { error: `Product ${index + 1}: at least one image is required.` };
  }
  return { filesByTempId };
}

// One standalone product for the bulk RPC. No parent/root/variant fields; shapes of
// `attribute_values`, `pricing` and `images` follow the existing upsert_variants_bulk payload.
export function toRpcProduct(row, index, images) {
  const pricing = row.pricing;
  const sortOrder = parseInt(row.sort_order, 10);
  return {
    tempId: row.tempId.trim(),
    product_name: String(row.product_name).trim(),
    category_id: normalizeId(row.category_id),
    product_code: String(row.product_code ?? "").trim() || null,
    alias_name: String(row.alias_name ?? "").trim() || null,
    product_type: "Product",
    status: "active",
    sort_order: Number.isInteger(sortOrder) ? sortOrder : index,
    attribute_values: (row.specs || []).map((spec) => ({
      attribute_id: spec.attribute_id,
      value: String(spec.value).trim(),
      status: spec.status || "active",
    })),
    pricing: {
      mrp: parseOptionalNumber(pricing.mrp),
      discount_pct: parseOptionalNumber(pricing.discount_pct) ?? 0,
      transport_fee: parseOptionalNumber(pricing.transport_fee) ?? 0,
      gst_pct: parseOptionalNumber(pricing.gst_pct),
      member_price: parseOptionalNumber(pricing.member_price) ?? 0,
      billing_type: pricing.billing_type || "one_time",
      status: "active",
    },
    images,
  };
}

// Maps the RPC response to the frontend contract without inventing anything:
// ids and per-row statuses come only from the RPC. The RPC is expected to return
// { success: true, results|products: [{ tempId|temp_id, product_id|productId|id, status?, error? }] }.
export function mapBulkRpcResult(data, rows) {
  const list = Array.isArray(data?.results) ? data.results : Array.isArray(data?.products) ? data.products : [];
  const known = new Set(rows.map((row) => row.tempId.trim()));
  const results = [];
  for (const item of list) {
    const tempId = normalizeId(item?.tempId ?? item?.temp_id);
    if (!tempId || !known.has(tempId)) continue;
    const failed = String(item.status || "").toLowerCase() === "failed" || (item.error && String(item.status || "").toLowerCase() !== "saved");
    results.push(
      failed
        ? { tempId, status: "failed", error: String(item.error || "Failed to save this product.") }
        : { tempId, productId: item.productId ?? item.product_id ?? item.id ?? null, status: "saved" },
    );
  }
  const failedCount = results.filter((r) => r.status === "failed").length;
  const savedFromResults = results.length - failedCount;
  const reported = Number(data?.savedCount ?? data?.saved_count);
  // A successful, atomic RPC saved the whole batch even if it returned no per-row detail.
  const savedCount = Number.isFinite(reported) ? reported : results.length > 0 ? savedFromResults : failedCount === 0 ? rows.length : 0;
  return { results, savedCount, failedCount };
}
