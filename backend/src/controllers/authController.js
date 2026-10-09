import { changePasswordByEmail } from "../services/authService.js";
import { callLoginToUserpanel, LoginRpcBusinessError } from "../services/loginRpcService.js";
import { supabase } from "../config/supabaseClient.js";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";

const TRUSTS_TABLE = process.env.TRUSTS_TABLE || "Trust";
const TRUST_EMAIL_COLUMN = process.env.TRUST_EMAIL_COLUMN || process.env.TRUST_DEVELOPER_EMAIL_COLUMN || "support_email";
const TRUST_SECRET_CODE_COLUMN = process.env.TRUST_SECRET_CODE_COLUMN || "secret_code";
const USERS_TABLE = process.env.USERS_TABLE || "users";
const USERS_EMAIL_COLUMN = process.env.USERS_EMAIL_COLUMN || "email";
const USERS_MOBILE_COLUMN = process.env.USERS_MOBILE_COLUMN || "mobile_no";
const USERS_SECRET_CODE_COLUMN = process.env.USERS_SECRET_CODE_COLUMN || "secret_code";
const OTP_EXPIRY_MINUTES = Number(process.env.OTP_EXPIRY_MINUTES || 10);
const RECOVERY_OTP_TTL_MS = OTP_EXPIRY_MINUTES * 60 * 1000;
const RECOVERY_VERIFIED_TTL_MS = 15 * 60 * 1000;
const LOGIN_OTP_TTL_MS = OTP_EXPIRY_MINUTES * 60 * 1000;
const DEV_SECRET_CODE = String(process.env.DEV_SECRET_CODE || "").trim();
const USERS_REG_TABLE = "users_reg";
const USERS_REG_MOBILE_COLUMN = "mobile";
const USERS_REG_SECRET_CODE_COLUMN = "secret_code";
const JWT_SECRET = String(process.env.JWT_SECRET || "").trim();
const RECOVERY_OTP_DEBUG = String(process.env.RECOVERY_OTP_DEBUG || "").toLowerCase() === "true";
const LOGIN_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const LOGIN_OTP_MAX_ATTEMPTS = 5;
const LOGIN_OTP_LOCK_DURATION_MS = 30 * 60 * 1000;
const TRUST_TABLE_CANDIDATES = [...new Set([TRUSTS_TABLE, "Trust", "trusts", "trust", "mst_trusts"].filter(Boolean))];
const USER_TABLE_CANDIDATES = [...new Set([USERS_TABLE, "users", "Users", "user", "Members", "members"].filter(Boolean))];
const TRUST_EMAIL_COLUMN_CANDIDATES = [
  TRUST_EMAIL_COLUMN,
  process.env.TRUST_DEVELOPER_EMAIL_COLUMN,
  "support_email",
  "email",
  "email_id",
  "developer_email"
].filter(Boolean);
const USER_EMAIL_COLUMN_CANDIDATES = [USERS_EMAIL_COLUMN, "email", "Email", "email_id", "support_email", "developer_email"].filter(Boolean);
const USER_MOBILE_COLUMN_CANDIDATES = [USERS_MOBILE_COLUMN, "mobile_no", "mobile", "Mobile", "phone", "contact_no", "contactnumber1"].filter(Boolean);
const TRUST_MOBILE_COLUMN_CANDIDATES = [process.env.TRUST_MOBILE_COLUMN, "mobile", "developer_mobile", "contact_mobile"].filter(Boolean);
const TRUST_SECRET_COLUMN_CANDIDATES = [TRUST_SECRET_CODE_COLUMN, "secret_code", "developer_secret_code", "developer_code", "secretcode", "code"].filter(Boolean);
const USER_SECRET_COLUMN_CANDIDATES = [USERS_SECRET_CODE_COLUMN, "secret_code", "developer_code", "secretcode", "code"].filter(Boolean);
const TRUST_NAME_COLUMN_CANDIDATES = ["name", "trust_name", "title"];

const recoveryOtpStore = new Map();
const recoveryVerifiedStore = new Map();
const loginOtpStore = new Map();

function getPublicErrorMessage(error, fallback = "Server error. Please try again.") {
  const message = String(error?.message || error || "").trim();
  const lowerMessage = message.toLowerCase();

  if (
    lowerMessage.includes("<!doctype html") ||
    lowerMessage.includes("<html") ||
    lowerMessage.includes("522: connection timed out") ||
    lowerMessage.includes("connection timed out")
  ) {
    return "Database connection timed out. Please try again in a few minutes.";
  }

  if (lowerMessage.includes("failed to fetch") || lowerMessage.includes("network")) {
    return "Unable to reach the database. Please check your connection and try again.";
  }

  if (
    lowerMessage.includes("etimedout") ||
    lowerMessage.includes("connection timeout") ||
    (lowerMessage.includes("smtp") && lowerMessage.includes("timeout"))
  ) {
    return "Unable to connect to the email server right now. Please verify SMTP settings and try again.";
  }

  return message || fallback;
}

function getHttpStatusFromError(error) {
  const status = Number(error?.statusCode || error?.status || 0);
  if (status >= 400 && status < 600) return status;
  return 500;
}

function generateSixDigitOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function getOtpValidityText() {
  return `${OTP_EXPIRY_MINUTES} minute${OTP_EXPIRY_MINUTES === 1 ? "" : "s"}`;
}

function isNotExpired(entry) {
  return Boolean(entry && Number(entry.expiresAt) > Date.now());
}

function isLocked(entry) {
  return Boolean(entry?.lockedUntil && Number(entry.lockedUntil) > Date.now());
}

function getRemainingLockMinutes(entry) {
  const remainingMs = Number(entry?.lockedUntil || 0) - Date.now();
  return Math.max(1, Math.ceil(remainingMs / 60000));
}

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
}

function isMissingColumnError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("column") && message.includes("does not exist");
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeMobile(value) {
  return String(value || "").replace(/[^\d]/g, "").trim();
}

function normalizeIdentifier(value) {
  const raw = String(value || "").trim();
  const digits = normalizeMobile(raw);
  if (digits && digits.length >= 8 && !raw.includes("@")) {
    return digits;
  }
  return raw.toLowerCase();
}

async function checkUserPanelUser(identifier) {
  // Merged RPC in check_user mode: no secret, no trust, creates no session.
  let data;
  try {
    data = await callLoginToUserpanel({ identifier, secretCode: null, trustId: null, loginMethod: "check_user", metadata: {} });
  } catch (error) {
    // "Not registered" is a normal "user not found" answer for /request-otp.
    if (error instanceof LoginRpcBusinessError && error.errorCode === "USER_NOT_REGISTERED") {
      return null;
    }
    throw error;
  }

  if (data.exists === false) {
    return null;
  }

  return {
    id: data.user_reg_id,
    name: data.name || "",
    email: data.email || "",
    mobile: data.mobile || ""
  };
}

