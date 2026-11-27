const WORKFLOW_FILE = "release-ios.yml";
const APPROVAL_ENVIRONMENT = "app-store-approval";
const REQUIRED_REF = "develop"; // the iOS workflow only runs from develop
const COOLDOWN_MS = 2 * 60 * 1000;
const STATUS_CACHE_MS = 8 * 1000;
const RUN_MATCH_SLACK_MS = 15 * 1000;
const MAX_MESSAGE_LENGTH = 500;
const ACTIVE_RUN_STATUSES = ["queued", "in_progress", "waiting", "pending", "requested"];
const VERSION_PATTERN = /^\d+(\.\d+){1,2}$/;
const APPROVAL_JOB_PATTERN = /^Test\s+(\S+)\s+\(([^)]+)\)\s+then approve/i;

// Approval can take days and the server restarts on deploy, so the release state itself is always read
// from GitHub. Only the short-lived guards below live in memory.
let dispatching = false;
let lastDispatchAt = 0;
let statusCache = null; // { at, promise }
const decisionsInFlight = new Set();

export class IosReleaseError extends Error {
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

export function isIosReleaseConfigured() {
  const { token, repo } = config();
  return Boolean(token && repo);
}

// Comma separated user ids from env. Empty / missing env means nobody is allowed.
export function isIosReleaseAdmin(userId) {
  const allowed = String(process.env.IOS_RELEASE_ALLOWED_USER_IDS || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const id = String(userId ?? "").trim();
  if (!id || allowed.length === 0) return false;
  return allowed.includes(id);
}

function ghHeaders() {
  return {
    Authorization: `Bearer ${config().token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "user-panel-ios-release"
  };
}

async function gh(path, options = {}) {
  const { repo } = config();
  return fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...options,
    headers: { ...ghHeaders(), ...(options.headers || {}) }
  });
}

// Logs only the HTTP status, never GitHub's response body or any header.
function logFailure(label, status) {
  console.error(`[ios-release] ${label} failed: ${status}`);
}

async function ghJson(path, label, { failure = 502, message = "Could not check iOS release status. Please try again." } = {}) {
  let res;
  try {
    res = await gh(path);
  } catch {
    logFailure(label, "network error");
    throw new IosReleaseError(failure, message);
  }
  if (!res.ok) {
    logFailure(label, res.status);
    const error = new IosReleaseError(failure, message);
    error.githubStatus = res.status;
    throw error;
  }
  return res.json().catch(() => ({}));
}

function clearStatusCache() {
  statusCache = null;
}

// ---------- input validation ----------

export function normalizeReleaseInput(body = {}) {
  const version = typeof body.version === "string" ? body.version.trim() : "";
  if (!VERSION_PATTERN.test(version)) {
    throw new IosReleaseError(400, "Enter a valid version such as 1.7 or 1.7.1.");
  }

  const releaseNotes = typeof body.releaseNotes === "string" ? body.releaseNotes.trim() : "";
  if (releaseNotes.length < 1 || releaseNotes.length > 4000) {
    throw new IosReleaseError(400, "What's New text must be between 1 and 4000 characters.");
  }

  const releaseType = body.releaseType === undefined || body.releaseType === null || body.releaseType === "" ? "manual" : body.releaseType;
  if (releaseType !== "manual" && releaseType !== "automatic") {
    throw new IosReleaseError(400, "Release type must be manual or automatic.");
  }

  const phasedRelease = body.phasedRelease === undefined || body.phasedRelease === null ? false : body.phasedRelease;
  if (typeof phasedRelease !== "boolean") {
    throw new IosReleaseError(400, "Phased release must be true or false.");
  }

  return { version, releaseNotes, releaseType, phasedRelease };
}

function parseRunId(value) {
  const text = String(value ?? "").trim();
  if (!/^\d{1,18}$/.test(text)) throw new IosReleaseError(400, "A valid runId is required.");
  return text;
}

// ---------- request ----------

export async function requestRelease(body) {
  const input = normalizeReleaseInput(body);
  const { ref } = config();
  if (ref !== REQUIRED_REF) {
    throw new IosReleaseError(503, "iOS release only works when AAB_GITHUB_REF is develop.");
  }

  const now = Date.now();
  if (dispatching) {
    throw new IosReleaseError(429, "An iOS release request is already being sent. Please wait.");
  }
  if (now - lastDispatchAt < COOLDOWN_MS) {
    const seconds = Math.ceil((COOLDOWN_MS - (now - lastDispatchAt)) / 1000);
    throw new IosReleaseError(429, `An iOS release was requested recently. Try again in about ${seconds} second(s).`);
  }

  // Claim the lock before the first await so two clicks cannot both dispatch.
  const previousDispatchAt = lastDispatchAt;
  dispatching = true;
  lastDispatchAt = now;
  const rollback = () => {
    dispatching = false;
    lastDispatchAt = previousDispatchAt;
  };

  try {
    // Never start a second pipeline while one is queued, running, or waiting for approval.
    let list;
    try {
      list = await ghJson(`/actions/workflows/${WORKFLOW_FILE}/runs?per_page=50`, "active run check", {
        message: "Could not check running iOS releases. Please try again shortly."
      });
    } catch (error) {
      rollback();
      throw error;
    }
    const active = (list.workflow_runs || []).some((run) => ACTIVE_RUN_STATUSES.includes(run.status));
    if (active) {
      rollback();
      throw new IosReleaseError(409, "An iOS release is already in progress. Finish or reject it first.");
    }

    let res;
    try {
      res = await gh(`/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref,
          inputs: {
            mode: "testflight",
            version: input.version,
            then_appstore: "true",
            release_notes: input.releaseNotes,
            release_type: input.releaseType,
            phased_release: input.phasedRelease ? "true" : "false"
          }
        })
      });
    } catch {
      rollback();
      logFailure("dispatch", "network error");
      throw new IosReleaseError(502, "Could not start the iOS release. Please try again shortly.");
    }
    if (!res.ok) {
      rollback();
      logFailure("dispatch", res.status);
      throw new IosReleaseError(502, "Could not start the iOS release. Please try again shortly.");
    }
  } finally {
    // Whatever happened, the in-flight flag is released; on success the cooldown (lastDispatchAt) stays.
    dispatching = false;
  }

  clearStatusCache();
  return { status: "queued", version: input.version, dispatchedAt: new Date(now).toISOString() };
}

