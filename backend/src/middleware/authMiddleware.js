import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "";

function getToken(req) {
  const header = String(req.headers.authorization || "").trim();
  if (!header) return "";
  const [scheme, token] = header.split(/\s+/);
  if (String(scheme || "").toLowerCase() !== "bearer" || !token) return "";
  return token.trim();
}

export function requireAuth(req, res, next) {
  const token = getToken(req);
  if (!token) {
    return res.status(401).json({ success: false, message: "Authentication required" });
  }

  if (!JWT_SECRET) {
    return res.status(500).json({ success: false, message: "JWT_SECRET is not configured" });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    // Short-lived trust-selection challenge tokens are signed with the same
    // secret but must never be usable as a full session token elsewhere.
    if (decoded?.purpose) {
      return res.status(401).json({ success: false, message: "Authentication required" });
    }
    req.auth = decoded;
    return next();
  } catch {
    return res.status(401).json({ success: false, message: "Session expired. Please login again." });
  }
}