const TRUST_SELECTION_CHALLENGE_TTL = "5m";

function signAuthToken(payload) {
  if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

// Final authenticated session JWT, built from the login_to_userpanel RPC
// response. The RPC is the authoritative source for these ids/session data;
// this never generates its own sessionId.
function signSessionTokenFromRpc(rpcData, { identifier, loginMethod }) {
  return signAuthToken({
    userId: rpcData.user_id,
    userRegId: rpcData.user_reg_id,
    trustId: rpcData.trust?.id || null,
    sessionId: rpcData.session?.session_id,
    identifier,
    name: rpcData.name || null,
    authSource: loginMethod === "secret_code" ? "developer" : "user"
  });
}

// Short-lived proof that OTP/secret-code verification already succeeded for
// this identifier, handed to the frontend only when requires_trust_selection
// is true. It carries no userId/trustId/sessionId, so it can never be used
// as a session token even if it leaked (authMiddleware also rejects any
// token that carries a `purpose`).
//
// For secret_code logins the RPC needs the secret again on /select-trust. A JWT
// is only signed (readable), so the secret is never put in it; it is held
// server-side, keyed by the challenge id (cid), and expires with the challenge.
const TRUST_SELECTION_SECRET_TTL_MS = 5 * 60 * 1000;
const trustSelectionSecretStore = new Map();

function signTrustSelectionChallenge({ identifier, loginMethod, secretCode = null }) {
  if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }
  const payload = { purpose: "trust_selection", identifier, loginMethod };
  if (loginMethod === "secret_code" && secretCode) {
    const now = Date.now();
    for (const [key, entry] of trustSelectionSecretStore) {
      if (entry.expiresAt <= now) trustSelectionSecretStore.delete(key);
    }
    payload.cid = crypto.randomUUID();
    trustSelectionSecretStore.set(payload.cid, { secretCode, expiresAt: now + TRUST_SELECTION_SECRET_TTL_MS });
  }
  return jwt.sign(payload, JWT_SECRET, { expiresIn: TRUST_SELECTION_CHALLENGE_TTL });
}

function getTrustSelectionSecret(cid) {
  const entry = cid ? trustSelectionSecretStore.get(cid) : null;
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry.secretCode;
}

function verifyTrustSelectionChallenge(token) {
  if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }
  let decoded;
  try {
    decoded = jwt.verify(String(token || "").trim(), JWT_SECRET);
  } catch {
    const error = new Error("Login session expired. Please login again.");
    error.statusCode = 401;
    throw error;
  }

  if (decoded?.purpose !== "trust_selection" || !decoded?.identifier || !decoded?.loginMethod) {
    const error = new Error("Invalid login challenge.");
    error.statusCode = 401;
    throw error;
  }

  return decoded;
}

// Builds the final login response returned to the frontend once the RPC has
// created (or already created) the user_session login row.
// Secret-code (developer) logins can't switch trust without re-sending the
// secret to the RPC, so it is held server-side per session (never in the JWT)
// and reused by getTrustOptions. Kept in memory: lost on server restart, in
// which case the developer simply logs in again.
const DEVELOPER_SESSION_SECRET_TTL_MS = 12 * 60 * 60 * 1000;
const developerSessionSecretStore = new Map();

function rememberDeveloperSessionSecret(sessionId, secretCode) {
  if (!sessionId || !secretCode) return;
  const now = Date.now();
  for (const [key, entry] of developerSessionSecretStore) {
    if (entry.expiresAt <= now) developerSessionSecretStore.delete(key);
  }
  developerSessionSecretStore.set(sessionId, { secretCode, expiresAt: now + DEVELOPER_SESSION_SECRET_TTL_MS });
}

function getDeveloperSessionSecret(sessionId) {
  const entry = sessionId ? developerSessionSecretStore.get(sessionId) : null;
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry.secretCode;
}

function buildAuthenticatedResponse(rpcData, { identifier, loginMethod, secretCode = null }) {
  if (loginMethod === "secret_code") {
    rememberDeveloperSessionSecret(rpcData.session?.session_id, secretCode);
  }
  return {
    identifier,
    userId: rpcData.user_id,
    userRegId: rpcData.user_reg_id,
    trustId: rpcData.trust?.id || null,
    trustName: rpcData.trust?.name || null,
    trusts: rpcData.trust ? [{ id: rpcData.trust.id, name: rpcData.trust.name }] : [],
    name: rpcData.name || null,
    email: rpcData.email || null,
    mobile: rpcData.mobile || null,
    sessionId: rpcData.session?.session_id || null,
    sessionExpiresAt: rpcData.session?.expires_at || null,
    permissions: rpcData.permissions || [],
    sessionToken: signSessionTokenFromRpc(rpcData, { identifier, loginMethod }),
    tokenType: "Bearer",
    requiresTrustSelection: false
  };
}

async function logUserSession({ sessionId, userId, userRegId, userName, identifier, actionType, loginMethod, metadata }) {
  try {
    const { error } = await supabase.from("user_session").insert({
      session_id: sessionId,
      user_id: userId || null,
      user_reg_id: userRegId || null,
      user_name: userName || null,
      login_identifier: identifier || null,
      action_type: actionType,
      login_method: loginMethod || null,
      metadata: metadata || {}
    });
    if (error) {
      console.error(`[auth][user_session] insert failed (${actionType}):`, error.message);
    }
  } catch (error) {
    console.error(`[auth][user_session] insert threw (${actionType}):`, error?.message || error);
  }
}

function isMobileIdentifier(value) {
  const raw = String(value || "").trim();
  const digits = normalizeMobile(raw);
  return Boolean(digits && digits.length >= 8 && !raw.includes("@"));
}

function pickFirstValue(row, columns = []) {
  for (const column of columns) {
    if (row?.[column] !== undefined && row?.[column] !== null && String(row[column]).trim() !== "") {
      return row[column];
    }
  }
  return null;
}

// Queries a single table/column pair server-side instead of downloading rows
// and filtering in JS - required for large tables (e.g. Members has 20k+
// rows) where a client-side .limit(N) scan would miss most records.
// table -> Set of column names, or null when the table doesn't exist.
const tableColumnsCache = new Map();

async function getTableColumns(table) {
  if (tableColumnsCache.has(table)) return tableColumnsCache.get(table);

  const { data, error } = await supabase.from(table).select("*").limit(1);
  if (error) {
    if (!isMissingTableError(error)) throw new Error(error.message);
    tableColumnsCache.set(table, null);
    return null;
  }

  // An empty table tells us nothing about its columns, so don't cache it.
  if (!data?.length) return undefined;

  const columns = new Set(Object.keys(data[0]));
  tableColumnsCache.set(table, columns);
  return columns;
}

