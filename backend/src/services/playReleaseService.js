const WORKFLOW_FILE = "release-android.yml";
const ALLOWED_FRACTIONS = ["0.1", "0.5", "1.0"];
const DEFAULT_FRACTION = "0.1";
const LOCK_TIMEOUT_MS = 20 * 60 * 1000;
const COOLDOWN_MS = 10 * 60 * 1000;
// GitHub timestamps and our clock can drift slightly, so accept runs a little before our dispatch time.
const RUN_MATCH_SLACK_MS = 15 * 1000;

// In-memory, single-process state (same approach as aabService). A restart clears it.
// release: { dispatchedAt, runId, final } | null
let release = null;
let lastRequestAt = 0;

export class PlayReleaseError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function config() {
  return {
    token: String(process.env.GITHUB_TOKEN || "").trim(),
    repo: String(process.env.AAB_GITHUB_REPO || "").trim(),
    ref: String(process.env.AAB_GITHUB_REF || "develop").trim()
  };
}

export function isPlayReleaseConfigured() {
  const { token, repo } = config();
  return Boolean(token && repo);
}

// Comma separated user ids from env. Empty / missing env means nobody is allowed.
export function isPlayReleaseAdmin(userId) {
  const allowed = String(process.env.PLAY_RELEASE_ALLOWED_USER_IDS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const id = String(userId ?? "").trim();
  if (!id || allowed.length === 0) return false;
  return allowed.includes(id);
}

export function normalizeUserFraction(value) {
  if (value === undefined || value === null || value === "") return DEFAULT_FRACTION;
  const fraction = String(value).trim();
  if (!ALLOWED_FRACTIONS.includes(fraction)) {
    throw new PlayReleaseError(400, "Invalid rollout. Choose 10%, 50% or 100%.");
  }
  return fraction;
}

function ghHeaders() {
  return {
    Authorization: `Bearer ${config().token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "user-panel-play-release"
  };
}

async function gh(path, options = {}) {
  const { repo } = config();
  return fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...options,
    headers: { ...ghHeaders(), ...(options.headers || {}) }
  });
}

function isLocked(now = Date.now()) {
  return Boolean(release && !release.final && now - release.dispatchedAt < LOCK_TIMEOUT_MS);
}

export async function requestRelease({ userFraction } = {}) {
  const fraction = normalizeUserFraction(userFraction);
  const now = Date.now();

  if (isLocked(now)) {
    throw new PlayReleaseError(429, "A Play Store release is already in progress. Please wait for it to finish.");
  }
  if (now - lastRequestAt < COOLDOWN_MS) {
    const minutes = Math.ceil((COOLDOWN_MS - (now - lastRequestAt)) / 60000);
    throw new PlayReleaseError(429, `A release was requested recently. Try again in about ${minutes} minute(s).`);
  }

  // Claim the lock before awaiting so two concurrent requests cannot both dispatch.
  const previous = { release, lastRequestAt };
  const claim = { dispatchedAt: now, runId: null, final: null };
  release = claim;
  lastRequestAt = now;
  const rollback = () => {
    if (release === claim) ({ release, lastRequestAt } = previous);
  };

  const { ref } = config();
  let res;
  try {
    res = await gh(`/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ref,
        inputs: { dry_run: "false", user_fraction: fraction, in_app_update_priority: "0" }
      })
    });
  } catch (error) {
    rollback();
    console.error("[play-release] dispatch network error:", error?.message);
    throw new PlayReleaseError(502, "Could not start the release. Please try again shortly.");
  }

  if (!res.ok) {
    rollback();
    console.error(`[play-release] dispatch failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
    throw new PlayReleaseError(502, "Could not start the release. Please try again shortly.");
  }

  return { status: "queued", userFraction: fraction, dispatchedAt: new Date(now).toISOString() };
}

function mapRun(run) {
  const base = { url: run.html_url || null, createdAt: run.created_at || null };
  if (run.status === "completed") {
    return { ...base, state: run.conclusion === "success" ? "uploaded" : "failed" };
  }
  if (run.status === "in_progress") return { ...base, state: "building" };
  return { ...base, state: "queued" };
}

export async function getStatus() {
  if (!release) return { state: "not_found", url: null, createdAt: null };
  if (release.final) return release.final;

  const current = release;
  let run = null;
  if (current.runId) {
    const res = await gh(`/actions/runs/${current.runId}`);
    if (!res.ok) {
      console.error(`[play-release] run fetch failed: ${res.status}`);
      throw new PlayReleaseError(502, "Could not check release status. Please try again.");
    }
    run = await res.json();
  } else {
    const res = await gh(`/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&per_page=5`);
    if (!res.ok) {
      console.error(`[play-release] runs list failed: ${res.status}`);
      throw new PlayReleaseError(502, "Could not check release status. Please try again.");
    }
    const data = await res.json();
    const threshold = current.dispatchedAt - RUN_MATCH_SLACK_MS;
    // Runs come newest first; take the earliest one that started at/after our dispatch.
    const candidates = (data.workflow_runs || []).filter((r) => Date.parse(r.created_at) >= threshold);
    run = candidates[candidates.length - 1] || null;
    if (run) current.runId = run.id;
  }

  if (!run) return { state: "not_found", url: null, createdAt: null };

  const result = mapRun(run);
  if (result.state === "uploaded" || result.state === "failed") {
    if (result.state === "failed") console.error(`[play-release] run ${run.id} ${run.conclusion}: ${run.html_url}`);
    // Terminal: release the lock (cooldown still applies) and remember the answer.
    current.final = result;
  }
  return result;
}

// Test helper only.
export function _resetForTests() {
  release = null;
  lastRequestAt = 0;
}
