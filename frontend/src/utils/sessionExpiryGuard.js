// Watches every fetch response without touching any of the existing service
// call sites. If a request that carried a session token comes back 401, the
// token is invalid/expired, so the local session is cleared and the user is
// bounced to the login screen. Requests made before a session exists
// (request-otp, verify-otp, developer-login, etc.) never carry an
// Authorization header, so their own 401s (wrong OTP/code) are left for the
// calling page to handle exactly as before — this only reacts to a token
// that was actually sent and rejected.
const LOGIN_ROUTE = "/auth/login";

const SESSION_KEYS = [
  "sessionToken",
  "selectedTrust",
  "trustId",
  "userId",
  "userEmail",
  "loginIdentifier",
  "userTrusts",
  "isDeveloperLogin",
  "postLoginLandingPath"
];

function clearSession() {
  for (const key of SESSION_KEYS) {
    window.localStorage.removeItem(key);
  }
}

function requestHadAuthHeader(input, init) {
  try {
    if (init?.headers) {
      const headers = init.headers instanceof Headers ? init.headers : new Headers(init.headers);
      return Boolean(headers.get("Authorization"));
    }
    if (typeof Request !== "undefined" && input instanceof Request) {
      return Boolean(input.headers.get("Authorization"));
    }
  } catch {
    return false;
  }
  return false;
}

let installed = false;

export function installSessionExpiryGuard() {
  if (installed || typeof window === "undefined" || !window.fetch) return;
  installed = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const response = await originalFetch(input, init);

    if (response.status === 401 && requestHadAuthHeader(input, init)) {
      const alreadyOnLogin = window.location.pathname.startsWith(LOGIN_ROUTE);
      if (!alreadyOnLogin) {
        clearSession();
        window.location.assign(LOGIN_ROUTE);
      }
    }

    return response;
  };
}
