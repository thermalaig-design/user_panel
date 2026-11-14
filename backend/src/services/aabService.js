import crypto from "crypto";
import AdmZip from "adm-zip";
import { viewTrustPanelDetails } from "./trustService.js";

const WORKFLOW_FILE = "build-aab.yml";
const MAX_BUILDS_PER_HOUR = 3;
const MAX_CONCURRENT = 3;
const BUILD_TIMEOUT_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const JOB_RETENTION_MS = 3 * HOUR_MS;

// jobId -> { jobId, trustId, slug, createdAt, state, runId }
const jobs = new Map();
// trustId -> [timestamps of dispatches]
const buildHistory = new Map();

export class AabError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function config() {
  return {
    token: String(process.env.GITHUB_TOKEN || "").trim(),
    repo: String(process.env.AAB_GITHUB_REPO || "").trim(),
    ref: String(process.env.AAB_GITHUB_REF || "develop").trim(),
    prefix: String(process.env.AAB_PACKAGE_PREFIX || "app.setu").trim()
  };
}

export function isAabConfigured() {
  const { token, repo } = config();
  return Boolean(token && repo);
}

function ghHeaders() {
  return {
    Authorization: `Bearer ${config().token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "user-panel-aab"
  };
}

async function gh(path, options = {}) {
  const { repo } = config();
  return fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...options,
    headers: { ...ghHeaders(), ...(options.headers || {}) }
  });
}

function extractSlug(webAppUrl) {
  const raw = String(webAppUrl || "").trim();
  const match = raw.match(/^https?:\/\/(?:www\.)?teiltd\.in\/app\/([^/?#]+)\/?(?:[?#].*)?$/i);
  const slug = match ? match[1].toLowerCase() : "";
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    throw new AabError(400, "Pehle apna web app link set karo");
  }
  return slug;
}

function buildPackageId(slug) {
  const { prefix } = config();
  let part = slug.replace(/-/g, "").replace(/[^a-z0-9]/g, "");
  if (/^[0-9]/.test(part)) part = `t${part}`;
  return `${prefix}.${part}`;
}

function pruneState() {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (now - job.createdAt > JOB_RETENTION_MS) jobs.delete(id);
  }
  for (const [trustId, list] of buildHistory) {
    const recent = list.filter((t) => now - t < HOUR_MS);
    if (recent.length) buildHistory.set(trustId, recent);
    else buildHistory.delete(trustId);
  }
}

function isActive(job) {
  return !job.state && Date.now() - job.createdAt < BUILD_TIMEOUT_MS;
}

export async function requestBuild({ trustId }) {
  pruneState();
  const cleanTrustId = String(trustId || "").trim();

  const running = [...jobs.values()].find((j) => j.trustId === cleanTrustId && isActive(j));
  if (running) return { jobId: running.jobId, slug: running.slug, status: "building" };

  let trust;
  try {
    trust = await viewTrustPanelDetails(cleanTrustId);
  } catch (error) {
    console.error("[aab] trust lookup failed:", error.message);
    throw new AabError(404, "Trust nahi mila");
  }
  const slug = extractSlug(trust?.web_app_url);
  const packageId = buildPackageId(slug);

  const history = buildHistory.get(cleanTrustId) || [];
  if (history.length >= MAX_BUILDS_PER_HOUR) {
    throw new AabError(429, "Ek ghante me sirf 3 builds ho sakte hain. Thodi der baad dobara try karo.");
  }
  if ([...jobs.values()].filter(isActive).length >= MAX_CONCURRENT) {
    throw new AabError(429, "Abhi bahut saare builds chal rahe hain. Kuch der baad try karo.");
  }

  const jobId = crypto.randomBytes(8).toString("hex");
  const { ref } = config();
  const res = await gh(`/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref, inputs: { slug, package_id: packageId, job_id: jobId } })
  });
  if (!res.ok) {
    console.error(`[aab] dispatch failed: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
    throw new AabError(502, "Build start nahi ho paya. Thodi der baad try karo.");
  }

  jobs.set(jobId, { jobId, trustId: cleanTrustId, slug, createdAt: Date.now(), state: null, runId: null });
  buildHistory.set(cleanTrustId, [...history, Date.now()]);
  return { jobId, slug, status: "building" };
}

function getOwnedJob(jobId, trustId) {
  const job = jobs.get(String(jobId || ""));
  if (!job || job.trustId !== String(trustId || "").trim()) {
    throw new AabError(404, "Build nahi mila. Dobara build karo.");
  }
  return job;
}

async function findRun(job) {
  if (job.runId) {
    const res = await gh(`/actions/runs/${job.runId}`);
    if (!res.ok) throw new Error(`run fetch ${res.status}`);
    return res.json();
  }
  const { ref } = config();
  const res = await gh(
    `/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&branch=${encodeURIComponent(ref)}&per_page=30`
  );
  if (!res.ok) throw new Error(`runs list ${res.status}`);
  const data = await res.json();
  const run = (data.workflow_runs || []).find((r) => r.display_title === `aab-${job.jobId}`);
  if (run) job.runId = run.id;
  return run || null;
}

export async function getStatus(jobId, trustId) {
  const job = getOwnedJob(jobId, trustId);
  if (job.state === "ready" || job.state === "failed") return { status: job.state, slug: job.slug };

  let run = null;
  try {
    run = await findRun(job);
  } catch (error) {
    console.error("[aab] status check error:", error.message);
  }

  if (!run) {
    if (Date.now() - job.createdAt > BUILD_TIMEOUT_MS) {
      job.state = "failed";
      console.error(`[aab] job ${job.jobId}: run never appeared`);
      return { status: "failed", slug: job.slug, message: "Build fail ho gaya. Dobara try karo." };
    }
    return { status: "building", slug: job.slug };
  }

  if (run.status !== "completed") {
    if (Date.now() - job.createdAt > BUILD_TIMEOUT_MS) {
      job.state = "failed";
      console.error(`[aab] job ${job.jobId}: timed out, ${run.html_url}`);
      return { status: "failed", slug: job.slug, message: "Build fail ho gaya. Dobara try karo." };
    }
    return { status: "building", slug: job.slug };
  }

  if (run.conclusion === "success") {
    job.state = "ready";
    return { status: "ready", slug: job.slug };
  }
  job.state = "failed";
  console.error(`[aab] job ${job.jobId} ${run.conclusion}: ${run.html_url}`);
  return { status: "failed", slug: job.slug, message: "Build fail ho gaya. Dobara try karo." };
}

export async function streamDownload(jobId, trustId, res) {
  const job = getOwnedJob(jobId, trustId);
  if (job.state !== "ready") {
    const status = await getStatus(jobId, trustId);
    if (status.status !== "ready") throw new AabError(409, "AAB abhi ready nahi hai.");
  }

  const listRes = await gh(`/actions/runs/${job.runId}/artifacts`);
  if (!listRes.ok) throw new AabError(502, "AAB download nahi ho paya.");
  const list = await listRes.json();
  const artifact = (list.artifacts || []).find((a) => a.name === `aab-${job.jobId}`);
  if (!artifact || artifact.expired) throw new AabError(410, "AAB expire ho gaya. Dobara build karo.");

  // GitHub answers 302 to a pre-signed URL; follow it ourselves so the token never leaves api.github.com.
  const zipRes = await gh(`/actions/artifacts/${artifact.id}/zip`, { redirect: "manual" });
  let buffer;
  if (zipRes.status >= 300 && zipRes.status < 400 && zipRes.headers.get("location")) {
    const fileRes = await fetch(zipRes.headers.get("location"));
    if (!fileRes.ok) throw new AabError(502, "AAB download nahi ho paya.");
    buffer = Buffer.from(await fileRes.arrayBuffer());
  } else if (zipRes.status === 410) {
    throw new AabError(410, "AAB expire ho gaya. Dobara build karo.");
  } else if (zipRes.ok) {
    buffer = Buffer.from(await zipRes.arrayBuffer());
  } else {
    console.error(`[aab] artifact zip failed: ${zipRes.status}`);
    throw new AabError(502, "AAB download nahi ho paya.");
  }

  const zip = new AdmZip(buffer);
  const entry = zip.getEntries().find((e) => !e.isDirectory && e.entryName.split("/").pop() === "app-release-bundle.aab");
  if (!entry) {
    console.error(`[aab] job ${job.jobId}: app-release-bundle.aab missing in artifact`);
    throw new AabError(502, "AAB file nahi mili. Dobara build karo.");
  }
  const aab = entry.getData();

  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${job.slug}.aab"`);
  res.setHeader("Content-Length", String(aab.length));
  res.end(aab);
}