// ---------- status ----------

function findJobs(jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  const releaseJob = list.find((job) => /^release\b/i.test(job.name || "")) || null;
  const approvalJob = list.find((job) => APPROVAL_JOB_PATTERN.test(job.name || "")) || null;
  const appstoreJob = list.find((job) => /^appstore/i.test(job.name || "")) || null;
  const match = approvalJob ? APPROVAL_JOB_PATTERN.exec(approvalJob.name) : null;
  return {
    releaseJob,
    approvalJob,
    appstoreJob,
    version: match ? match[1] : null,
    buildNumber: match ? match[2].trim() : null
  };
}

const FAILED_CONCLUSIONS = ["failure", "cancelled", "timed_out", "startup_failure", "action_required"];

async function fetchJobs(runId) {
  const data = await ghJson(`/actions/runs/${runId}/jobs?per_page=100`, "jobs fetch");
  return data.jobs || [];
}

async function fetchFailureMessage(job) {
  if (!job?.id) return "";
  try {
    const res = await gh(`/check-runs/${job.id}/annotations`);
    if (!res.ok) return "";
    const annotations = await res.json();
    if (!Array.isArray(annotations)) return "";
    const messages = annotations
      .filter((item) => item.annotation_level === "failure")
      .map((item) => String(item.message || "").trim())
      .filter((text) => text && !/Process completed with exit code/i.test(text));
    return messages.join(" ").slice(0, MAX_MESSAGE_LENGTH);
  } catch {
    return "";
  }
}

async function wasRejected(runId) {
  try {
    const res = await gh(`/actions/runs/${runId}/approvals`);
    if (!res.ok) {
      logFailure("approvals fetch", res.status);
      return false;
    }
    const approvals = await res.json();
    return Array.isArray(approvals) && approvals.some((item) => item.state === "rejected");
  } catch {
    return false;
  }
}

