import { changePasswordByEmail } from "../services/authService.js";
import { getTrusts } from "../services/trustService.js";
import { supabase } from "../config/supabaseClient.js";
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
const DEV_SECRET_CODE = String(process.env.DEV_SECRET_CODE || "123456").trim();
const JWT_SECRET = String(process.env.JWT_SECRET || "").trim();
const RECOVERY_OTP_DEBUG = String(process.env.RECOVERY_OTP_DEBUG || "").toLowerCase() === "true";
const TRUST_TABLE_CANDIDATES = [...new Set([TRUSTS_TABLE, "Trust", "trusts", "trust", "mst_trusts"].filter(Boolean))];
const USER_TABLE_CANDIDATES = [...new Set([USERS_TABLE, "users", "Users", "user"].filter(Boolean))];
const TRUST_EMAIL_COLUMN_CANDIDATES = [
  TRUST_EMAIL_COLUMN,
  process.env.TRUST_DEVELOPER_EMAIL_COLUMN,
  "support_email",
  "email",
  "email_id",
  "developer_email"
].filter(Boolean);
const USER_EMAIL_COLUMN_CANDIDATES = [USERS_EMAIL_COLUMN, "email", "email_id", "support_email", "developer_email"].filter(Boolean);
const USER_MOBILE_COLUMN_CANDIDATES = [USERS_MOBILE_COLUMN, "mobile_no", "mobile", "phone", "contact_no", "contactnumber1"].filter(Boolean);
const TRUST_SECRET_COLUMN_CANDIDATES = [TRUST_SECRET_CODE_COLUMN, "secret_code", "developer_code", "secretcode", "code"].filter(Boolean);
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

function isMissingTableError(error) {
  const message = String(error?.message || "").toLowerCase();
  return message.includes("could not find the table") || (message.includes("relation") && message.includes("does not exist"));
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

function signAuthToken(payload) {
  if (!JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }
  return jwt.sign(payload, JWT_SECRET);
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

function findMatchingColumn(row, identifier, columns = [], normalizer) {
  const cleanValue = normalizer(identifier);
  return columns.find((column) => normalizer(row?.[column]) === cleanValue) || null;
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

  for (const table of tableCandidates) {
    const { data, error } = await supabase.from(table).select("*").limit(200);
    if (error) {
      if (isMissingTableError(error)) continue;
      throw new Error(error.message);
    }

    const row = (data || []).find((item) => findMatchingColumn(item, cleanIdentifier, identifierColumns, normalizer));
    if (!row) continue;

    const identifierColumn = findMatchingColumn(row, cleanIdentifier, identifierColumns, normalizer);
    const secretCodeColumn = secretColumns.find((column) => row?.[column] !== undefined) || secretColumns[0] || null;
    const mapped = {
      tableName: table,
      identifierColumn,
      secretCodeColumn
    };

    for (const column of extraColumns) {
      mapped[column] = row?.[column];
    }

    return { row, mapped };
  }

  return null;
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

  if (!host || !user || !pass) {
    throw new Error("SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.");
  }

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
  const trust = await findTrustAuthByEmail(email);
  return Boolean(user || trust);
}

async function findTrustAuthByEmail(email) {
  const record = await findRecordByIdentifier(
    TRUST_TABLE_CANDIDATES,
    TRUST_EMAIL_COLUMN_CANDIDATES,
    TRUST_SECRET_COLUMN_CANDIDATES,
    email,
    normalizeEmail
  );

  if (!record) return null;

  const { row, mapped } = record;
  return {
    source: "trust",
    id: row.id,
    trustId: row.id,
    email: row[mapped.identifierColumn],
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