async function getSearchableColumns(table, identifierColumns) {
  const columns = await getTableColumns(table);
  if (columns === null) return [];
  const unique = [...new Set(identifierColumns)];
  return columns ? unique.filter((column) => columns.has(column)) : unique;
}

async function queryRowsByColumn(table, column, cleanIdentifier, normalizer) {
  const isNumericLookup = normalizer === normalizeMobile;
  const query = supabase.from(table).select("*").limit(25);
  const { data, error } = isNumericLookup
    ? await query.eq(column, cleanIdentifier)
    : await query.ilike(column, cleanIdentifier);

  if (error) {
    if (isMissingTableError(error) || isMissingColumnError(error)) return { skip: true, data: [] };
    throw new Error(error.message);
  }

  return { skip: false, data: data || [] };
}

async function findRecordByIdentifier(
  tableCandidates,
  identifierColumns,
  secretColumns,
  identifier,
  normalizer,
  extraColumns = []
) {
  const cleanIdentifier = normalizer(identifier);
  if (!cleanIdentifier) return null;

  for (const table of tableCandidates) {
    for (const column of await getSearchableColumns(table, identifierColumns)) {
      const { skip, data } = await queryRowsByColumn(table, column, cleanIdentifier, normalizer);
      if (skip) continue;

      const row = data.find((item) => normalizer(item?.[column]) === cleanIdentifier);
      if (!row) continue;

      const secretCodeColumn = secretColumns.find((col) => row?.[col] !== undefined) || secretColumns[0] || null;
      const mapped = {
        tableName: table,
        identifierColumn: column,
        secretCodeColumn
      };

      for (const col of extraColumns) {
        mapped[col] = row?.[col];
      }

      return { row, mapped };
    }
  }

  return null;
}

