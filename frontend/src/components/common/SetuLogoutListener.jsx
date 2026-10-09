import { useEffect } from "react";
import { logoutSession } from "../../services/authService";
import { clearAuthSession } from "../../utils/authStorage";

// Exact SETU origin(s), comma-separated, e.g.
// VITE_SETU_APP_ORIGIN=https://app.example.com,https://test.example.com
// Local dev origins are only allowed in dev builds.
function getAllowedOrigins() {
  const origins = String(import.meta.env.VITE_SETU_APP_ORIGIN || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (import.meta.env.DEV) {
    origins.push("http://localhost:3000", "http://localhost:5173", "http://localhost:8081");
  }
  return origins;
}

const LOGOUT_REQUEST_TIMEOUT_MS = 1500;

// Receives USER_PANEL_LOGOUT from the SETU Member App (parent of the iframe)
// and hard-resets the session regardless of the current route.
export default function SetuLogoutListener() {
  useEffect(() => {
    const allowedOrigins = getAllowedOrigins();
    let handling = false;

    const handleMessage = async (event) => {
      if (!allowedOrigins.includes(event.origin)) return;
      if (event.data?.type !== "USER_PANEL_LOGOUT") return;
      if (handling) return;
      handling = true;

      // Best-effort server logout; local cleanup never depends on it.
      try {
        await Promise.race([
          logoutSession(),
          new Promise((resolve) => setTimeout(resolve, LOGOUT_REQUEST_TIMEOUT_MS))
        ]);
      } catch {
        // ignore
      }

      clearAuthSession();
      window.location.replace("/auth/login");
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return null;
}
