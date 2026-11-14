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
    req.auth = jwt.verify(token, JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ success: false, message: "Session expired. Please login again." });
  }
}

