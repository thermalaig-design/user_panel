import { changePasswordByEmail } from "../services/authService.js";
import { supabase } from "../config/supabaseClient.js";
import crypto from "crypto";

const TRUSTS_TABLE = process.env.TRUSTS_TABLE || "Trust";
const TRUST_EMAIL_COLUMN = process.env.TRUST_DEVELOPER_EMAIL_COLUMN || "developer_email";
const USERS_TABLE = process.env.USERS_TABLE || "users";
const USERS_EMAIL_COLUMN = process.env.USERS_EMAIL_COLUMN || "email";
const USERS_SECRET_CODE_COLUMN = process.env.USERS_SECRET_CODE_COLUMN || "secret_code";

async function isDeveloperEmail(email) {
  const { data, error } = await supabase
    .from(USERS_TABLE)
    .select("id")
    .ilike(USERS_EMAIL_COLUMN, email)
    .limit(1);

  if (error) throw new Error(error.message);
  return Boolean(data && data.length > 0);
}

async function isTrustDeveloperEmail(email) {
  const { data, error } = await supabase
    .from(TRUSTS_TABLE)
    .select("id")
    .ilike(TRUST_EMAIL_COLUMN, email)
    .limit(1);

  if (error) throw new Error(error.message);
  return Boolean(data && data.length > 0);
}

async function isValidDeveloperLogin(email, developerCode) {
  const { data, error } = await supabase
    .from(USERS_TABLE)
    .select(`id, trust_id, ${USERS_SECRET_CODE_COLUMN}`)
    .ilike(USERS_EMAIL_COLUMN, email)
    .limit(1);

  if (error) throw new Error(error.message);
  if (!data || data.length === 0) return null;
  const row = data[0] || {};
  const inputCode = String(developerCode || "").trim();
  const inputNumeric = /^\d+$/.test(inputCode) ? Number(inputCode) : null;
  const storedCodes = [row?.[USERS_SECRET_CODE_COLUMN]]
    .map((code) => String(code ?? "").trim())
    .filter(Boolean);

  const matched = storedCodes.some((storedCode) => {
    if (storedCode === inputCode) return true;
    if (!/^\d+$/.test(storedCode) || inputNumeric === null) return false;
    return Number(storedCode) === inputNumeric;
  });

  if (!matched) {
    return null;
  }

  return {
    id: row.id,
    trustId: row.trust_id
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

    const isTrustDeveloper = await isTrustDeveloperEmail(email);
    if (isTrustDeveloper) {
      return res.status(403).json({
        success: false,
        message: "This is a developer/admin email. Please use admin login."
      });
    }

    const isDeveloper = await isDeveloperEmail(email);
    if (!isDeveloper) {
      return res.status(404).json({
        success: false,
        message: "User email not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Proceed to secret code verification",
      data: { email, isDeveloperEmail: isDeveloper }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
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

    const isTrustDeveloper = await isTrustDeveloperEmail(email);
    if (isTrustDeveloper) {
      return res.status(403).json({
        success: false,
        message: "This is a developer/admin email. Please use admin login."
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
        isDeveloperLogin: true
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
}

export async function verifyOtp(req, res) {
  return res.status(501).json({
    success: false,
    message: "OTP verification is disabled in this feature"
  });
}

export async function requestPasswordResetOtp(req, res) {
  return res.status(400).json({
    success: false,
    message: "OTP flow disabled. Use direct secret code reset."
  });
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

    const numericSecretCode = Number(newSecretCode);
    const usersUpdate = await supabase
      .from(USERS_TABLE)
      .update({ [USERS_SECRET_CODE_COLUMN]: numericSecretCode })
      .ilike(USERS_EMAIL_COLUMN, email)
      .select("id")
      .limit(1);

    if (usersUpdate.error) {
      throw new Error(usersUpdate.error.message);
    }
    if (!usersUpdate.data || usersUpdate.data.length === 0) {
      return res.status(404).json({
        success: false,
        message: "User email not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Secret code updated successfully"
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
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
    return res.status(500).json({ success: false, message: error.message });
  }
}
