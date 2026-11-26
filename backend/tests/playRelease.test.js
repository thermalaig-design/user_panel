import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "test-secret";
process.env.AAB_GITHUB_REPO = "owner/repo";
process.env.AAB_GITHUB_REF = "develop";

const svc = await import("../src/services/playReleaseService.js");
const { default: router } = await import("../src/routes/playReleaseRoutes.js");

const realFetch = globalThis.fetch;
const FAKE_TOKEN = "fake-token-for-tests";
let calls;
let handler;

beforeEach(() => {
  svc._resetForTests();
  calls = [];
  handler = () => new Response(null, { status: 204 });
  process.env.PLAY_RELEASE_ALLOWED_USER_IDS = "u1, u2";
  process.env.GITHUB_TOKEN = FAKE_TOKEN;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).startsWith("https://api.github.com/")) {
      calls.push({ url: String(url), options });
      return handler(String(url), options);
    }
    return realFetch(url, options);
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const run = (over = {}) => ({
  id: 7,
  status: "queued",
  conclusion: null,
  created_at: new Date().toISOString(),
  html_url: "https://github.com/owner/repo/actions/runs/7",
  ...over
});

async function quiet(fn) {
  const orig = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = orig;
  }
}

test("allowlist: allowed, denied, and empty env", () => {
  assert.equal(svc.isPlayReleaseAdmin("u1"), true);
  assert.equal(svc.isPlayReleaseAdmin(" u2 "), true);
  assert.equal(svc.isPlayReleaseAdmin("u3"), false);
  assert.equal(svc.isPlayReleaseAdmin(undefined), false);
  process.env.PLAY_RELEASE_ALLOWED_USER_IDS = "";
  assert.equal(svc.isPlayReleaseAdmin("u1"), false);
  delete process.env.PLAY_RELEASE_ALLOWED_USER_IDS;
  assert.equal(svc.isPlayReleaseAdmin("u1"), false);
});

test("fraction validation", () => {
  assert.equal(svc.normalizeUserFraction(undefined), "0.1");
  assert.equal(svc.normalizeUserFraction("0.5"), "0.5");
  assert.equal(svc.normalizeUserFraction("1.0"), "1.0");
  for (const bad of ["0.2", "2", "abc", "0", "100%"]) {
    assert.throws(() => svc.normalizeUserFraction(bad), (e) => e.status === 400);
  }
});

test("requestRelease dispatches with expected body", async () => {
  await svc.requestRelease({ userFraction: "0.5" });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/repos\/owner\/repo\/actions\/workflows\/release-android\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    ref: "develop",
    inputs: { dry_run: "false", user_fraction: "0.5", in_app_update_priority: "0" }
  });
});

test("lock blocks a second request while one is in progress", async () => {
  await svc.requestRelease({});
  await assert.rejects(svc.requestRelease({}), (e) => e.status === 429 && /in progress/.test(e.message));
  assert.equal(calls.length, 1);
});

test("cooldown applies after the lock is released", async () => {
  await svc.requestRelease({});
  handler = () => json({ workflow_runs: [run({ status: "completed", conclusion: "success" })] });
  assert.equal((await svc.getStatus()).state, "uploaded");
  await assert.rejects(svc.requestRelease({}), (e) => e.status === 429 && /recently/.test(e.message));
});

test("failed dispatch rolls back lock and cooldown, and never leaks the token", async () => {
  handler = () => new Response("nope", { status: 403 });
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(" "));
  try {
    await assert.rejects(svc.requestRelease({}), (e) => e.status === 502 && !e.message.includes(FAKE_TOKEN));
  } finally {
    console.error = orig;
  }
  assert.ok(logged.length > 0 && logged.every((l) => !l.includes(FAKE_TOKEN)));
  handler = () => new Response(null, { status: 204 });
  await svc.requestRelease({});
});

test("status mapping: not_found, queued, building", async () => {
  assert.equal((await svc.getStatus()).state, "not_found");
  await svc.requestRelease({});

  handler = () => json({ workflow_runs: [] });
  assert.equal((await svc.getStatus()).state, "not_found");

  handler = () => json({ workflow_runs: [run({ status: "queued" })] });
  assert.equal((await svc.getStatus()).state, "queued");

  handler = () => json(run({ status: "in_progress" }));
  const building = await svc.getStatus();
  assert.equal(building.state, "building");
  assert.equal(building.url, "https://github.com/owner/repo/actions/runs/7");
});

test("status mapping: completed non-success is failed; older runs ignored", async () => {
  await svc.requestRelease({});
  handler = () =>
    json({
      workflow_runs: [
        run({ id: 9, status: "completed", conclusion: "cancelled" }),
        run({ id: 3, status: "completed", conclusion: "success", created_at: new Date(Date.now() - 3600000).toISOString() })
      ]
    });
  await quiet(async () => assert.equal((await svc.getStatus()).state, "failed"));
});

test("status: only older runs means not_found", async () => {
  await svc.requestRelease({});
  handler = () =>
    json({ workflow_runs: [run({ status: "completed", conclusion: "success", created_at: new Date(Date.now() - 3600000).toISOString() })] });
  assert.equal((await svc.getStatus()).state, "not_found");
});

async function withServer(fn) {
  const app = express();
  app.use(express.json());
  app.use("/api/play-release", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/play-release`;
  try {
    await fn(base);
  } finally {
    await new Promise((r) => server.close(r));
  }
}
const auth = (userId) => ({
  Authorization: `Bearer ${jwt.sign({ userId }, "test-secret")}`,
  "Content-Type": "application/json"
});

test("routes: eligibility open to any user; admin endpoints 403 otherwise", async () => {
  await withServer(async (base) => {
    assert.equal((await realFetch(`${base}/eligibility`)).status, 401);
    const yes = await realFetch(`${base}/eligibility`, { headers: auth("u1") });
    assert.deepEqual(await yes.json(), { ok: true, allowed: true });
    const no = await realFetch(`${base}/eligibility`, { headers: auth("zzz") });
    assert.equal(no.status, 200);
    assert.equal((await no.json()).allowed, false);

    assert.equal((await realFetch(`${base}/request`, { method: "POST", headers: auth("zzz"), body: "{}" })).status, 403);
    assert.equal((await realFetch(`${base}/status`, { headers: auth("zzz") })).status, 403);
    assert.equal(calls.length, 0);

    process.env.PLAY_RELEASE_ALLOWED_USER_IDS = "";
    assert.equal((await realFetch(`${base}/request`, { method: "POST", headers: auth("u1"), body: "{}" })).status, 403);
  });
});

test("routes: admin request ok, bad fraction 400, repeat 429, unconfigured 503", async () => {
  await withServer(async (base) => {
    const post = (body) => realFetch(`${base}/request`, { method: "POST", headers: auth("u1"), body: JSON.stringify(body) });
    assert.equal((await post({ userFraction: "0.3" })).status, 400);
    assert.equal((await post({ userFraction: "0.1" })).status, 200);
    assert.equal((await post({ userFraction: "0.1" })).status, 429);

    delete process.env.GITHUB_TOKEN;
    const st = await realFetch(`${base}/status`, { headers: auth("u1") });
    assert.equal(st.status, 503);
    assert.equal((await st.json()).message, "Play release not configured");
  });
});
