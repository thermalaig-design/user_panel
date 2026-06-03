import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import authRoutes from "./routes/authRoutes.js";
import contactTrustRoutes from "./routes/contactTrustRoutes.js";
import galleryRoutes from "./routes/galleryRoutes.js";
import marqueeRoutes from "./routes/marqueeRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import sponsorRoutes from "./routes/sponsorRoutes.js";
import trustRoutes from "./routes/trustRoutes.js";

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, ".env") });

const app = express();
const port = process.env.PORT || 5000;
const allowedOrigins = String(
  process.env.CLIENT_ORIGIN || "http://localhost:5173,http://localhost:5175"
)
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    }
  })
);
app.use(express.json());

app.get("/api/health", (req, res) => {
  res.status(200).json({ success: true, message: "Backend is running" });
});

app.use("/api/trusts", trustRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/contact-trust", contactTrustRoutes);
app.use("/api/marquee-updates", marqueeRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/sponsors", sponsorRoutes);
app.use("/api/notifications", notificationRoutes);

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
