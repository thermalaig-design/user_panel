import { clearAllModuleCache } from "./moduleCache";
import { clearAllCachedQueries } from "./responseCache";

export const AUTH_SESSION_KEYS = [
  "sessionToken",
  "loginIdentifier",
  "userId",
  "userRegId",
  "trustId",
  "trustName",
  "sessionId",
  "sessionExpiresAt",
  "userEmail",
  "selectedTrust",
  "userTrusts",
  "isDeveloperLogin",
  "postLoginLandingPath"
];

// Full auth reset: every persisted identity/session key plus the per-user
// query/module caches, so a later login can never see the previous user's data.
// Unrelated preferences (theme, drafts, etc.) are intentionally left alone.
export function clearAuthSession() {
  AUTH_SESSION_KEYS.forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // storage unavailable
    }
  });
  clearAllCachedQueries();
  clearAllModuleCache();
}