async function findRecordsByIdentifier(
  tableCandidates,
  identifierColumns,
  secretColumns,
  identifier,
  normalizer,
  extraColumns = []
) {
  const cleanIdentifier = normalizer(identifier);
  if (!cleanIdentifier) return [];

  const records = [];
  const seen = new Set();

  for (const table of tableCandidates) {
    for (const column of await getSearchableColumns(table, identifierColumns)) {
      const { skip, data } = await queryRowsByColumn(table, column, cleanIdentifier, normalizer);
      if (skip) continue;

      for (const row of data) {
        if (normalizer(row?.[column]) !== cleanIdentifier) continue;

        const dedupeKey = `${table}:${row?.id ?? row?.members_id ?? JSON.stringify(row)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const secretCodeColumn = secretColumns.find((col) => row?.[col] !== undefined) || secretColumns[0] || null;
        const mapped = {
          tableName: table,
          identifierColumn: column,
          secretCodeColumn
        };

        for (const col of extraColumns) {
          mapped[col] = row?.[col];
        }

        records.push({ row, mapped });
      }
    }
  }

  return records;
}

let cachedTransporter;

function getMailerTransporter() {
  if (cachedTransporter) return cachedTransporter;

  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER || process.env.MAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.MAIL_APP_PASSWORD;
  const secure = String(process.env.SMTP_SECURE || "false").toLowerCase() === "true";
  const family = Number(process.env.SMTP_FAMILY || 0);
  const passSource = process.env.SMTP_PASS ? "SMTP_PASS" : (process.env.MAIL_APP_PASSWORD ? "MAIL_APP_PASSWORD" : "none");

  if (!host || !user || !pass) {
    throw new Error("SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.");
  }

  console.info("[auth][smtp] configuring transporter", {
    host,
    port,
    secure,
    family,
    user,
    passSource,
    userConfigured: Boolean(user),
    passConfigured: Boolean(pass)
  });

  const transportOptions = {
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: Number(process.env.SMTP_CONNECTION_TIMEOUT || 15000),
    greetingTimeout: Number(process.env.SMTP_GREETING_TIMEOUT || 10000),
    socketTimeout: Number(process.env.SMTP_SOCKET_TIMEOUT || 20000)
  };

  if (family === 4 || family === 6) {
    transportOptions.family = family;
  }

  cachedTransporter = nodemailer.createTransport(transportOptions);

  return cachedTransporter;
}

async function sendRecoveryOtpEmail(email, otp) {
  const from = process.env.SMTP_FROM || process.env.MAIL_USER || process.env.SMTP_USER;
  const recipient = process.env.RECOVERY_OTP_FORCE_TO || email;
  const transporter = getMailerTransporter();

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.5;color:#1f2937">
      <h2 style="margin-bottom:8px;">Password Recovery OTP</h2>
      <p>Your OTP for password recovery is:</p>
      <p style="font-size:24px;font-weight:700;letter-spacing:2px;margin:12px 0;">${otp}</p>
      <p>This OTP is valid for 10 minutes.</p>
      <p>If you did not request this, please ignore this email.</p>
    </div>
  `;

  await transporter.sendMail({
    from,
    to: recipient,
    subject: "Your Recovery OTP - Setu-Power Connects AI",
    text: `Your OTP for password recovery is ${otp}. It is valid for ${getOtpValidityText()}.`,
    html
  });
}

async function sendLoginOtpEmail(email, otp) {
  const from = process.env.SMTP_FROM || process.env.MAIL_USER || process.env.SMTP_USER;
  const recipient = process.env.LOGIN_OTP_FORCE_TO || email;
  const transporter = getMailerTransporter();
  console.info("[auth][otp-email] sending login OTP email", {
    recipient,
    from,
    otpLength: String(otp || "").length
  });
  await transporter.sendMail({
    from,
    to: recipient,
    subject: "Your login OTP - Setu-Power Connects AI",
    text: `Your login OTP is ${otp}. It is valid for ${getOtpValidityText()}.`,
    html: `<div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.5;color:#1f2937"><h2>Login OTP</h2><p>Your OTP is:</p><p style="font-size:24px;font-weight:700;letter-spacing:2px;margin:12px 0;">${otp}</p><p>This OTP is valid for ${getOtpValidityText()}.</p></div>`
  });
}

async function sendLoginOtpSms(mobile, otp) {
  const apiKey = process.env.FAST2SMS_API_KEY;
  if (!apiKey) {
    throw new Error("FAST2SMS_API_KEY is not configured");
  }

  const senderId = process.env.FAST2SMS_SENDER_ID || "FSTSMS";
  const route = String(process.env.FAST2SMS_ROUTE || "dlt").trim().toLowerCase();
  const entityId = String(process.env.FAST2SMS_ENTITY_ID || "").trim();
  const messageId = String(process.env.FAST2SMS_MESSAGE_ID || "").trim();
  const requestBody = new URLSearchParams({
    route,
    sender_id: senderId,
    entity_id: entityId,
    message: messageId,
    variables_values: `${otp}|${OTP_EXPIRY_MINUTES}|`,
    flash: "0",
    numbers: mobile
  });

  if (route === "dlt") {
    if (!entityId) {
      throw new Error("FAST2SMS_ENTITY_ID is required for DLT SMS");
    }
    if (!messageId) {
      throw new Error("FAST2SMS_MESSAGE_ID is required for DLT SMS");
    }
  }

  console.log("Fast2SMS OTP request config:", {
    route,
    senderId,
    mobile,
    entityId,
    messageId,
    hasApiKey: Boolean(apiKey),
    requestBody: Object.fromEntries(requestBody.entries())
  });

  const requestUrl = `https://www.fast2sms.com/dev/bulkV2?authorization=${encodeURIComponent(apiKey)}&${requestBody.toString()}`;
  const response = await fetch(requestUrl, { method: "GET" });
  const responseText = await response.text().catch(() => "");
  if (!response.ok) {
    const error = new Error(responseText || `Fast2SMS request failed with status ${response.status}`);
    error.statusCode = response.status;
    throw error;
  }

  let payload = {};
  try {
    payload = responseText ? JSON.parse(responseText) : {};
  } catch {
    payload = { message: responseText };
  }

  console.log("Fast2SMS OTP response:", payload);

  if (payload?.return !== true) {
    if (Number(payload?.status_code) === 424) {
      const error = new Error(
        "Fast2SMS DLT mapping invalid hai. `FAST2SMS_SENDER_ID`, `FAST2SMS_ENTITY_ID`, aur `FAST2SMS_MESSAGE_ID` ko approved DLT template ke exact values se match karein."
      );
      error.statusCode = 424;
      throw error;
    }
    const error = new Error(payload?.message || "Fast2SMS rejected the OTP request");
    error.statusCode = Number(payload?.status_code || 502) || 502;
    throw error;
  }

  return payload;
}

async function isDeveloperEmail(email) {
  const user = await findUserAuthByIdentifier(email);
  const trust = await findTrustAuthByIdentifier(email);
  return Boolean(user || trust);
}

// Trust admins can log in by email OR by mobile/developer_mobile - the
// identifier decides which set of columns and which normalizer to use.
async function findTrustAuthByIdentifier(identifier) {
  const isMobile = isMobileIdentifier(identifier);
  const record = await findRecordByIdentifier(
    TRUST_TABLE_CANDIDATES,
    isMobile ? TRUST_MOBILE_COLUMN_CANDIDATES : TRUST_EMAIL_COLUMN_CANDIDATES,
    TRUST_SECRET_COLUMN_CANDIDATES,
    identifier,
    isMobile ? normalizeMobile : normalizeEmail
  );

  if (!record) return null;

  const { row, mapped } = record;
  return {
    source: "trust",
    id: row.id,
    trustId: row.id,
    email: pickFirstValue(row, TRUST_EMAIL_COLUMN_CANDIDATES) || "",
    mobile: pickFirstValue(row, TRUST_MOBILE_COLUMN_CANDIDATES) || "",
    secretCode: mapped.secretCodeColumn ? row[mapped.secretCodeColumn] : null,
    trustName: pickFirstValue(row, TRUST_NAME_COLUMN_CANDIDATES) || "Assigned Trust",
    tableName: mapped.tableName,
    emailColumn: mapped.identifierColumn,
    secretCodeColumn: mapped.secretCodeColumn
  };
}

async function findUserAuthByIdentifier(identifier) {
  const isMobile = isMobileIdentifier(identifier);
  const record = await findRecordByIdentifier(
    USER_TABLE_CANDIDATES,
    isMobile ? USER_MOBILE_COLUMN_CANDIDATES : USER_EMAIL_COLUMN_CANDIDATES,
    USER_SECRET_COLUMN_CANDIDATES,
    identifier,
    isMobile ? normalizeMobile : normalizeEmail
  );
 
  if (!record) return null;

  const { row, mapped } = record;
  return {
    source: "user",
    id: row.id ?? row.members_id ?? null,
    trustId: row.trust_id ?? row.trustId ?? row.id ?? null,
    name: row.name || row.Name || "",
    email: row[USERS_EMAIL_COLUMN] || row.email || row.Email || "",
    mobile: row[USERS_MOBILE_COLUMN] || row.mobile_no || row.Mobile || "",
    secretCode: mapped.secretCodeColumn ? row[mapped.secretCodeColumn] : null,
    tableName: mapped.tableName,
    identifierColumn: mapped.identifierColumn,
    secretCodeColumn: mapped.secretCodeColumn
  };
}

async function findUserAuthIdentitiesByIdentifier(identifier) {
  const isMobile = isMobileIdentifier(identifier);
  const records = await findRecordsByIdentifier(
    USER_TABLE_CANDIDATES,
    isMobile ? USER_MOBILE_COLUMN_CANDIDATES : USER_EMAIL_COLUMN_CANDIDATES,
    USER_SECRET_COLUMN_CANDIDATES,
    identifier,
    isMobile ? normalizeMobile : normalizeEmail
  );

  return records.map(({ row, mapped }) => ({
    source: "user",
    id: row.id ?? row.members_id ?? null,
    trustId: row.trust_id ?? row.trustId ?? row.id ?? null,
    name: row.name || row.Name || "",
    email: row[USERS_EMAIL_COLUMN] || row.email || row.Email || "",
    mobile: row[USERS_MOBILE_COLUMN] || row.mobile_no || row.Mobile || "",
    secretCode: mapped.secretCodeColumn ? row[mapped.secretCodeColumn] : null,
    tableName: mapped.tableName,
    identifierColumn: mapped.identifierColumn,
    secretCodeColumn: mapped.secretCodeColumn
  }));
}

async function findAuthIdentity(identifier) {
  return (await findUserAuthByIdentifier(identifier)) || (await findTrustAuthByIdentifier(identifier));
}

async function findAuthIdentities(identifier) {
  const users = await findUserAuthIdentitiesByIdentifier(identifier);
  const trust = await findTrustAuthByIdentifier(identifier);
  return trust ? [...users, trust] : users;
}

function doesSecretCodeMatch(storedCode, inputCode) {
  const cleanInput = String(inputCode || "").trim();
  const inputNumeric = /^\d+$/.test(cleanInput) ? Number(cleanInput) : null;
  const cleanStoredCode = String(storedCode ?? "").trim();

  if (!cleanStoredCode) return false;
  if (cleanStoredCode === cleanInput) return true;
  if (!/^\d+$/.test(cleanStoredCode) || inputNumeric === null) return false;
  return Number(cleanStoredCode) === inputNumeric;
}

// users_reg is the authoritative secret-code source for User Panel login.
// Lookup failures are logged and treated as "no match" so the OTP path still
// works; the stored code is never logged or returned.
async function doesUsersRegSecretCodeMatch(identifier, code) {
  if (!isMobileIdentifier(identifier)) return false;

  const { data, error } = await supabase
    .from(USERS_REG_TABLE)
    .select(`id, ${USERS_REG_SECRET_CODE_COLUMN}`)
    .eq(USERS_REG_MOBILE_COLUMN, normalizeMobile(identifier))
    .limit(5);

  if (error) {
    console.error("[auth][verify-otp] users_reg secret code lookup failed:", error.message);
    return false;
  }

  return (data || []).some((row) => doesSecretCodeMatch(row?.[USERS_REG_SECRET_CODE_COLUMN], code));
}

async function isValidDeveloperLogin(identifier, developerCode) {
  const identities = await findAuthIdentities(identifier);
  if (identities.length === 0) return null;

  const identity =
    developerCode === DEV_SECRET_CODE
      ? identities[0]
      : identities.find((candidate) => doesSecretCodeMatch(candidate.secretCode, developerCode));

  if (!identity) {
    return null;
  }

  return {
    id: identity.id,
    trustId: identity.trustId,
    source: identity.source,
    email: identity.email || "",
    mobile: identity.mobile || ""
  };
}

async function getTrustsByIds(trustIds = []) {
  const normalizedIds = (trustIds || []).filter(Boolean);
  if (normalizedIds.length === 0) return [];

  for (const table of TRUST_TABLE_CANDIDATES) {
    const { data, error } = await supabase.from(table).select("*").in("id", normalizedIds);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    if (!data || data.length === 0) continue;
    return data.map((row) => ({
      id: row.id,
      name: pickFirstValue(row, TRUST_NAME_COLUMN_CANDIDATES) || "Assigned Trust"
    }));
  }

  return [];
}

async function getUserTrustIds(fallbackTrustId) {
  return fallbackTrustId ? [fallbackTrustId] : [];
}

export async function requestOtp(req, res) {
  try {
    const identifier = String(req.body?.identifier || req.body?.email || req.body?.mobile || "").trim();
    console.info("[auth][request-otp] incoming", {
      identifier,
      isMobile: isMobileIdentifier(identifier)
    });
    if (!identifier) {
      return res.status(400).json({ success: false, message: "email or mobile number is required" });
    }

    const identity = await checkUserPanelUser(identifier);
    console.info("[auth][request-otp] identity lookup", {
      found: Boolean(identity),
      source: identity?.source || null,
      id: identity?.id || null,
      trustId: identity?.trustId || null,
      email: identity?.email || null,
      mobile: identity?.mobile || null
    });
    if (!identity) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    const otpKey = normalizeIdentifier(identifier);
    const existingEntry = loginOtpStore.get(otpKey);

    if (isLocked(existingEntry)) {
      return res.status(429).json({
        success: false,
        message: `Too many attempts. Please try again after ${getRemainingLockMinutes(existingEntry)} minute(s).`
      });
    }

    if (existingEntry?.lastSentAt && Date.now() - existingEntry.lastSentAt < LOGIN_OTP_RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((LOGIN_OTP_RESEND_COOLDOWN_MS - (Date.now() - existingEntry.lastSentAt)) / 1000);
      return res.status(429).json({
        success: false,
        message: `Please wait ${waitSeconds}s before requesting another OTP.`
      });
    }

    const otp = generateSixDigitOtp();
    console.info("[auth][request-otp] resolved login path", {
      identifier,
      isMobile: isMobileIdentifier(identifier),
      identityFound: Boolean(identity),
      identitySource: identity?.source || "unknown"
    });

    if (isMobileIdentifier(identifier)) {
      await sendLoginOtpSms(normalizeMobile(identifier), otp);
    } else {
      await sendLoginOtpEmail(normalizeEmail(identifier), otp);
    }

    loginOtpStore.set(otpKey, {
      otp,
      expiresAt: Date.now() + LOGIN_OTP_TTL_MS,
      identifier,
      attempts: existingEntry?.attempts || 0,
      lastSentAt: Date.now(),
      lockedUntil: null
    });

    return res.status(200).json({
      success: true,
      message: "OTP sent successfully",
      data: {
        identifier,
        deliveryMethod: isMobileIdentifier(identifier) ? "sms" : "email",
        ...(RECOVERY_OTP_DEBUG ? { otp } : {})
      }
    });
  } catch (error) {
    return res.status(getHttpStatusFromError(error)).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function verifyOtp(req, res) {
  try {
    const identifier = String(req.body?.identifier || req.body?.email || req.body?.mobile || "").trim();
    const otp = String(req.body?.otp || "").trim();
    console.info("[auth][verify-otp] incoming", {
      identifier,
      isMobile: isMobileIdentifier(identifier),
      otpLength: otp.length
    });

    if (!identifier || !otp) {
      return res.status(400).json({
        success: false,
        message: "identifier and otp are required"
      });
    }

    const otpKey = normalizeIdentifier(identifier);
    const otpEntry = loginOtpStore.get(otpKey);

    if (isLocked(otpEntry)) {
      return res.status(429).json({
        success: false,
        message: `Too many failed attempts. Please try again after ${getRemainingLockMinutes(otpEntry)} minute(s).`
      });
    }

    if (!isNotExpired(otpEntry)) {
      loginOtpStore.delete(otpKey);
      return res.status(400).json({ success: false, message: "OTP expired. Please request a new OTP." });
    }

    // The same 6-digit input may be the users_reg secret code for this
    // mobile; if it isn't, fall through to the normal OTP check (so wrong
    // guesses still count towards the OTP lockout).
    const isSecretCodeLogin = await doesUsersRegSecretCodeMatch(identifier, otp);

    if (!isSecretCodeLogin && otpEntry.otp !== otp) {
      const attempts = (otpEntry.attempts || 0) + 1;

      if (attempts >= LOGIN_OTP_MAX_ATTEMPTS) {
        loginOtpStore.set(otpKey, {
          ...otpEntry,
          attempts,
          lockedUntil: Date.now() + LOGIN_OTP_LOCK_DURATION_MS
        });
        return res.status(429).json({
          success: false,
          message: "Too many failed attempts. Your account is locked for 30 minutes."
        });
      }

      loginOtpStore.set(otpKey, { ...otpEntry, attempts });
      const attemptsRemaining = LOGIN_OTP_MAX_ATTEMPTS - attempts;
      return res.status(401).json({
        success: false,
        message: `Invalid OTP. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? "" : "s"} remaining.`
      });
    }

    loginOtpStore.delete(otpKey);

    // OTP or secret code is now verified — only past this point is it safe to
    // call the RPC.
    const loginMethod = isSecretCodeLogin ? "secret_code" : "otp";
    const rpcMetadata = {
      ip: req.ip || null,
      userAgent: req.headers["user-agent"] || null,
      loginChannel: isMobileIdentifier(identifier) ? "mobile" : "email"
    };

    // OTP login is already verified above and sends no secret code. Only the
    // secret-code path (the typed code matched users_reg) forwards it.
    const secretCode = isSecretCodeLogin ? otp : null;
    const rpcData = await callLoginToUserpanel({ identifier, secretCode, loginMethod, metadata: rpcMetadata });

    if (rpcData.requires_trust_selection) {
      const loginChallenge = signTrustSelectionChallenge({ identifier, loginMethod, secretCode });
      return res.status(200).json({
        success: true,
        message: "OTP verified successfully",
        data: {
          identifier,
          userRegId: rpcData.user_reg_id,
          name: rpcData.name || null,
          requiresTrustSelection: true,
          trusts: rpcData.trusts || [],
          loginChallenge,
          isDeveloperLogin: isSecretCodeLogin
        }
      });
    }

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      data: {
        ...buildAuthenticatedResponse(rpcData, { identifier, loginMethod, secretCode }),
        isDeveloperLogin: isSecretCodeLogin
      }
    });
  } catch (error) {
    if (error instanceof LoginRpcBusinessError) {
      return res.status(error.statusCode).json({ success: false, message: error.message, errorCode: error.errorCode });
    }
    console.error("[auth][verify-otp] error", error?.message || error);
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function developerLogin(req, res) {
  try {
    const identifier = String(req.body?.identifier || req.body?.email || req.body?.mobile || "").trim();
    const developerCode = String(req.body?.developerCode || "").trim();
    console.info("[auth][developer-login] incoming", {
      identifier,
      isMobile: isMobileIdentifier(identifier),
      developerCodeLength: developerCode.length
    });

    if (!identifier || !developerCode) {
      return res.status(400).json({
        success: false,
        message: "email/mobile and developerCode are required"
      });
    }

    const validUser = await isValidDeveloperLogin(identifier, developerCode);
    console.info("[auth][developer-login] validity check", {
      valid: Boolean(validUser),
      id: validUser?.id || null,
      trustId: validUser?.trustId || null,
      source: validUser?.source || null
    });
    if (!validUser) {
      return res.status(401).json({
        success: false,
        message: "Invalid email/mobile or secret code"
      });
    }

    // Secret/developer code is now verified — only past this point is it
    // safe to call the RPC.
    const loginMethod = "secret_code";
    const rpcMetadata = {
      ip: req.ip || null,
      userAgent: req.headers["user-agent"] || null,
      authSource: validUser.source || null,
      loginChannel: isMobileIdentifier(identifier) ? "mobile" : "email"
    };

    const rpcData = await callLoginToUserpanel({
      identifier,
      secretCode: developerCode,
      loginMethod,
      metadata: rpcMetadata
    });

    if (rpcData.requires_trust_selection) {
      const loginChallenge = signTrustSelectionChallenge({ identifier, loginMethod, secretCode: developerCode });
      return res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          identifier,
          userRegId: rpcData.user_reg_id,
          name: rpcData.name || null,
          requiresTrustSelection: true,
          trusts: rpcData.trusts || [],
          loginChallenge,
          isDeveloperLogin: true
        }
      });
    }

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        ...buildAuthenticatedResponse(rpcData, { identifier, loginMethod, secretCode: developerCode }),
        isDeveloperLogin: true
      }
    });
  } catch (error) {
    if (error instanceof LoginRpcBusinessError) {
      return res.status(error.statusCode).json({ success: false, message: error.message, errorCode: error.errorCode });
    }
    console.error("[auth][developer-login] error", error?.message || error);
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function selectTrust(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    const loginChallenge = String(req.body?.loginChallenge || "").trim();

    if (!trustId || !loginChallenge) {
      return res.status(400).json({ success: false, message: "trustId and loginChallenge are required" });
    }

    // The identifier/loginMethod never come from the frontend directly —
    // they're extracted from the server-signed challenge issued right after
    // OTP/secret-code verification, so a caller can't complete login with
    // only an identifier + trustId.
    const { identifier, loginMethod, cid } = verifyTrustSelectionChallenge(loginChallenge);
    // Only secret_code challenges have one; OTP challenges send no secret.
    const secretCode = loginMethod === "secret_code" ? getTrustSelectionSecret(cid) : null;
    if (loginMethod === "secret_code" && !secretCode) {
      // Held in memory only; gone after a server restart or the 5 min TTL.
      return res.status(401).json({
        success: false,
        message: "Your secret-code session expired. Please log in again with your secret code.",
        errorCode: "SECRET_CODE_SESSION_EXPIRED"
      });
    }

    const rpcMetadata = {
      ip: req.ip || null,
      userAgent: req.headers["user-agent"] || null,
      loginChannel: isMobileIdentifier(identifier) ? "mobile" : "email"
    };

    const rpcData = await callLoginToUserpanel({ identifier, secretCode, trustId, loginMethod, metadata: rpcMetadata });
    if (cid) trustSelectionSecretStore.delete(cid);

    if (rpcData.requires_trust_selection) {
      // Should not happen once a concrete trustId is passed, but guard anyway.
      return res.status(409).json({ success: false, message: "Trust selection could not be completed." });
    }

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: buildAuthenticatedResponse(rpcData, { identifier, loginMethod, secretCode })
    });
  } catch (error) {
    if (error instanceof LoginRpcBusinessError) {
      console.warn("[auth][select-trust] rpc business error", {
        errorCode: error.errorCode,
        loginMethod: req.body?.loginChallenge ? (() => { try { return jwt.decode(String(req.body.loginChallenge))?.loginMethod; } catch { return null; } })() : null,
        hadSecret: req.body?.loginChallenge ? Boolean(getTrustSelectionSecret(jwt.decode(String(req.body.loginChallenge))?.cid)) : false
      });
      return res.status(error.statusCode).json({ success: false, message: error.message, errorCode: error.errorCode });
    }
    const status = getHttpStatusFromError(error);
    console.error("[auth][select-trust] error", error?.message || error);
    return res.status(status).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

// ---- SETU member-app auto-login (login_bypass) ----------------------------
// Proof of identity is a short-lived token signed by setu-member-app's backend
// with USER_PANEL_SSO_SECRET. Once exchanged, the normal User Panel session
// JWT (buildAuthenticatedResponse) is used; the bypass token is never reused.
const BYPASS_TRUST_CHALLENGE_PURPOSE = "login_bypass_trust_selection";

function buildBypassMetadata(req) {
  return {
    ip: req.ip || null,
    userAgent: req.headers["user-agent"] || null,
    loginChannel: "setu-member-app",
    authSource: "login_bypass"
  };
}

export async function loginBypass(req, res) {
  try {
    const ssoSecret = String(process.env.USER_PANEL_SSO_SECRET || "").trim();
    if (!ssoSecret || !JWT_SECRET) {
      console.error("[auth][login-bypass] USER_PANEL_SSO_SECRET or JWT_SECRET is not configured");
      return res.status(503).json({
        success: false,
        message: "Automatic login is not available. Please login normally.",
        errorCode: "BYPASS_NOT_CONFIGURED"
      });
    }

    const token = String(req.body?.token || "").trim();
    if (!token) {
      return res.status(400).json({ success: false, message: "token is required", errorCode: "TOKEN_REQUIRED" });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, ssoSecret, { algorithms: ["HS256"] });
    } catch {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired login token",
        errorCode: "INVALID_BYPASS_TOKEN"
      });
    }

    if (decoded?.purpose !== "login_bypass" || !String(decoded?.memberId || "").trim()) {
      return res.status(401).json({ success: false, message: "Invalid login token", errorCode: "INVALID_BYPASS_TOKEN" });
    }

    const memberId = String(decoded.memberId).trim();
    const trustId = decoded.trustId ? String(decoded.trustId).trim() : null;

    const rpcData = await callLoginToUserpanel({
      identifier: memberId,
      secretCode: null,
      trustId,
      loginMethod: "login_bypass",
      metadata: buildBypassMetadata(req)
    });

    if (rpcData.requires_trust_selection) {
      const trusts = rpcData.trusts || [];
      // Carries no session/user ids; only usable at /login-bypass/select-trust.
      const bypassTrustChallenge = jwt.sign(
        {
          purpose: BYPASS_TRUST_CHALLENGE_PURPOSE,
          memberId,
          allowedTrustIds: trusts.map((t) => String(t.trust_id || t.id || "")).filter(Boolean),
          authSource: "setu-member-app"
        },
        JWT_SECRET,
        { expiresIn: TRUST_SELECTION_CHALLENGE_TTL }
      );
      return res.status(200).json({
        success: true,
        message: "Trust selection required",
        data: {
          identifier: memberId,
          userRegId: rpcData.user_reg_id,
          name: rpcData.name || null,
          requiresTrustSelection: true,
          requestedTrustAvailable: rpcData.requested_trust_available !== false,
          trusts,
          bypassTrustChallenge
        }
      });
    }

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        ...buildAuthenticatedResponse(rpcData, { identifier: memberId, loginMethod: "login_bypass", secretCode: null }),
        // A completed login with a supplied trustId means the RPC matched that Trust.
        requestedTrustMatched: Boolean(trustId) && String(rpcData.trust?.id || "") === trustId
      }
    });
  } catch (error) {
    if (error instanceof LoginRpcBusinessError) {
      return res.status(error.statusCode).json({ success: false, message: error.message, errorCode: error.errorCode });
    }
    console.error("[auth][login-bypass] error", error?.message || error);
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function selectLoginBypassTrust(req, res) {
  try {
    if (!JWT_SECRET) {
      return res.status(503).json({ success: false, message: "Automatic login is not available. Please login normally." });
    }

    const trustId = String(req.body?.trustId || "").trim();
    const challenge = String(req.body?.bypassTrustChallenge || "").trim();
    if (!trustId || !challenge) {
      return res.status(400).json({ success: false, message: "trustId and bypassTrustChallenge are required" });
    }

    let decoded;
    try {
      decoded = jwt.verify(challenge, JWT_SECRET);
    } catch {
      return res.status(401).json({
        success: false,
        message: "Login session expired. Please login again.",
        errorCode: "INVALID_BYPASS_CHALLENGE"
      });
    }

    const memberId = String(decoded?.memberId || "").trim();
    if (decoded?.purpose !== BYPASS_TRUST_CHALLENGE_PURPOSE || !memberId) {
      return res.status(401).json({ success: false, message: "Invalid login challenge.", errorCode: "INVALID_BYPASS_CHALLENGE" });
    }

    const allowed = Array.isArray(decoded.allowedTrustIds) ? decoded.allowedTrustIds.map(String) : [];
    if (!allowed.includes(trustId)) {
      return res.status(403).json({ success: false, message: "You do not have access to the selected trust." });
    }

    const rpcData = await callLoginToUserpanel({
      identifier: memberId,
      secretCode: null,
      trustId,
      loginMethod: "login_bypass",
      metadata: buildBypassMetadata(req)
    });

    if (rpcData.requires_trust_selection) {
      return res.status(409).json({ success: false, message: "Trust selection could not be completed." });
    }

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: buildAuthenticatedResponse(rpcData, { identifier: memberId, loginMethod: "login_bypass", secretCode: null })
    });
  } catch (error) {
    if (error instanceof LoginRpcBusinessError) {
      return res.status(error.statusCode).json({ success: false, message: error.message, errorCode: error.errorCode });
    }
    console.error("[auth][login-bypass-select-trust] error", error?.message || error);
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

// One `users` row per trust, grouped by user_reg_id. Shared by getTrustOptions
// (listing) and activateTrust (ownership check) so both use the same source.
async function getUserTrustMemberships(userRegId) {
  const { data: userRows, error } = await supabase.from(USERS_TABLE).select("id, trust_id").eq("user_reg_id", userRegId);
  if (error) throw new Error(error.message);

  const userIdByTrustId = new Map();
  for (const row of userRows || []) {
    if (row.trust_id && !userIdByTrustId.has(String(row.trust_id))) userIdByTrustId.set(String(row.trust_id), row.id);
  }

  const trustIds = [...new Set((userRows || []).map((row) => row.trust_id).filter(Boolean))];
  const trusts = (await getTrustsByIds(trustIds))
    .map((trust) => ({ trust_id: trust.id, trust_name: trust.name }))
    .sort((a, b) => a.trust_name.localeCompare(b.trust_name));

  return { trusts, userIdByTrustId };
}

// Logged-in trust switch. Identity comes only from the verified session JWT
// (req.auth); the client sends just { trustId }. No OTP / secret code /
// loginChallenge is involved, and the login RPC is not re-run, so the existing
// user_session row (sessionId) is kept and only the active trust changes.
export async function activateTrust(req, res) {
  try {
    const trustId = String(req.body?.trustId || "").trim();
    if (!trustId) {
      return res.status(400).json({ success: false, message: "trustId is required" });
    }

    const userRegId = String(req.auth?.userRegId || "").trim();
    if (!userRegId) {
      return res.status(401).json({ success: false, message: "Session expired. Please login again." });
    }

    const { trusts, userIdByTrustId } = await getUserTrustMemberships(userRegId);
    const trust = trusts.find((item) => String(item.trust_id) === trustId);
    const newUserId = userIdByTrustId.get(trustId);
    if (!trust || !newUserId) {
      return res.status(403).json({ success: false, message: "You do not have access to this trust." });
    }

    // user_roles/permissions are keyed to the trust-specific users.id, exactly
    // as login_to_userpanel returns it per trust, so userId follows the trust.
    const sessionToken = signAuthToken({
      userId: newUserId,
      userRegId,
      trustId: trust.trust_id,
      sessionId: req.auth.sessionId,
      identifier: req.auth.identifier,
      name: req.auth.name || null,
      authSource: req.auth.authSource
    });

    return res.status(200).json({
      success: true,
      message: "Trust switched",
      data: {
        identifier: req.auth.identifier,
        userId: newUserId,
        userRegId,
        trustId: trust.trust_id,
        trustName: trust.trust_name,
        name: req.auth.name || null,
        sessionId: req.auth.sessionId || null,
        sessionToken,
        tokenType: "Bearer",
        requiresTrustSelection: false
      }
    });
  } catch (error) {
    console.error("[auth][activate-trust] error", error?.message || error);
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

// Lists every trust the logged-in person belongs to (one `users` row per
// trust, grouped by user_reg_id) and issues a fresh trust-selection challenge
// so the regular /select-trust flow can mint a session for another trust.
export async function getTrustOptions(req, res) {
  try {
    const userRegId = String(req.auth?.userRegId || "").trim();
    const identifier = String(req.auth?.identifier || "").trim();
    if (!userRegId || !identifier) {
      return res.status(200).json({ success: true, data: { trusts: [] } });
    }

    const { trusts } = await getUserTrustMemberships(userRegId);

    const loginMethod = req.auth?.authSource === "developer" ? "secret_code" : "otp";

    return res.status(200).json({
      success: true,
      data: {
        identifier,
        currentTrustId: req.auth?.trustId || null,
        trusts,
        loginChallenge: trusts.length > 1
          ? signTrustSelectionChallenge({
              identifier,
              loginMethod,
              secretCode: loginMethod === "secret_code" ? getDeveloperSessionSecret(req.auth?.sessionId) : null
            })
          : null
      }
    });
  } catch (error) {
    console.error("[auth][trust-options] error", error?.message || error);
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function logoutSession(req, res) {
  try {
    await logUserSession({
      sessionId: req.auth?.sessionId || null,
      userId: req.auth?.userId || null,
      userRegId: req.auth?.userRegId || null,
      userName: req.auth?.name || null,
      identifier: req.auth?.identifier || null,
      actionType: "logout",
      loginMethod: null,
      metadata: {
        ip: req.ip || null,
        userAgent: req.headers["user-agent"] || null,
        authSource: req.auth?.authSource || null
      }
    });

    return res.status(200).json({ success: true, message: "Logged out" });
  } catch (error) {
    console.error("[auth][logout] error", error?.message || error);
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function requestPasswordResetOtp(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ success: false, message: "email is required" });
    }

    const identity = await findAuthIdentity(email);
    if (!identity) {
      return res.status(404).json({
        success: false,
        message: "User email not found"
      });
    }

    const otp = generateSixDigitOtp();
    recoveryOtpStore.set(email, {
      otp,
      expiresAt: Date.now() + RECOVERY_OTP_TTL_MS
    });
    recoveryVerifiedStore.delete(email);
    await sendRecoveryOtpEmail(email, otp);

    return res.status(200).json({
      success: true,
      message: "OTP sent successfully",
      data: {
        email,
        expiresInSeconds: Math.floor(RECOVERY_OTP_TTL_MS / 1000),
        ...(RECOVERY_OTP_DEBUG ? { otp } : {})
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function verifyPasswordResetOtp(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const otp = String(req.body?.otp || "").trim();

    if (!email || !otp) {
      return res.status(400).json({
        success: false,
        message: "email and otp are required"
      });
    }

    const otpEntry = recoveryOtpStore.get(email);
    if (!isNotExpired(otpEntry)) {
      recoveryOtpStore.delete(email);
      return res.status(400).json({
        success: false,
        message: "OTP expired. Please request a new OTP."
      });
    }

    if (otpEntry.otp !== otp) {
      return res.status(401).json({
        success: false,
        message: "Invalid OTP"
      });
    }

    recoveryOtpStore.delete(email);
    recoveryVerifiedStore.set(email, {
      verifiedAt: Date.now(),
      expiresAt: Date.now() + RECOVERY_VERIFIED_TTL_MS
    });

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully",
      data: { email, canResetSecretCode: true }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function resetDeveloperSecretCode(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const newSecretCode = String(req.body?.newSecretCode || "").trim();

    if (!email || !newSecretCode) {
      return res.status(400).json({
        success: false,
        message: "email and newSecretCode are required"
      });
    }

    if (!/^\d{6}$/.test(newSecretCode)) {
      return res.status(400).json({
        success: false,
        message: "New secret code must be exactly 6 digits"
      });
    }

    const recoveryVerifiedEntry = recoveryVerifiedStore.get(email);
    if (!isNotExpired(recoveryVerifiedEntry)) {
      recoveryVerifiedStore.delete(email);
      return res.status(403).json({
        success: false,
        message: "Please verify recovery OTP before resetting secret code"
      });
    }

    const identity = await findAuthIdentity(email);
    if (!identity) {
      return res.status(404).json({
        success: false,
        message: "User email not found"
      });
    }

    const tableName = identity.tableName || (identity.source === "trust" ? TRUSTS_TABLE : USERS_TABLE);
    const emailColumn = identity.emailColumn || (identity.source === "trust" ? TRUST_EMAIL_COLUMN : USERS_EMAIL_COLUMN);
    const secretCodeColumn =
      identity.secretCodeColumn ||
      (identity.source === "trust" ? TRUST_SECRET_CODE_COLUMN : USERS_SECRET_CODE_COLUMN);

    const updateResp = await supabase
      .from(tableName)
      .update({ [secretCodeColumn]: newSecretCode })
      .ilike(emailColumn, email)
      .select("id")
      .limit(1);

    if (updateResp.error) {
      throw new Error(updateResp.error.message);
    }
    if (!updateResp.data || updateResp.data.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User email not found"
      });
    }
    recoveryVerifiedStore.delete(email);

    return res.status(200).json({
      success: true,
      message: "Secret code updated successfully"
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function changePassword(req, res) {
  try {
    const { email, newPassword } = req.body || {};

    if (!email || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "email and newPassword are required"
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters"
      });
    }

    await changePasswordByEmail(String(email).trim(), String(newPassword));

    return res.status(200).json({
      success: true,
      message: "Password updated successfully"
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}