async function describeRun(run, jobs) {
  const info = findJobs(jobs);
  const { releaseJob, approvalJob, appstoreJob } = info;
  const base = {
    runId: run.id,
    url: run.html_url || null,
    version: info.version,
    buildNumber: info.buildNumber,
    message: "",
    createdAt: run.created_at || null
  };

  if (run.status === "waiting") return { ...base, state: "awaiting_approval" };

  const appstoreRunning =
    appstoreJob &&
    (appstoreJob.status === "in_progress" ||
      // A queued App Store job only counts once approval has gone through; before that it just waits on its dependency.
      (["queued", "waiting", "pending"].includes(appstoreJob.status) && approvalJob?.conclusion === "success"));
  if (appstoreRunning) return { ...base, state: "submitting" };
  if (appstoreJob?.conclusion === "success") return { ...base, state: "submitted" };

  if (releaseJob && FAILED_CONCLUSIONS.includes(releaseJob.conclusion)) return { ...base, state: "build_failed" };

  if (run.status === "completed" && releaseJob?.conclusion === "success" && (!appstoreJob?.conclusion || appstoreJob.conclusion === "skipped")) {
    if (await wasRejected(run.id)) return { ...base, state: "rejected" };
  }

  if (appstoreJob && ["failure", "timed_out"].includes(appstoreJob.conclusion)) {
    return { ...base, state: "submit_failed", message: await fetchFailureMessage(appstoreJob) };
  }

  if (run.status !== "completed") return { ...base, state: "building" };
  return { ...base, state: "failed" };
}

async function computeStatus() {
  const { ref } = config();
  const data = await ghJson(
    `/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&branch=${encodeURIComponent(ref)}&per_page=15`,
    "runs list"
  );
  const runs = data.workflow_runs || [];

  let chosen = null;
  let chosenJobs = null;

  const waiting = runs.find((run) => run.status === "waiting");
  if (waiting) {
    chosen = waiting;
    chosenJobs = await fetchJobs(waiting.id);
  } else {
    for (const run of runs) {
      const jobs = await fetchJobs(run.id);
      if (run.status === "completed") {
        const info = findJobs(jobs);
        // A finished build that was never meant to go to the App Store was a test-only run.
        if (info.releaseJob?.conclusion === "success" && info.approvalJob?.conclusion === "skipped") continue;
      }
      chosen = run;
      chosenJobs = jobs;
      break;
    }
  }

  const sinceDispatch = Date.now() - lastDispatchAt;
  const dispatchedRecently = lastDispatchAt > 0 && sinceDispatch < COOLDOWN_MS;
  const staleForDispatch = !chosen || Date.parse(chosen.created_at) < lastDispatchAt - RUN_MATCH_SLACK_MS;
  if (dispatchedRecently && staleForDispatch) {
    // GitHub has not listed the new run yet.
    return { state: "building", runId: null, url: null, version: null, buildNumber: null, message: "", createdAt: null };
  }

  if (!chosen) {
    return { state: "idle", runId: null, url: null, version: null, buildNumber: null, message: "", createdAt: null };
  }
  return describeRun(chosen, chosenJobs);
}

export async function getStatus() {
  const now = Date.now();
  if (statusCache && now - statusCache.at < STATUS_CACHE_MS) return statusCache.promise;
  const entry = { at: now, promise: null };
  entry.promise = computeStatus().catch((error) => {
    if (statusCache === entry) statusCache = null;
    throw error;
  });
  statusCache = entry;
  return entry.promise;
}

// ---------- approve / reject / retry ----------

async function loadRunForAction(runId) {
  const { ref } = config();
  let run;
  try {
    run = await ghJson(`/actions/runs/${runId}`, "run fetch", { message: "Could not check the release run. Please try again." });
  } catch (error) {
    if (error.githubStatus === 404) throw new IosReleaseError(409, "That release run was not found.");
    throw error;
  }
  const path = String(run.path || "").split("@")[0];
  if (path !== `.github/workflows/${WORKFLOW_FILE}`) {
    throw new IosReleaseError(409, "That run is not an iOS release run.");
  }
  if (run.head_branch !== ref) {
    throw new IosReleaseError(409, "That run is not on the configured release branch.");
  }
  return run;
}

