import { api, API_BASE } from "../lib/apiClient";
import { getAuthToken } from "./authHeaders";
import {
  MANIFEST_VERSION,
  PAGE_TRACKING_MANIFEST,
  PAGE_TRACKING_PLATFORM,
} from "../config/pageTrackingManifest";

const ROUTE_MAP_STORAGE_KEY = "pageTrackingRouteMap";
const ACTIVITY_QUEUE_STORAGE_KEY = "pageTrackingQueue";
const MAX_QUEUE_SIZE = 200;

// Module-level so ensureRoutesRegistered() only ever runs once per tab even
// if multiple components call it (StrictMode double-invokes effects too).
let routeRegistrationPromise = null;
let activityQueue = loadQueue();

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    const trust = raw ? JSON.parse(raw) : null;
    return String(trust?.id ?? trust?.trust_id ?? trust?.trustId ?? "").trim();
  } catch {
    return "";
  }
}

// page_activity has three mutually-exclusive actor columns (members_id for
// the Member App, user_reg_id for this User Panel, superuser_id for the Admin
// Panel). This app's authenticated identity is always users_reg.id, which
// postLoginTrustRouting.js persists as "userRegId" at login (matches the
// user_reg_id column the backend's trustAccess.js/authController.js already
// query against) — it is read here as-is, never generated or guessed from
// another table. The RPC runs under a service-role client, so it can't derive
// this from Supabase auth context — it has to be sent explicitly in the payload.
function getUserRegId() {
  if (typeof window === "undefined") return "";
  return String(window.localStorage.getItem("userRegId") || "").trim();
}

