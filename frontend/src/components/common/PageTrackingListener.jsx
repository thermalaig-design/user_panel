import { useEffect, useRef } from "react";
import { matchPath, useLocation } from "react-router-dom";
import { PAGE_TRACKING_MANIFEST } from "../../config/pageTrackingManifest";
import {
  ensureRoutesRegistered,
  flushActivityQueue,
  flushActivityQueueOnUnload,
  hasQueuedActivity,
  queueActivity,
} from "../../services/pageTrackingService";

const FLUSH_INTERVAL_MS = 20000;
// Collapses React 18 StrictMode's deliberate double-invoke of effects on
// mount (same pathname, same tick) into a single queued event, while still
// letting a genuine revisit of the same route later queue again.
const DEDUP_WINDOW_MS = 1500;

function normalizeRoute(pathname) {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

// Exact pathname first; otherwise match dynamic patterns (":param") from the manifest.
function resolvePageId(map, route) {
  if (!map) return null;
  if (map[route] != null) return map[route];
  for (const entry of PAGE_TRACKING_MANIFEST) {
    if (entry.route.includes(":") && map[entry.route] != null && matchPath({ path: entry.route, end: true }, route)) {
      return map[entry.route];
    }
  }
  return null;
}

// Always-mounted, renders nothing. Registers this panel's routes once, then
// queues a batched activity event per navigation instead of calling the
// backend on every route change (flushed periodically / on tab hide / unload).
function PageTrackingListener() {
  const location = useLocation();
  const routeMapRef = useRef(null);
  const lastTrackedRef = useRef({ route: "", at: 0 });

  useEffect(() => {
    let cancelled = false;
    ensureRoutesRegistered().then((map) => {
      if (!cancelled) routeMapRef.current = map;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (hasQueuedActivity()) flushActivityQueue();
    }, FLUSH_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && hasQueuedActivity()) flushActivityQueue();
    };
    const onPageHide = () => flushActivityQueueOnUnload();

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  useEffect(() => {
    const route = normalizeRoute(location.pathname);
    const now = Date.now();
    const last = lastTrackedRef.current;
    if (last.route === route && now - last.at < DEDUP_WINDOW_MS) return;
    lastTrackedRef.current = { route, at: now };

    const map = routeMapRef.current;
    const pageId = resolvePageId(map, route);
    if (pageId != null) {
      queueActivity({ pageId, route });
    } else {
      // Route map may not have resolved yet on the very first navigation;
      // resolve it once and queue late rather than silently dropping the view.
      ensureRoutesRegistered().then((resolvedMap) => {
        routeMapRef.current = resolvedMap;
        const resolvedPageId = resolvePageId(resolvedMap, route);
        if (resolvedPageId != null) queueActivity({ pageId: resolvedPageId, route });
      });
    }
  }, [location.pathname]);

  return null;
}

export default PageTrackingListener;
