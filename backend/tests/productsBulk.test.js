import { test, mock, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";

// ---- mocked collaborators (no network, no real storage) ----
const state = {};
function reset() {
  state.allowed = true;
  state.categories = [{ id: "1", trust_id: "t1" }];
  state.rpcCalls = [];
  state.rpcImpl = (args) => ({ data: { success: true, results: args.p_payload.products.map((p, i) => ({ tempId: p.tempId, product_id: `p${i}` })) }, error: null });
  state.uploaded = [];
  state.removed = [];
  state.uploadFails = false;
}
reset();

mock.module("../src/supabaseAdmin.js", {
  namedExports: {
    supabaseAdmin: {
      rpc: async (name, args) => {
        state.rpcCalls.push({ name, args });
        return state.rpcImpl(args);
      },
      from: () => ({ select: () => ({ in: async () => ({ data: state.categories, error: null }) }) }),
      storage: {
        from: () => ({
          upload: async (path) => {
            if (state.uploadFails) return { error: { message: "storage down" } };
            state.uploaded.push(path);
            return { error: null };
          },
          getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.test/${path}` } }),
          remove: async (paths) => {
            state.removed.push(...paths);
            return { error: null };
          },
        }),
      },
    },
  },
});
mock.module("../src/lib/imageProcessor.js", {
  namedExports: {
    processImage: async (file) => {
      if (file.originalname.startsWith("corrupt")) throw new Error("Input buffer contains unsupported image format");
      return { buffer: file.buffer, mimetype: "image/jpeg", ext: "jpg", sizeKb: 1 };
    },
  },
});
mock.module("../src/middleware/authMiddleware.js", {
  namedExports: { requireAuth: (req, res, next) => { req.auth = { userId: "u1", trustId: "t1" }; next(); } },
});
mock.module("../src/middleware/trustAccess.js", {
  namedExports: {
    ensureTrustAccess: async () => true,
    getCategoryTrustId: async () => ({ trustId: "t1", error: null }),
    getProductTrustId: async () => ({ trustId: "t1", error: null }),
  },
});
mock.module("../src/services/permissionService.js", {
  namedExports: {
    ensureFeatureAccess: async (req, res) => {
      if (state.allowed) return {};
      res.status(403).json({ ok: false, success: false, message: "You do not have add access for products." });
      return null;
    },
    ensureModuleEnabledForTrust: async () => true,
    resolveFeatureId: async () => null,
  },
});

const { default: productsRoutes } = await import("../src/routes/products.js");

let server;
let base;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/products", productsRoutes);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}/api/products/bulk`;
});
after(() => server.close());
beforeEach(reset);

const row = (tempId, extra = {}) => ({
  tempId,
  product_name: `Product ${tempId}`,
  category_id: "1",
  product_code: "",
  alias_name: "",
  product_type: "Product",
  pricing: { mrp: 100, gst_pct: 18, discount_pct: 0, transport_fee: 0, member_price: null, billing_type: "one_time" },
  specs: [],
  ...extra,
});
const png = (name = "a.png", type = "image/png", size = 10) => ({ name, blob: new Blob([new Uint8Array(size)], { type }) });

async function post({ products, files = {} }) {
  const form = new FormData();
  if (products !== undefined) form.append("products", typeof products === "string" ? products : JSON.stringify(products));
  for (const [field, list] of Object.entries(files)) for (const f of list) form.append(field, f.blob, f.name);
  const res = await fetch(base, { method: "POST", body: form });
  return { status: res.status, body: await res.json() };
}

test("missing products -> 400", async () => {
  const { status, body } = await post({});
  assert.equal(status, 400);
  assert.equal(body.success, false);
});

test("malformed JSON -> 400", async () => {
  assert.equal((await post({ products: "{nope" })).status, 400);
});

test("empty array -> 400", async () => {
  assert.equal((await post({ products: [] })).status, 400);
});

test("duplicate tempId -> 400", async () => {
  const { status, body } = await post({ products: [row("a"), row("a")], files: { productImages__a: [png()] } });
  assert.equal(status, 400);
  assert.match(body.message, /duplicate tempId/);
});

test("row without tempId / name / pricing -> 400", async () => {
  assert.equal((await post({ products: [{ ...row("a"), tempId: "" }] })).status, 400);
  assert.equal((await post({ products: [row("a", { product_name: " " })] })).status, 400);
  assert.equal((await post({ products: [row("a", { pricing: null })] })).status, 400);
  assert.equal((await post({ products: [row("a", { pricing: { mrp: "x", gst_pct: 18 } })] })).status, 400);
});

test("image for unknown tempId -> 400, nothing uploaded", async () => {
  const { status, body } = await post({ products: [row("a")], files: { productImages__a: [png()], productImages__zzz: [png("b.png")] } });
  assert.equal(status, 400);
  assert.match(body.message, /unknown product/);
  assert.equal(state.uploaded.length, 0);
  assert.equal(state.rpcCalls.length, 0);
});

test("unexpected file field -> 400", async () => {
  const { status } = await post({ products: [row("a")], files: { productImages__a: [png()], somethingElse: [png("b.png")] } });
  assert.equal(status, 400);
});

test("product without an image -> 400", async () => {
  assert.equal((await post({ products: [row("a")] })).status, 400);
});

test("invalid image type -> 400", async () => {
  const { status, body } = await post({ products: [row("a")], files: { productImages__a: [png("a.txt", "text/plain")] } });
  assert.equal(status, 400);
  assert.match(body.message, /only image files/);
});

test("oversized image -> 400", async () => {
  const { status, body } = await post({ products: [row("a")], files: { productImages__a: [png("big.png", "image/png", 5 * 1024 * 1024 + 1)] } });
  assert.equal(status, 400);
  assert.match(body.message, /5MB/);
});

test("no add permission -> 403 before any upload or RPC", async () => {
  state.allowed = false;
  const { status } = await post({ products: [row("a")], files: { productImages__a: [png()] } });
  assert.equal(status, 403);
  assert.equal(state.uploaded.length, 0);
  assert.equal(state.rpcCalls.length, 0);
});

test("one product with one image: single bulk RPC call with the normalized payload", async () => {
  const { status, body } = await post({ products: [row("tmp_1", { product_code: " C1 ", specs: [{ attribute_id: "7", value: "Cotton" }] })], files: { productImages__tmp_1: [png()] } });
  assert.equal(status, 200);
  assert.deepEqual(body, { ok: true, success: true, savedCount: 1, results: [{ tempId: "tmp_1", productId: "p0", status: "saved" }] });
  assert.equal(state.rpcCalls.length, 1);
  const { args } = state.rpcCalls[0];
  assert.equal(state.rpcCalls[0].name, "upsert_products_bulk");
  assert.deepEqual(Object.keys(args).sort(), ["p_payload", "p_trust_id"]);
  assert.equal(args.p_trust_id, "t1");
  const [product] = args.p_payload.products;
  assert.equal(product.tempId, "tmp_1");
  assert.equal(product.product_code, "C1");
  assert.deepEqual(product.attribute_values, [{ attribute_id: "7", value: "Cotton", status: "active" }]);
  assert.equal(product.images.length, 1);
  assert.equal(product.images[0].sort_order, 0);
  assert.match(product.images[0].image_url, /^https:\/\/cdn\.test\/products\/bulk\/tmp_1\//);
  for (const key of ["parent_id", "root_product_id", "variant_id"]) assert.equal(key in product, false);
});

test("multiple images per product keep their order", async () => {
  const { status } = await post({ products: [row("a")], files: { productImages__a: [png("1.png"), png("2.png"), png("3.png")] } });
  assert.equal(status, 200);
  assert.deepEqual(state.rpcCalls[0].args.p_payload.products[0].images.map((i) => i.sort_order), [0, 1, 2]);
});

test("multiple products: each gets only its own images", async () => {
  const { status, body } = await post({
    products: [row("a"), row("b")],
    files: { productImages__a: [png("1.png")], productImages__b: [png("2.png"), png("3.png")] },
  });
  assert.equal(status, 200);
  assert.equal(body.savedCount, 2);
  const [a, b] = state.rpcCalls[0].args.p_payload.products;
  assert.equal(a.images.length, 1);
  assert.equal(b.images.length, 2);
  assert.ok(b.images.every((i) => i.image_url.includes("/products/bulk/b/")));
});

test("RPC failure (e.g. action missing) -> real error, no fake success, uploads cleaned up", async () => {
  state.rpcImpl = () => ({ data: null, error: new Error("Unknown action: upsert_products_bulk") });
  const { status, body } = await post({ products: [row("a"), row("b")], files: { productImages__a: [png()], productImages__b: [png("2.png")] } });
  assert.equal(status, 500);
  assert.equal(body.success, false);
  assert.match(body.message, /Unknown action/);
  assert.equal(state.uploaded.length, 2);
  assert.deepEqual([...state.removed].sort(), [...state.uploaded].sort());
});

test("RPC reporting success:false -> failure + cleanup", async () => {
  state.rpcImpl = () => ({ data: { success: false, error: "boom" }, error: null });
  const { status, body } = await post({ products: [row("a")], files: { productImages__a: [png()] } });
  assert.equal(status, 500);
  assert.equal(body.message, "boom");
  assert.equal(state.removed.length, 1);
});

test("duplicate product code from the DB -> 409", async () => {
  state.rpcImpl = () => ({ data: null, error: new Error('duplicate key value violates unique constraint "product_catalog_code_unique"') });
  const { status } = await post({ products: [row("a")], files: { productImages__a: [png()] } });
  assert.equal(status, 409);
});

test("storage upload failure -> 500 and earlier uploads removed, RPC never called", async () => {
  state.uploadFails = true;
  const { status } = await post({ products: [row("a")], files: { productImages__a: [png()] } });
  assert.equal(status, 500);
  assert.equal(state.rpcCalls.length, 0);
});

test("unprocessable image -> 400 and uploads removed", async () => {
  const { status } = await post({ products: [row("a"), row("b")], files: { productImages__a: [png()], productImages__b: [png("corrupt.png")] } });
  assert.equal(status, 400);
  assert.equal(state.rpcCalls.length, 0);
  assert.deepEqual(state.removed, state.uploaded);
});

test("per-row RPC results: partial failure -> 422 with results, only failed images removed", async () => {
  state.rpcImpl = () => ({
    data: { success: true, results: [{ tempId: "a", product_id: "pa", status: "saved" }, { tempId: "b", status: "failed", error: "Duplicate product code" }] },
    error: null,
  });
  const { status, body } = await post({ products: [row("a"), row("b")], files: { productImages__a: [png()], productImages__b: [png("2.png")] } });
  assert.equal(status, 422);
  assert.equal(body.success, false);
  assert.equal(body.savedCount, 1);
  assert.equal(body.failedCount, 1);
  assert.deepEqual(body.results[1], { tempId: "b", status: "failed", error: "Duplicate product code" });
  assert.equal(state.removed.length, 1);
  assert.match(state.removed[0], /products\/bulk\/b\//);
});

test("categories from different trusts or missing -> 400", async () => {
  state.categories = [{ id: "1", trust_id: "t1" }, { id: "2", trust_id: "t2" }];
  assert.equal((await post({ products: [row("a"), row("b", { category_id: "2" })], files: { productImages__a: [png()], productImages__b: [png("2.png")] } })).status, 400);
  state.categories = [];
  assert.equal((await post({ products: [row("a")], files: { productImages__a: [png()] } })).status, 400);
});

test("more than the maximum number of products -> 400", async () => {
  const rows = ["a", "b", "c", "d", "e", "f"].map((id) => row(id));
  const files = Object.fromEntries(rows.map((r) => [`productImages__${r.tempId}`, [png()]]));
  assert.equal((await post({ products: rows, files })).status, 400);
});

test("RPC logical failure (data.success === false, error null): message/error returned, uploads cleaned up", async () => {
  state.rpcImpl = () => ({ data: { success: false, message: "Unable to save products", error: "category inactive" }, error: null });
  const { status, body } = await post({ products: [row("a"), row("b")], files: { productImages__a: [png()], productImages__b: [png("2.png")] } });
  assert.equal(status, 500);
  assert.deepEqual({ success: body.success, message: body.message, error: body.error }, { success: false, message: "Unable to save products", error: "category inactive" });
  assert.equal(state.uploaded.length, 2);
  assert.deepEqual([...state.removed].sort(), [...state.uploaded].sort());
});

test("images sent to the RPC have exactly image_url, sort_order, size, status", async () => {
  await post({ products: [row("a")], files: { productImages__a: [png("1.png"), png("2.png")] } });
  for (const image of state.rpcCalls[0].args.p_payload.products[0].images) {
    assert.deepEqual(Object.keys(image).sort(), ["image_url", "size", "sort_order", "status"]);
    assert.equal(image.status, "active");
    assert.equal(image.size, 1);
    assert.match(image.image_url, /^https:\/\/cdn\.test\//);
  }
});
