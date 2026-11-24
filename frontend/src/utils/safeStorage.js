const KNOWN_APP_KEYS = [
  "sessionToken",
  "selectedTrust",
  "trustId",
  "userId",
  "userRegId",
  "sessionId",
  "sessionExpiresAt",
  "userEmail",
  "loginIdentifier",
  "userTrusts",
  "isDeveloperLogin",
  "recoveryEmail",
  "recoveryOtpPreview",
  "selected_reg_id"
];

function isQuotaError(err) {
  return (
    err &&
    (err.name === "QuotaExceededError" ||
      err.code === 22 ||
      err.code === 1014 ||
      /quota/i.test(err.message || ""))
  );
}

function clearKnownAppKeys(except) {
  for (const key of KNOWN_APP_KEYS) {
    if (key === except) continue;
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

export function safeSetItem(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (err) {
    if (!isQuotaError(err)) return false;
    clearKnownAppKeys(key);
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}

export function safeGetItem(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeRemoveItem(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
