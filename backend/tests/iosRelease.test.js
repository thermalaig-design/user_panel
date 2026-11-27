import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "test-secret";
process.env.AAB_GITHUB_REPO = "owner/repo";
process.env.AAB_GITHUB_REF = "develop";

const svc = await import("../src/services/iosReleaseService.js");
const { default: router } = await import("../src/routes/iosReleaseRoutes.js");

const realFetch = globalThis.fetch;
const FAKE_TOKEN = "fake-token-for-tests";
const API = "https://api.github.com/repos/owner/repo";
let calls;
let routes; // exact "METHOD path-after-repo" -> response object or function

beforeEach(() => {
  svc._resetForTests();
  calls = [];
  routes = {};
  process.env.IOS_RELEASE_ALLOWED_USER_IDS = "u1, u2";
  process.env.GITHUB_TOKEN = FAKE_TOKEN;
  process.env.AAB_GITHUB_REF = "develop";
  globalThis.fetch = async (url, options = {}) => {
    const u = String(url);
    if (!u.startsWith("https://api.github.com/")) return realFetch(url, options);
    const method = options.method || "GET";
    calls.push({ method, url: u, options });
    const path = u.slice(API.length).split("?")[0];
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response("unmocked", { status: 500 });
    const out = typeof handler === "function" ? handler(u, options) : handler;
    return out instanceof Response ? out : json(out);
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const ok = (status = 204) => () => new Response(null, { status });

const run = (over = {}) => ({
  id: 7,
  status: "in_progress",
  conclusion: null,
  path: ".github/workflows/release-ios.yml",
  head_branch: "develop",
  created_at: new Date(Date.now() - 3600000).toISOString(),
  html_url: "https://github.com/owner/repo/actions/runs/7",
  ...over
});
const job = (name, status, conclusion = null, id = 1) => ({ id, name, status, conclusion });
const approvalName = "Test 1.7 (106.1) then approve";
const DISPATCH = "POST /actions/workflows/release-ios.yml/dispatches";

function mockRuns(runs, jobsByRun = {}, extra = {}) {
  routes["GET /actions/workflows/release-ios.yml/runs"] = { workflow_runs: runs };
  for (const r of runs) {
    routes[`GET /actions/runs/${r.id}/jobs`] = { jobs: jobsByRun[r.id] || [] };
  }
  Object.assign(routes, extra);
}

async function quiet(fn) {
  const orig = console.error;
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.error = orig;
  }
}

const body = (overrides = {}) => ({
  version: "1.7",
  releaseNotes: "  Bug fixes  ",
  releaseType: "manual",
  phasedRelease: false,
  ...overrides
});
const bad = (status, pattern) => (e) => e.status === status && (!pattern || pattern.test(e.message));
const posts = () => calls.filter((c) => c.method === "POST");

// ---------- allowlist ----------

test("allowlist: allowed, denied, and empty env", () => {
  assert.equal(svc.isIosReleaseAdmin("u1"), true);
  assert.equal(svc.isIosReleaseAdmin(" u2 "), true);
  assert.equal(svc.isIosReleaseAdmin("u3"), false);
  assert.equal(svc.isIosReleaseAdmin(undefined), false);
  process.env.IOS_RELEASE_ALLOWED_USER_IDS = "";
  assert.equal(svc.isIosReleaseAdmin("u1"), false);
  delete process.env.IOS_RELEASE_ALLOWED_USER_IDS;
  assert.equal(svc.isIosReleaseAdmin("u1"), false);
});

// ---------- validation ----------

test("validation: version, notes, releaseType, phasedRelease", () => {
  for (const v of ["", "1", "1.", "1.2.3.4", "v1.7", "1.7-beta", " ", 1.7, null, undefined]) {
    assert.throws(() => svc.normalizeReleaseInput(body({ version: v })), bad(400), `version ${v}`);
  }
  assert.equal(svc.normalizeReleaseInput(body({ version: "1.7.1" })).version, "1.7.1");
  assert.throws(() => svc.normalizeReleaseInput(body({ releaseNotes: "   " })), bad(400));
  assert.throws(() => svc.normalizeReleaseInput(body({ releaseNotes: "x".repeat(4001) })), bad(400));
  assert.throws(() => svc.normalizeReleaseInput(body({ releaseNotes: 5 })), bad(400));
  assert.equal(svc.normalizeReleaseInput(body({ releaseNotes: "x".repeat(4000) })).releaseNotes.length, 4000);
  assert.throws(() => svc.normalizeReleaseInput(body({ releaseType: "instant" })), bad(400));
  assert.throws(() => svc.normalizeReleaseInput(body({ phasedRelease: "true" })), bad(400));
  const defaults = svc.normalizeReleaseInput({ version: "2.0", releaseNotes: "n" });
  assert.deepEqual(defaults, { version: "2.0", releaseNotes: "n", releaseType: "manual", phasedRelease: false });
});

// ---------- request ----------

test("request dispatches the exact body with string inputs", async () => {
  mockRuns([]);
  routes[DISPATCH] = ok();
  await svc.requestRelease(body({ releaseType: "automatic", phasedRelease: true }));
  const dispatch = posts()[0];
  assert.match(dispatch.url, /\/repos\/owner\/repo\/actions\/workflows\/release-ios\.yml\/dispatches$/);
  assert.deepEqual(JSON.parse(dispatch.options.body), {
    ref: "develop",
    inputs: {
      mode: "testflight",
      version: "1.7",
      then_appstore: "true",
      release_notes: "Bug fixes",
      release_type: "automatic",
      phased_release: "true"
    }
  });
  const phasedOff = JSON.parse(posts()[0].options.body).inputs;
  assert.ok(Object.values(phasedOff).every((v) => typeof v === "string"));
});

test("request refuses with 503 when the ref is not develop", async () => {
  process.env.AAB_GITHUB_REF = "staging";
  await assert.rejects(svc.requestRelease(body()), bad(503));
  assert.equal(calls.length, 0);
});

test("request returns 409 for every active run status and does not dispatch", async () => {
  for (const status of ["queued", "in_progress", "waiting", "pending", "requested"]) {
    svc._resetForTests();
    calls = [];
    mockRuns([run({ id: 1, status: "completed", conclusion: "success" }), run({ id: 2, status })]);
    routes[DISPATCH] = ok();
    await assert.rejects(svc.requestRelease(body()), bad(409), status);
    assert.equal(posts().length, 0, status);
  }
});

test("request does not dispatch when the active-run check fails, and rolls back", async () => {
  routes["GET /actions/workflows/release-ios.yml/runs"] = () => new Response("boom", { status: 500 });
  routes[DISPATCH] = ok();
  await quiet(() => assert.rejects(svc.requestRelease(body()), bad(502)));
  assert.equal(posts().length, 0);
  mockRuns([]);
  await svc.requestRelease(body()); // lock and cooldown were rolled back
  assert.equal(posts().length, 1);
});

test("two simultaneous requests dispatch only once", async () => {
  mockRuns([]);
  routes[DISPATCH] = ok();
  const results = await Promise.allSettled([svc.requestRelease(body()), svc.requestRelease(body())]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 429);
  assert.equal(posts().length, 1);
});

test("cooldown blocks a request right after a dispatch", async () => {
  mockRuns([]);
  routes[DISPATCH] = ok();
  await svc.requestRelease(body());
  await assert.rejects(svc.requestRelease(body()), bad(429, /recently/));
});

test("failed dispatch rolls back lock and cooldown, and never leaks the token", async () => {
  mockRuns([]);
  routes[DISPATCH] = () => new Response(`bad ${FAKE_TOKEN}`, { status: 403 });
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(" "));
  try {
    await assert.rejects(svc.requestRelease(body()), (e) => e.status === 502 && !e.message.includes(FAKE_TOKEN));
  } finally {
    console.error = orig;
  }
  assert.ok(logged.length > 0 && logged.every((l) => !l.includes(FAKE_TOKEN)));
  routes[DISPATCH] = ok();
  await svc.requestRelease(body());
});

test("status during cooldown is building until the new run is listed", async () => {
  mockRuns([run({ id: 3, status: "completed", conclusion: "success" })], {
    3: [job("release", "completed", "success"), job(approvalName, "completed", "success"), job("appstore / appstore", "completed", "success")]
  });
  routes[DISPATCH] = ok();
  await svc.requestRelease(body());
  const status = await svc.getStatus();
  assert.equal(status.state, "building");
  assert.equal(status.runId, null);
});

// ---------- status mapping ----------

const REL_OK = job("release", "completed", "success", 11);
const APPROVAL_WAIT = job(approvalName, "waiting", null, 12);
const APPROVAL_OK = job(approvalName, "completed", "success", 12);
const STORE = (status, conclusion = null) => job("appstore / appstore", status, conclusion, 13);

async function statusFor(runs, jobsByRun, extra = {}) {
  svc._resetForTests();
  mockRuns(runs, jobsByRun, extra);
  return svc.getStatus();
}

test("status: idle with no runs and when only test-only runs exist", async () => {
  assert.equal((await statusFor([], {})).state, "idle");
  const testOnly = run({ id: 4, status: "completed", conclusion: "success" });
  const s = await statusFor([testOnly], { 4: [REL_OK, job(approvalName, "completed", "skipped")] });
  assert.equal(s.state, "idle");
});

test("status: building while the release job runs, version still null", async () => {
  const s = await statusFor([run({ id: 5 })], { 5: [job("release", "in_progress")] });
  assert.equal(s.state, "building");
  assert.equal(s.version, null);
  assert.equal(s.buildNumber, null);
  assert.equal(s.runId, 5);
  assert.equal(s.url, "https://github.com/owner/repo/actions/runs/7");
});

test("status: building when approval and App Store jobs are queued behind the build", async () => {
  const s = await statusFor([run({ id: 5 })], {
    5: [job("release", "in_progress"), job(approvalName, "queued"), STORE("queued")]
  });
  assert.equal(s.state, "building");
});

test("status: awaiting_approval carries version and build number", async () => {
  const s = await statusFor([run({ id: 6, status: "waiting" })], { 6: [REL_OK, APPROVAL_WAIT, STORE("queued")] });
  assert.equal(s.state, "awaiting_approval");
  assert.equal(s.version, "1.7");
  assert.equal(s.buildNumber, "106.1");
  assert.equal(s.runId, 6);
});

test("status: a waiting run wins over a newer run", async () => {
  const newer = run({ id: 9, status: "in_progress" });
  const older = run({ id: 6, status: "waiting" });
  const s = await statusFor([newer, older], { 9: [job("release", "in_progress")], 6: [REL_OK, APPROVAL_WAIT] });
  assert.equal(s.state, "awaiting_approval");
  assert.equal(s.runId, 6);
});

test("status: submitting while the App Store job runs or is queued after approval", async () => {
  let s = await statusFor([run({ id: 8 })], { 8: [REL_OK, APPROVAL_OK, STORE("in_progress")] });
  assert.equal(s.state, "submitting");
  s = await statusFor([run({ id: 8 })], { 8: [REL_OK, APPROVAL_OK, STORE("queued")] });
  assert.equal(s.state, "submitting");
});

test("status: submitted", async () => {
  const r = run({ id: 8, status: "completed", conclusion: "success" });
  const s = await statusFor([r], { 8: [REL_OK, APPROVAL_OK, STORE("completed", "success")] });
  assert.equal(s.state, "submitted");
  assert.equal(s.version, "1.7");
});

test("status: a skipped test-only run is passed over for an older real run", async () => {
  const testOnly = run({ id: 10, status: "completed", conclusion: "success" });
  const real = run({ id: 8, status: "completed", conclusion: "success" });
  const s = await statusFor([testOnly, real], {
    10: [REL_OK, job(approvalName, "completed", "skipped")],
    8: [REL_OK, APPROVAL_OK, STORE("completed", "success")]
  });
  assert.equal(s.state, "submitted");
  assert.equal(s.runId, 8);
});

test("status: rejected", async () => {
  const r = run({ id: 8, status: "completed", conclusion: "failure" });
  const s = await statusFor(
    [r],
    { 8: [REL_OK, job(approvalName, "completed", "failure"), STORE("completed", "skipped")] },
    { "GET /actions/runs/8/approvals": [{ state: "rejected" }] }
  );
  assert.equal(s.state, "rejected");
});

test("status: build_failed for failed and cancelled release jobs", async () => {
  for (const conclusion of ["failure", "cancelled"]) {
    const r = run({ id: 8, status: "completed", conclusion });
    const s = await statusFor([r], {
      8: [job("release", "completed", conclusion), job(approvalName, "completed", "skipped")]
    });
    assert.equal(s.state, "build_failed", conclusion);
  }
});

test("status: submit_failed uses annotations, drops exit-code noise, truncates to 500", async () => {
  const r = run({ id: 8, status: "completed", conclusion: "failure" });
  const annotations = [
    { annotation_level: "failure", message: "Process completed with exit code 1." },
    { annotation_level: "warning", message: "just a warning" },
    { annotation_level: "failure", message: "Another version is waiting for review." },
    { annotation_level: "failure", message: "x".repeat(900) }
  ];
  const s = await statusFor(
    [r],
    { 8: [REL_OK, APPROVAL_OK, STORE("completed", "failure")] },
    { "GET /check-runs/13/annotations": annotations, "GET /actions/runs/8/approvals": [{ state: "approved" }] }
  );
  assert.equal(s.state, "submit_failed");
  assert.ok(s.message.startsWith("Another version is waiting for review."));
  assert.ok(!s.message.includes("exit code"));
  assert.ok(!s.message.includes("warning"));
  assert.equal(s.message.length, 500);
});

test("status: submit_failed with a failing annotations call gives an empty message", async () => {
  const r = run({ id: 8, status: "completed", conclusion: "failure" });
  const s = await statusFor(
    [r],
    { 8: [REL_OK, APPROVAL_OK, STORE("completed", "failure")] },
    { "GET /check-runs/13/annotations": () => new Response("no", { status: 500 }), "GET /actions/runs/8/approvals": [] }
  );
  assert.equal(s.state, "submit_failed");
  assert.equal(s.message, "");
});

test("status: any other failed or cancelled run is failed", async () => {
  const r = run({ id: 8, status: "completed", conclusion: "cancelled" });
  const s = await statusFor(
    [r],
    { 8: [REL_OK, job(approvalName, "completed", "cancelled"), STORE("completed", "skipped")] },
    { "GET /actions/runs/8/approvals": [] }
  );
  assert.equal(s.state, "failed");
});

test("status is cached for a few seconds and the cache is cleared after an action", async () => {
  mockRuns([run({ id: 5 })], { 5: [job("release", "in_progress")] });
  await svc.getStatus();
  await svc.getStatus();
  const listCalls = () => calls.filter((c) => c.url.includes("/workflows/release-ios.yml/runs")).length;
  assert.equal(listCalls(), 1);
  await quiet(() => assert.rejects(svc.retryRelease({ runId: 5 }))); // any action clears the cache
  await svc.getStatus();
  assert.equal(listCalls(), 2);
});

test("status request lists the configured branch and workflow_dispatch event", async () => {
  mockRuns([]);
  await svc.getStatus();
  const url = calls[0].url;
  assert.match(url, /event=workflow_dispatch/);
  assert.match(url, /branch=develop/);
  assert.match(url, /per_page=15/);
});

// ---------- approve / reject ----------

function setupApproval({ canApprove = true, runOver = {}, jobs } = {}) {
  routes["GET /actions/runs/21"] = run({ id: 21, status: "waiting", ...runOver });
  routes["GET /actions/runs/21/jobs"] = { jobs: jobs || [REL_OK, APPROVAL_WAIT, STORE("queued")] };
  routes["GET /actions/runs/21/pending_deployments"] = [
    { environment: { id: 555, name: "app-store-approval" }, current_user_can_approve: canApprove }
  ];
  routes["POST /actions/runs/21/pending_deployments"] = () => json([{}]);
}
const input = (over = {}) => ({ runId: 21, buildNumber: "106.1", tested: true, userId: "u1", ...over });

test("approve sends the exact body", async () => {
  setupApproval();
  assert.deepEqual(await svc.approveRelease(input()), { status: "approved" });
  assert.equal(posts().length, 1);
  assert.match(posts()[0].url, /\/actions\/runs\/21\/pending_deployments$/);
  assert.deepEqual(JSON.parse(posts()[0].options.body), {
    environment_ids: [555],
    state: "approved",
    comment: "From User Panel by user u1"
  });
});

test("reject sends the exact body and does not need tested", async () => {
  setupApproval();
  await svc.rejectRelease(input({ tested: undefined }));
  assert.deepEqual(JSON.parse(posts()[0].options.body), {
    environment_ids: [555],
    state: "rejected",
    comment: "From User Panel by user u1"
  });
});

test("approve refuses without tested: true", async () => {
  setupApproval();
  for (const tested of [undefined, false, "true", 1]) {
    await assert.rejects(svc.approveRelease(input({ tested })), bad(400));
  }
  assert.equal(posts().length, 0);
});

test("approve and reject refuse a wrong build number with 409", async () => {
  setupApproval();
  await assert.rejects(svc.approveRelease(input({ buildNumber: "105" })), bad(409));
  await assert.rejects(svc.rejectRelease(input({ buildNumber: "106" })), bad(409));
  assert.equal(posts().length, 0);
});

test("approve refuses a run that is not waiting, with 409", async () => {
  setupApproval({ runOver: { status: "in_progress" } });
  await assert.rejects(svc.approveRelease(input()), bad(409));
  setupApproval({ runOver: { status: "completed", conclusion: "success" } });
  await assert.rejects(svc.approveRelease(input()), bad(409));
  assert.equal(posts().length, 0);
});

test("approve refuses another workflow's run and another branch, with 409", async () => {
  setupApproval({ runOver: { path: ".github/workflows/release-android.yml" } });
  await assert.rejects(svc.approveRelease(input()), bad(409));
  setupApproval({ runOver: { head_branch: "feature/x" } });
  await assert.rejects(svc.approveRelease(input()), bad(409));
  assert.equal(posts().length, 0);
});

test("approve refuses an unknown run with 409", async () => {
  routes["GET /actions/runs/21"] = () => new Response("nope", { status: 404 });
  await quiet(() => assert.rejects(svc.approveRelease(input()), bad(409)));
});

test("approve returns 503 when the token owner cannot approve", async () => {
  setupApproval({ canApprove: false });
  await assert.rejects(svc.approveRelease(input()), bad(503, /required reviewer/));
  routes["GET /actions/runs/21/pending_deployments"] = [
    { environment: { id: 1, name: "other-env" }, current_user_can_approve: true }
  ];
  await assert.rejects(svc.approveRelease(input()), bad(503));
  assert.equal(posts().length, 0);
});

test("approve maps a GitHub 403 to 502 without leaking the token or body", async () => {
  setupApproval();
  routes["POST /actions/runs/21/pending_deployments"] = () => new Response(`secret ${FAKE_TOKEN}`, { status: 403 });
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(" "));
  try {
    await assert.rejects(
      svc.approveRelease(input()),
      (e) => e.status === 502 && /Deployments/.test(e.message) && !e.message.includes(FAKE_TOKEN)
    );
  } finally {
    console.error = orig;
  }
  assert.ok(logged.length > 0);
  assert.ok(logged.every((l) => !l.includes(FAKE_TOKEN) && !l.includes("secret")));
});