function normalizeRoute(pathname) {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

function loadRouteMapCache() {
  try {
    const raw = localStorage.getItem(ROUTE_MAP_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveRouteMapCache(map) {
  try {
    localStorage.setItem(ROUTE_MAP_STORAGE_KEY, JSON.stringify({ version: MANIFEST_VERSION, map }));
  } catch {
    // Best-effort; a failed write just means the next load resyncs.
  }
}

function loadQueue() {
  try {
    const raw = sessionStorage.getItem(ACTIVITY_QUEUE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistQueue() {
  try {
    sessionStorage.setItem(ACTIVITY_QUEUE_STORAGE_KEY, JSON.stringify(activityQueue));
  } catch {
    // Non-fatal; worst case a refresh loses the in-flight queue.
  }
}

// Registers any manifest route the backend doesn't already know about and
// returns the cached route -> page_id map. Safe to call repeatedly; only
// hits the network once per tab session (or when MANIFEST_VERSION changes).
export function ensureRoutesRegistered() {
  if (routeRegistrationPromise) return routeRegistrationPromise;

  const cached = loadRouteMapCache();
  const cachedMap = cached?.version === MANIFEST_VERSION ? cached.map : null;

  // The endpoint requires auth; before login (or after logout) the call would
  // just 401. Not memoized, so registration runs on the first navigation after
  // a token exists.
  if (!getAuthToken()) return Promise.resolve({ ...(cachedMap || {}) });
  const missingFromCache = PAGE_TRACKING_MANIFEST.filter((entry) => !cachedMap?.[entry.route]);

  if (cachedMap && missingFromCache.length === 0) {
    routeRegistrationPromise = Promise.resolve(cachedMap);
    return routeRegistrationPromise;
  }

  routeRegistrationPromise = (async () => {
    const map = { ...(cachedMap || {}) };

    console.log("[page-tracking] route_view request", { is_active: true });
    try {
      const existing = await api.trackPage("route_view", { is_active: true });
      console.log("[page-tracking] route_view response", existing);
      // Double-wrapped: our Express controller returns { success, data } where
      // `data` is the RPC's own { success, data, message } — the real routes
      // array lives at existing.data.data, not existing.data.
      const existingRoutes = Array.isArray(existing?.data?.data) ? existing.data.data : [];
      for (const row of existingRoutes) {
        if (row?.route && row?.id != null) map[row.route] = row.id;
      }
    } catch (err) {
      // If we can't even list routes, fall back to whatever's cached and
      // skip registration this round rather than risk duplicate route_add
      // calls against rows we failed to see.
      console.error("[page-tracking] route_view failed", err);
      return map;
    }

    // Registered in parallel rather than one-by-one: with ~48 manifest routes,
    // a sequential await-per-call loop takes many round trips to finish, and a
    // page reload or dev-server HMR reload mid-loop silently kills whatever
    // hadn't been attempted yet (no error, just fewer rows than expected).
    // Firing them together finishes in roughly one round trip instead.
    const stillMissing = PAGE_TRACKING_MANIFEST.filter((entry) => !map[entry.route]);
    const results = await Promise.allSettled(
      stillMissing.map((entry) => {
        const payload = {
          platform: PAGE_TRACKING_PLATFORM,
          name: entry.name,
          route: entry.route,
          module: entry.module,
        };
        console.log("[page-tracking] route_add request", payload);
        return api.trackPage("route_add", payload).then(
          (result) => ({ entry, payload, result }),
          (err) => {
            throw { entry, payload, err };
          },
        );
      }),
    );

    for (const settled of results) {
      if (settled.status === "fulfilled") {
        const { entry, result } = settled.value;
        console.log("[page-tracking] route_add response", result);
        // Same double-wrap as route_view: the created row is at result.data.data.
        const createdId = result?.data?.data?.id;
        if (createdId != null) map[entry.route] = createdId;
      } else {
        // Leave this one unregistered; it'll be retried next session.
        const { entry, payload, err } = settled.reason;
        console.error("[page-tracking] route_add failed", payload || entry, err);
      }
    }

    console.log("[page-tracking] route map ready", map);
    saveRouteMapCache(map);
    return map;
  })();

  return routeRegistrationPromise;
}

// User Panel activity is always a user_reg_id actor — members_id/superuser_id
// stay explicitly null (mutually exclusive by the DB's CHECK constraint, and
// this app never authenticates as a Member or Superuser identity).
export function queueActivity({ pageId, route, metadata = {} }) {
  const trustId = getSelectedTrustId();
  const userRegId = getUserRegId();

  // Validated before queueing per the authenticated context this app actually
  // has available — a missing id here means the event can never succeed, so
  // it's dropped with a clear reason instead of being queued to fail later.
  console.log("[page-tracking] identity source for queueActivity", {
    page_id_present: pageId != null,
    user_reg_id_present: Boolean(userRegId),
    trust_id_present: Boolean(trustId),
  });
  if (pageId == null) {
    console.warn("[page-tracking] activity not queued: missing page_id");
    return;
  }
  if (!userRegId) {
    console.warn("[page-tracking] activity not queued: missing user_reg_id (not logged in / userRegId not persisted)");
    return;
  }
  if (!trustId) {
    console.warn("[page-tracking] activity not queued: missing trust_id (no trust selected)");
    return;
  }

  const event = {
    page_id: pageId,
    members_id: null,
    user_reg_id: userRegId,
    superuser_id: null,
    trust_id: trustId,
    metadata: { route: route ? normalizeRoute(route) : undefined, source: "navigation", ...metadata },
  };
  activityQueue.push(event);
  console.log("[page-tracking] activity queued", event, `(queue size: ${activityQueue.length})`);

  if (activityQueue.length > MAX_QUEUE_SIZE) {
    activityQueue = activityQueue.slice(activityQueue.length - MAX_QUEUE_SIZE);
  }

  persistQueue();
}

const MAX_FLUSH_RETRIES = 3;
let flushRetryCount = 0;

// Deterministic failures (bad action shape, FK/validation rejection) carry a
// code the backend controller set explicitly — those are never retried, only
// logged and dropped. Anything else (network failure, RPC/server error) is
// treated as transient and retried up to MAX_FLUSH_RETRIES times.
function isTransientFlushError(err) {
  if (err?.isNetworkError) return true;
  return err?.code === "RPC_ERROR" || err?.code === "SERVER_ERROR";
}

export async function flushActivityQueue() {
  if (activityQueue.length === 0 || !getAuthToken()) return;
  const events = activityQueue;
  activityQueue = [];
  persistQueue();

  console.log("[page-tracking] activity_add request", { events });
  try {
    const result = await api.trackPage("activity_add", { events });
    console.log("[page-tracking] activity_add response", result);
    flushRetryCount = 0;

    // Partial batch success: events the RPC itself rejected (bad FK, etc.)
    // live here — logged for visibility, never re-queued, since resending the
    // same payload would fail the same way every time.
    const rejected = result?.data?.data?.errors;
    if (Array.isArray(rejected) && rejected.length > 0) {
      console.error("[page-tracking] activity_add rejected events (not retried)", rejected);
    }
  } catch (err) {
    if (isTransientFlushError(err) && flushRetryCount < MAX_FLUSH_RETRIES) {
      flushRetryCount += 1;
      console.error(
        `[page-tracking] activity_add failed (transient, retry ${flushRetryCount}/${MAX_FLUSH_RETRIES}), re-queued`,
        events,
        err,
      );
      activityQueue = [...events, ...activityQueue];
      persistQueue();
    } else {
      console.error(
        `[page-tracking] activity_add dropped (${flushRetryCount >= MAX_FLUSH_RETRIES ? "retry limit reached" : "deterministic error, not retried"})`,
        events,
        err,
      );
      flushRetryCount = 0;
    }
  }
}

// Best-effort synchronous flush for page unload, where a normal fetch is
// unreliable. Falls back silently if sendBeacon isn't available.
export function flushActivityQueueOnUnload() {
  if (activityQueue.length === 0) return;
  if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return;

  const events = activityQueue;
  const payload = JSON.stringify({ action: "activity_add", payload: { events } });
  const blob = new Blob([payload], { type: "application/json" });
  console.log("[page-tracking] activity_add beacon", { events });
  const sent = navigator.sendBeacon(`${API_BASE}/page-tracking`, blob);
  console.log("[page-tracking] activity_add beacon sent?", sent);
  if (sent) {
    activityQueue = [];
    persistQueue();
  }
}

export function hasQueuedActivity() {
  return activityQueue.length > 0;
}
