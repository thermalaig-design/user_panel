import { supabase } from "../config/supabaseClient.js";

// Business error codes the login_to_userpanel RPC can return inside a
// success:false payload (not a Supabase/Postgres error) -> HTTP status + a
// safe message to hand back to the frontend.
const RPC_ERROR_STATUS = {
  IDENTIFIER_REQUIRED: 400,
  INVALID_MOBILE: 400,
  INVALID_MEMBER_ID: 400,
  USER_NOT_REGISTERED: 404,
  DUPLICATE_IDENTITY: 409,
  NO_ACTIVE_TRUST: 403,
  INVALID_TRUST_MEMBERSHIP: 403,
  DUPLICATE_TRUST_MEMBERSHIP: 409,
  INVALID_LOGIN_METHOD: 400,
  INVALID_CREDENTIALS: 401
};

const RPC_ERROR_MESSAGE = {
  IDENTIFIER_REQUIRED: "Email or mobile number is required.",
  INVALID_MOBILE: "The mobile number is not valid.",
  INVALID_MEMBER_ID: "Automatic login could not identify your account. Please login normally.",
  USER_NOT_REGISTERED: "User not found. Please contact your trust administrator.",
  DUPLICATE_IDENTITY: "This email/mobile is linked to more than one account. Please contact support.",
  NO_ACTIVE_TRUST: "No active trust is linked to this account.",
  INVALID_TRUST_MEMBERSHIP: "You do not have access to the selected trust.",
  DUPLICATE_TRUST_MEMBERSHIP: "Duplicate trust membership found. Please contact support.",
  INVALID_LOGIN_METHOD: "Invalid login method.",
  INVALID_CREDENTIALS: "Invalid email/mobile or secret code"
};

export class LoginRpcBusinessError extends Error {
  constructor(errorCode, rawMessage) {
    const status = RPC_ERROR_STATUS[errorCode] || 400;
    const message = RPC_ERROR_MESSAGE[errorCode] || rawMessage || "Login failed. Please try again.";
    super(message);
    this.name = "LoginRpcBusinessError";
    this.errorCode = errorCode || "LOGIN_FAILED";
    this.statusCode = status;
  }
}

// Thin, reusable wrapper around the login_to_userpanel RPC. It resolves the
// registered user, the Trust membership, permissions, and (when a single
// Trust can be auto-selected) creates the user_session login row.
//
// Callers MUST only invoke this after OTP/secret-code verification has
// already succeeded — the RPC itself is not proof of authentication.
//
// secretCode is only for loginMethod "secret_code" (the RPC re-validates it).
// OTP logins are already verified upstream, so they pass no secretCode and
// p_secret_code is sent as null.
export async function callLoginToUserpanel({ identifier, secretCode = null, trustId = null, loginMethod, metadata = {} }) {
  const cleanIdentifier = String(identifier || "").trim();
  const cleanSecretCode = secretCode === null || secretCode === undefined ? "" : String(secretCode).trim();

  const { data, error } = await supabase.rpc("login_to_userpanel", {
    p_identifier: cleanIdentifier,
    p_secret_code: cleanSecretCode || null,
    p_trust_id: trustId || null,
    p_login_method: loginMethod,
    p_metadata: metadata || {}
  });

  if (error) {
    console.error("[auth][login_to_userpanel] rpc error:", error.message);
    throw new Error(error.message || "Login could not be completed. Please try again.");
  }

  if (!data || data.success !== true) {
    const errorCode = data?.error_code || null;
    throw new LoginRpcBusinessError(errorCode, data?.error);
  }

  return data;
}
