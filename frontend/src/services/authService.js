const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

function getSessionToken() {
  if (typeof window === "undefined") return "";
  return String(window.localStorage.getItem("sessionToken") || "").trim();
}

function cleanErrorMessage(message, fallback) {
  const rawMessage = String(message || "").trim();
  const lowerMessage = rawMessage.toLowerCase();

  if (
    lowerMessage.includes("<!doctype html") ||
    lowerMessage.includes("<html") ||
    lowerMessage.includes("522: connection timed out") ||
    lowerMessage.includes("connection timed out")
  ) {
    return "Database connection timed out. Please try again in a few minutes.";
  }

  if (lowerMessage.includes("failed to fetch") || lowerMessage.includes("network")) {
    return "Unable to reach the server. Please check your connection and try again.";
  }

  if (
    lowerMessage.includes("etimedout") ||
    lowerMessage.includes("connection timeout") ||
    (lowerMessage.includes("email server") && lowerMessage.includes("unable to connect"))
  ) {
    return "Email server se connection nahi ho pa raha. Backend SMTP settings check karke phir try karein.";
  }

  return rawMessage || fallback;
}

async function parseResponse(res, fallback) {
  const text = await res.text().catch(() => "");
  let payload = {};

  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { message: text };
  }

  if (!res.ok) {
    throw new Error(cleanErrorMessage(payload.message, fallback));
  }
  return payload;
}

export async function changePassword(email, newPassword) {
  const res = await fetch(`${API_BASE_URL}/auth/change-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, newPassword })
  });

  const payload = await parseResponse(res, "Failed to update password");
  return payload;
}

export async function requestOtp(identifier) {
  const res = await fetch(`${API_BASE_URL}/auth/request-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier })
  });

  const payload = await parseResponse(res, "Failed to continue");
  return payload.data;
}

export async function verifyOtp(email, otp) {
  const res = await fetch(`${API_BASE_URL}/auth/verify-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, otp })
  });

  const payload = await parseResponse(res, "OTP verification failed");
  return payload.data;
}

export async function developerLogin(identifier, developerCode) {
  const res = await fetch(`${API_BASE_URL}/auth/developer-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, developerCode })
  });

  const payload = await parseResponse(res, "Developer login failed");
  return payload.data;
}

export async function selectTrustForLogin(trustId, loginChallenge) {
  const res = await fetch(`${API_BASE_URL}/auth/select-trust`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trustId, loginChallenge })
  });

  const payload = await parseResponse(res, "Trust selection failed");
  return payload.data;
}

export async function loginBypass(token) {
  const res = await fetch(`${API_BASE_URL}/auth/login-bypass`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token })
  });

  const payload = await parseResponse(res, "Automatic login failed");
  return payload.data;
}

export async function selectLoginBypassTrust(trustId, bypassTrustChallenge) {
  const res = await fetch(`${API_BASE_URL}/auth/login-bypass/select-trust`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trustId, bypassTrustChallenge })
  });

  const payload = await parseResponse(res, "Trust selection failed");
  return payload.data;
}

let trustOptionsCache ={ token: "", promise: null };

// Cached per session token so every page mount doesn't refetch; pass
// { fresh: true } when the loginChallenge inside will actually be used.
export async function fetchTrustOptions({ fresh = false } = {}) {
  const token = getSessionToken();
  if (!token) return { trusts: [] };

  if (!fresh && trustOptionsCache.token === token && trustOptionsCache.promise) {
    return trustOptionsCache.promise;
  }

  const promise = fetch(`${API_BASE_URL}/auth/trust-options`, {
    headers: { Authorization: `Bearer ${token}` }
  })
    .then((res) => parseResponse(res, "Failed to load trusts"))
    .then((payload) => payload.data || { trusts: [] });

  trustOptionsCache = { token, promise };
  promise.catch(() => {
    if (trustOptionsCache.promise === promise) trustOptionsCache = { token: "", promise: null };
  });
  return promise;
}

export async function logoutSession() {
  const token = getSessionToken();
  if (!token) return null;

  const res = await fetch(`${API_BASE_URL}/auth/logout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    }
  });

  const payload = await parseResponse(res, "Failed to log out");
  return payload.data;
}

export async function activateTrust(trustId) {
  const token = getSessionToken();
  const res = await fetch(`${API_BASE_URL}/auth/activate-trust`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({ trustId })
  });

  const payload = await parseResponse(res, "Failed to activate trust");
  return payload.data;
}

export async function requestPasswordResetOtp(email) {
  const res = await fetch(`${API_BASE_URL}/auth/request-password-reset-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email })
  });

  const payload = await parseResponse(res, "Failed to send reset OTP");
  return payload.data;
}

export async function verifyPasswordResetOtp(email, otp) {
  const res = await fetch(`${API_BASE_URL}/auth/verify-password-reset-otp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, otp })
  });

  const payload = await parseResponse(res, "Password reset OTP verification failed");
  return payload.data;
}

export async function resetDeveloperSecretCode(email, newSecretCode) {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/reset-developer-secret-code`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, newSecretCode })
    });

    const payload = await parseResponse(res, "Failed to reset secret code");
    return payload;
  } catch (backendErr) {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) {
      throw backendErr;
    }

    const cleanEmail = String(email || "").trim().toLowerCase();
    const usersPatchUrl =
      `${supabaseUrl}/rest/v1/users` +
      `?email=ilike.${encodeURIComponent(cleanEmail)}` +
      `&select=id,email,secret_code`;

    const trustPatchUrl =
      `${supabaseUrl}/rest/v1/Trust` +
      `?support_email=ilike.${encodeURIComponent(cleanEmail)}` +
      `&select=id,support_email,secret_code`;

    const patchSecretCode = async (url) => fetch(url, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: "return=representation"
      },
      body: JSON.stringify({ secret_code: String(newSecretCode) })
    });

    let fallbackRes = await patchSecretCode(usersPatchUrl);
    let fallbackText = await fallbackRes.text().catch(() => "");
    let fallbackPayload = {};

    try {
      fallbackPayload = fallbackText ? JSON.parse(fallbackText) : {};
    } catch {
      fallbackPayload = { message: fallbackText };
    }

    if (fallbackRes.ok && Array.isArray(fallbackPayload) && fallbackPayload.length > 0) {
      return { success: true, data: fallbackPayload[0] };
    }

    fallbackRes = await patchSecretCode(trustPatchUrl);
    fallbackText = await fallbackRes.text().catch(() => "");
    fallbackPayload = {};

    try {
      fallbackPayload = fallbackText ? JSON.parse(fallbackText) : {};
    } catch {
      fallbackPayload = { message: fallbackText };
    }

    if (!fallbackRes.ok) {
      throw new Error(
        cleanErrorMessage(
          fallbackPayload?.message || fallbackPayload?.error_description || fallbackPayload?.hint,
          "Failed to reset secret code"
        )
      );
    }
    if (!Array.isArray(fallbackPayload) || fallbackPayload.length === 0) {
      throw new Error("Email not found in users or Trust table");
    }

    return { success: true, data: fallbackPayload[0] };
  }
}