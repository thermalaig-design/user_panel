import { changePasswordByEmail } from "../services/authService.js";
import { supabase } from "../config/supabaseClient.js";
import crypto from "crypto";
import nodemailer from "nodemailer";

const TRUSTS_TABLE = process.env.TRUSTS_TABLE || "Trust";
const TRUST_EMAIL_COLUMN = process.env.TRUST_EMAIL_COLUMN || process.env.TRUST_DEVELOPER_EMAIL_COLUMN || "support_email";
const TRUST_SECRET_CODE_COLUMN = process.env.TRUST_SECRET_CODE_COLUMN || "secret_code";
const USERS_TABLE = process.env.USERS_TABLE || "users";
const USERS_EMAIL_COLUMN = process.env.USERS_EMAIL_COLUMN || "email";
const USERS_SECRET_CODE_COLUMN = process.env.USERS_SECRET_CODE_COLUMN || "secret_code";
const RECOVERY_OTP_TTL_MS = 10 * 60 * 1000;
const RECOVERY_VERIFIED_TTL_MS = 15 * 60 * 1000;
const RECOVERY_OTP_DEBUG = String(process.env.RECOVERY_OTP_DEBUG || "").toLowerCase() === "true";

const recoveryOtpStore = new Map();
const recoveryVerifiedStore = new Map();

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

  return message || fallback;
}

function generateSixDigitOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function isNotExpired(entry) {
  return Boolean(entry && Number(entry.expiresAt) > Date.now());
}

let cachedTransporter;

function getMailerTransporter() {
  if (cachedTransporter) return cachedTransporter;

  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER || process.env.MAIL_USER;
  const pass = process.env.SMTP_PASS || process.env.MAIL_APP_PASSWORD;
  const secure = String(process.env.SMTP_SECURE || "false").toLowerCase() === "true";

  if (!host || !user || !pass) {
    throw new Error("SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.");
  }

  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass }
  });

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
    text: `Your OTP for password recovery is ${otp}. It is valid for 10 minutes.`,
    html
  });
}

async function isDeveloperEmail(email) {
  const user = await findUserAuthByEmail(email);
  const trust = await findTrustAuthByEmail(email);
  return Boolean(user || trust);
}

async function findTrustAuthByEmail(email) {
  const { data, error } = await supabase
    .from(TRUSTS_TABLE)
    .select(`id, name, ${TRUST_EMAIL_COLUMN}, ${TRUST_SECRET_CODE_COLUMN}`)
    .ilike(TRUST_EMAIL_COLUMN, email)
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data
    ? {
        source: "trust",
        id: data.id,
        trustId: data.id,
        email: data[TRUST_EMAIL_COLUMN],
        secretCode: data[TRUST_SECRET_CODE_COLUMN],
        trustName: data.name
      }
    : null;
}

async function findUserAuthByEmail(email) {
  const { data, error } = await supabase
    .from(USERS_TABLE)
    .select(`id, trust_id, ${USERS_EMAIL_COLUMN}, ${USERS_SECRET_CODE_COLUMN}`)
    .ilike(USERS_EMAIL_COLUMN, email)
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data
    ? {
        source: "user",
        id: data.id,
        trustId: data.trust_id,
        email: data[USERS_EMAIL_COLUMN],
        secretCode: data[USERS_SECRET_CODE_COLUMN]
      }
    : null;
}

async function findAuthIdentityByEmail(email) {
  return (await findUserAuthByEmail(email)) || (await findTrustAuthByEmail(email));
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

async function isValidDeveloperLogin(email, developerCode) {
  const identity = await findAuthIdentityByEmail(email);
  if (!identity) return null;

  if (!doesSecretCodeMatch(identity.secretCode, developerCode)) {
    return null;
  }

  return {
    id: identity.id,
    trustId: identity.trustId,
    source: identity.source
  };
}

async function getTrustsByIds(trustIds = []) {
  const normalizedIds = (trustIds || []).filter(Boolean);
  if (normalizedIds.length === 0) return [];

  const { data, error } = await supabase
    .from(TRUSTS_TABLE)
    .select("id, name")
    .in("id", normalizedIds);

  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return [];
  return data.map((row) => ({ id: row.id, name: row.name || "Assigned Trust" }));
}

async function getUserTrustIds(fallbackTrustId) {
  return fallbackTrustId ? [fallbackTrustId] : [];
}

export async function requestOtp(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ success: false, message: "email is required" });
    }

    const identity = await findAuthIdentityByEmail(email);
    if (!identity) {
      return res.status(404).json({
        success: false,
        message: "User email not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Proceed to secret code verification",
      data: { email, isDeveloperEmail: true }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function developerLogin(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const developerCode = String(req.body?.developerCode || "").trim();

    if (!email || !developerCode) {
      return res.status(400).json({
        success: false,
        message: "email and developerCode are required"
      });
    }

    const validUser = await isValidDeveloperLogin(email, developerCode);
    if (!validUser) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or secret code"
      });
    }

    const trustIds = await getUserTrustIds(validUser.trustId);
    const trusts = await getTrustsByIds(trustIds);
    const primaryTrust = trusts[0] || null;

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        email,
        userId: validUser.id,
        trustId: primaryTrust?.id || validUser.trustId || null,
        trusts,
        sessionToken: crypto.randomBytes(24).toString("hex"),
        isDeveloperLogin: true,
        authSource: validUser.source
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: getPublicErrorMessage(error) });
  }
}

export async function verifyOtp(req, res) {
  return res.status(501).json({
    success: false,
    message: "OTP verification is disabled in this feature"
  });
}

export async function requestPasswordResetOtp(req, res) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ success: false, message: "email is required" });
    }

    const identity = await findAuthIdentityByEmail(email);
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

    const identity = await findAuthIdentityByEmail(email);
    if (!identity) {
      return res.status(404).json({
        success: false,
        message: "User email not found"
      });
    }

    const tableName = identity.source === "trust" ? TRUSTS_TABLE : USERS_TABLE;
    const emailColumn = identity.source === "trust" ? TRUST_EMAIL_COLUMN : USERS_EMAIL_COLUMN;
    const secretCodeColumn = identity.source === "trust" ? TRUST_SECRET_CODE_COLUMN : USERS_SECRET_CODE_COLUMN;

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