test("approve validates runId and buildNumber", async () => {
  setupApproval();
  await assert.rejects(svc.approveRelease(input({ runId: "abc" })), bad(400));
  await assert.rejects(svc.approveRelease(input({ runId: "" })), bad(400));
  await assert.rejects(svc.approveRelease(input({ buildNumber: "" })), bad(400));
  assert.equal(calls.length, 0);
});

// ---------- retry ----------

function setupRetry({ runOver = {}, jobs } = {}) {
  routes["GET /actions/runs/31"] = run({ id: 31, status: "completed", conclusion: "failure", ...runOver });
  routes["GET /actions/runs/31/jobs"] = { jobs: jobs || [REL_OK, APPROVAL_OK, STORE("completed", "failure")] };
  routes["POST /actions/runs/31/rerun-failed-jobs"] = ok(201);
}

test("retry reruns failed jobs after an App Store job failure", async () => {
  setupRetry();
  assert.deepEqual(await svc.retryRelease({ runId: 31 }), { status: "retrying" });
  assert.equal(posts().length, 1);
  assert.match(posts()[0].url, /\/actions\/runs\/31\/rerun-failed-jobs$/);
});

test("retry refuses a build failure, a successful submit, another workflow, another branch and a running run", async () => {
  setupRetry({
    jobs: [job("release", "completed", "failure"), job(approvalName, "completed", "skipped"), STORE("completed", "skipped")]
  });
  await assert.rejects(svc.retryRelease({ runId: 31 }), bad(409));
  setupRetry({ jobs: [REL_OK, APPROVAL_OK, STORE("completed", "success")] });
  await assert.rejects(svc.retryRelease({ runId: 31 }), bad(409));
  setupRetry({ runOver: { path: ".github/workflows/release-android.yml" } });
  await assert.rejects(svc.retryRelease({ runId: 31 }), bad(409));
  setupRetry({ runOver: { head_branch: "other" } });
  await assert.rejects(svc.retryRelease({ runId: 31 }), bad(409));
  setupRetry({ runOver: { status: "in_progress", conclusion: null } });
  await assert.rejects(svc.retryRelease({ runId: 31 }), bad(409));
  assert.equal(posts().length, 0);
  await assert.rejects(svc.retryRelease({ runId: "x" }), bad(400));
});