async function decide({ runId, buildNumber, tested, userId }, decision) {
  const id = parseRunId(runId);
  const build = String(buildNumber ?? "").trim();
  if (!build) throw new IosReleaseError(400, "buildNumber is required.");
  if (decision === "approved" && tested !== true) {
    throw new IosReleaseError(400, "Confirm that you tested this build on TestFlight first.");
  }

  if (decisionsInFlight.has(id)) {
    throw new IosReleaseError(429, "This release is already being processed. Please wait.");
  }
  decisionsInFlight.add(id);
  try {
    const run = await loadRunForAction(id);
    if (run.status !== "waiting") {
      throw new IosReleaseError(409, "This release is no longer waiting for approval.");
    }

    const info = findJobs(await fetchJobs(id));
    if (!info.buildNumber || info.buildNumber !== build) {
      throw new IosReleaseError(409, "The build waiting for approval is different. Refresh and check the build number.");
    }

    const pending = await ghJson(`/actions/runs/${id}/pending_deployments`, "pending deployments");
    const entry = (Array.isArray(pending) ? pending : []).find(
      (item) => item?.environment?.name === APPROVAL_ENVIRONMENT && item.current_user_can_approve === true
    );
    if (!entry) {
      throw new IosReleaseError(
        503,
        "The GitHub token owner is not a required reviewer for the app-store-approval environment, so the panel cannot approve."
      );
    }

    let res;
    try {
      res = await gh(`/actions/runs/${id}/pending_deployments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          environment_ids: [entry.environment.id],
          state: decision,
          comment: `From User Panel by user ${String(userId ?? "").trim()}`
        })
      });
    } catch {
      logFailure("pending deployments review", "network error");
      throw new IosReleaseError(502, "Could not send your decision to GitHub. Please try again.");
    }
    if (!res.ok) {
      logFailure("pending deployments review", res.status);
      if (res.status === 403) {
        throw new IosReleaseError(502, "GitHub refused the request. This is a setup issue, not an Apple review issue: the GitHub token needs Deployments: Read and write permission.");
      }
      throw new IosReleaseError(502, "Could not send your decision to GitHub. Please try again.");
    }
  } finally {
    decisionsInFlight.delete(id);
    clearStatusCache();
  }
  return { status: decision };
}

export function approveRelease(input) {
  return decide(input, "approved");
}

export function rejectRelease(input) {
  return decide(input, "rejected");
}

export async function retryRelease({ runId } = {}) {
  const id = parseRunId(runId);
  if (decisionsInFlight.has(id)) {
    throw new IosReleaseError(429, "This release is already being processed. Please wait.");
  }
  decisionsInFlight.add(id);
  try {
    const run = await loadRunForAction(id);
    if (run.status !== "completed") {
      throw new IosReleaseError(409, "This run is still in progress.");
    }
    const { appstoreJob } = findJobs(await fetchJobs(id));
    if (!appstoreJob || !["failure", "timed_out"].includes(appstoreJob.conclusion)) {
      throw new IosReleaseError(409, "Only a failed App Store submission can be retried.");
    }

    let res;
    try {
      res = await gh(`/actions/runs/${id}/rerun-failed-jobs`, { method: "POST" });
    } catch {
      logFailure("rerun", "network error");
      throw new IosReleaseError(502, "Could not retry the submission. Please try again.");
    }
    if (!res.ok) {
      logFailure("rerun", res.status);
      if (res.status === 403) {
        throw new IosReleaseError(502, "GitHub refused the retry. The token may lack Actions: Read and write permission.");
      }
      throw new IosReleaseError(502, "Could not retry the submission. Please try again.");
    }
  } finally {
    decisionsInFlight.delete(id);
    clearStatusCache();
  }
  return { status: "retrying" };
}

// Test helper only.
export function _resetForTests() {
  dispatching = false;
  lastDispatchAt = 0;
  statusCache = null;
  decisionsInFlight.clear();
}
