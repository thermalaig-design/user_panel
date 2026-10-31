import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { fetchModuleFlags } from "../services/moduleFlagsService";

function getSelectedTrustId() {
  try {
    const raw = localStorage.getItem("selectedTrust");
    if (!raw) return "";
    return String(JSON.parse(raw)?.id || "").trim();
  } catch {
    return "";
  }
}

export const MODULE_FLAGS_CHANGED_EVENT = "module-flags-changed";

const ModuleFlagsContext = createContext({ flags: {}, loading: true });

// Trust-level admin on/off switch for a module, independent of any one
// user's permissions — so this is keyed on the selected trust (re-fetches on
// Switch Trust), not on the logged-in user like PermissionsContext.
export function ModuleFlagsProvider({ children }) {
  const location = useLocation();
  const [state, setState] = useState({ flags: {}, loading: true });
  const lastTrustIdRef = useRef(null);

  useEffect(() => {
    const trustId = getSelectedTrustId();

    if (!trustId) {
      lastTrustIdRef.current = null;
      setState({ flags: {}, loading: false });
      return;
    }

    if (lastTrustIdRef.current === trustId) return;
    lastTrustIdRef.current = trustId;

    setState((prev) => ({ ...prev, loading: true }));
    fetchModuleFlags(trustId)
      .then((flags) => {
        if (lastTrustIdRef.current === trustId) setState({ flags, loading: false });
      })
      .catch(() => {
        if (lastTrustIdRef.current === trustId) setState({ flags: {}, loading: false });
      });
  }, [location.pathname]);

  // Features Control dispatches this after a toggle so the new flags apply
  // immediately instead of waiting for a full reload.
  useEffect(() => {
    const refresh = () => {
      const trustId = getSelectedTrustId();
      if (!trustId) return;
      fetchModuleFlags(trustId)
        .then((flags) => {
          if (getSelectedTrustId() === trustId) setState({ flags, loading: false });
        })
        .catch(() => {});
    };
    window.addEventListener(MODULE_FLAGS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(MODULE_FLAGS_CHANGED_EVENT, refresh);
  }, []);

  return <ModuleFlagsContext.Provider value={state}>{children}</ModuleFlagsContext.Provider>;
}

export function useModuleFlags() {
  return useContext(ModuleFlagsContext);
}

// Fail-open (undefined/loading treated as enabled) matches the backend's own
// "no feature_flags row configured yet" default, and the existing tile-grid
// endpoints' `flag ? Boolean(flag.is_enabled) : true` convention.
export function isModuleEnabled(flags, moduleId) {
  const value = flags?.[moduleId];
  return value !== false;
}
