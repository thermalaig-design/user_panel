import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { fetchMyPermissions } from "../services/permissionsService";

function getUserId() {
  return String(localStorage.getItem("userId") || "").trim();
}

const PermissionsContext = createContext({ permissions: {}, loading: true });

// user_roles rows are keyed to a trust-specific users.id (see SelectTrustPage's
// handleTrustSelect), and localStorage.userId is overwritten with that id on
// trust switch — so this needs to (re)fetch whenever it changes, not just on
// login. Route changes are used as the trigger since there's no login/trust-
// switch event to hook into; the lastUserIdRef guard keeps this a no-op on
// every other navigation once permissions for the current id are loaded.
export function PermissionsProvider({ children }) {
  const location = useLocation();
  const [state, setState] = useState({ permissions: {}, loading: true });
  const lastUserIdRef = useRef(null);

  useEffect(() => {
    const userId = getUserId();

    if (!userId) {
      lastUserIdRef.current = null;
      setState({ permissions: {}, loading: false });
      return;
    }

    if (lastUserIdRef.current === userId) return;
    lastUserIdRef.current = userId;

    // Guard against a stale result by re-checking the ref (not a closure flag)
    // when the fetch resolves — StrictMode's mount/cleanup/remount cycle in dev
    // would otherwise mark this very fetch's own result as stale before it
    // lands, since lastUserIdRef is what stops the remount from double-fetching.
    setState((prev) => ({ ...prev, loading: true }));
    fetchMyPermissions()
      .then((permissions) => {
        if (lastUserIdRef.current === userId) setState({ permissions, loading: false });
      })
      .catch(() => {
        if (lastUserIdRef.current === userId) setState({ permissions: {}, loading: false });
      });
  }, [location.pathname]);

  return <PermissionsContext.Provider value={state}>{children}</PermissionsContext.Provider>;
}

export function usePermissions() {
  return useContext(PermissionsContext);
}

// Fail-open (undefined/loading treated as viewable) matches the backend's own
// "no user_roles rows configured yet" default, so a module isn't blocked while
// permissions are still in flight or before it's known to the map at all.
export function canViewModule(permissions, moduleId) {
  const entry = permissions?.[moduleId];
  return !entry || entry.can_view !== false;
}