// ---------- routes ----------

async function withServer(fn) {
  const app = express();
  app.use(express.json());
  app.use("/api/ios-release", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/ios-release`;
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

test("routes: eligibility open to any user; every other route 403 for others", async () => {
  await withServer(async (base) => {
    assert.equal((await realFetch(`${base}/eligibility`)).status, 401);
    assert.deepEqual(await (await realFetch(`${base}/eligibility`, { headers: auth("u1") })).json(), {
      ok: true,
      allowed: true
    });
    const no = await realFetch(`${base}/eligibility`, { headers: auth("zzz") });
    assert.equal(no.status, 200);
    assert.equal((await no.json()).allowed, false);

    for (const [method, path] of [
      ["GET", "status"],
      ["POST", "request"],
      ["POST", "approve"],
      ["POST", "reject"],
      ["POST", "retry"]
    ]) {
      const res = await realFetch(`${base}/${path}`, {
        method,
        headers: auth("zzz"),
        body: method === "POST" ? "{}" : undefined
      });
      assert.equal(res.status, 403, path);
    }
    assert.equal(calls.length, 0);

    process.env.IOS_RELEASE_ALLOWED_USER_IDS = "";
    assert.equal((await realFetch(`${base}/status`, { headers: auth("u1") })).status, 403);
  });
});

test("routes: bad input 400, repeat 429, GitHub error 502 and unconfigured 503 never expose the token", async () => {
  await withServer(async (base) => {
    const post = (path, payload) =>
      realFetch(`${base}/${path}`, { method: "POST", headers: auth("u1"), body: JSON.stringify(payload) });

    assert.equal((await post("request", { version: "nope", releaseNotes: "n" })).status, 400);

    mockRuns([]);
    routes[DISPATCH] = ok();
    assert.equal((await post("request", { version: "1.7", releaseNotes: "n" })).status, 200);
    assert.equal((await post("request", { version: "1.8", releaseNotes: "n" })).status, 429);

    routes["GET /actions/workflows/release-ios.yml/runs"] = () => new Response(`err ${FAKE_TOKEN}`, { status: 500 });
    svc._resetForTests();
    const failing = await quiet(() => realFetch(`${base}/status`, { headers: auth("u1") }));
    assert.equal(failing.status, 502);
    assert.ok(!(await failing.text()).includes(FAKE_TOKEN));

    delete process.env.GITHUB_TOKEN;
    const st = await realFetch(`${base}/status`, { headers: auth("u1") });
    assert.equal(st.status, 503);
    assert.equal((await st.json()).message, "iOS release not configured");
  });
});
