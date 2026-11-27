import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import authRoutes from "./routes/authRoutes.js";
import aabRoutes from "./routes/aabRoutes.js";
import achievementsRoutes from "./routes/achievementsRoutes.js";
import appDisplayRoutes from "./routes/appDisplay.js";
import attributesRoutes from "./routes/attributes.js";
import catalogRoutes from "./routes/catalog.js";
import contactTrustRoutes from "./routes/contactTrustRoutes.js";
import donationsRoutes from "./routes/donationsRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import directoryDisplayRoutes from "./routes/directoryDisplayRoutes.js";
import categoriesRoutes from "./routes/categories.js";
import executiveBodyRoutes from "./routes/executiveBodyRoutes.js";
import eventsRoutes from "./routes/eventsRoutes.js";
import facilitiesRoutes from "./routes/facilitiesRoutes.js";
import galleryRoutes from "./routes/galleryRoutes.js";
import homeActionsRoutes from "./routes/homeActionsRoutes.js";
import marqueeRoutes from "./routes/marqueeRoutes.js";
import memberProfileRoutes from "./routes/memberProfileRoutes.js";
import menuActionsRoutes from "./routes/menuActionsRoutes.js";
import moduleFlagsRoutes from "./routes/moduleFlagsRoutes.js";
import noticeboardRoutes from "./routes/noticeboardRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import pageTrackingRoutes from "./routes/pageTrackingRoutes.js";
import permissionsRoutes from "./routes/permissionsRoutes.js";
import playReleaseRoutes from "./routes/playReleaseRoutes.js";
import iosReleaseRoutes from "./routes/iosReleaseRoutes.js";
import { ensureFeatureBuckets } from "./services/storageBucketService.js";
import sponsorRoutes from "./routes/sponsorRoutes.js";
import marketingAccountsRoutes from "./routes/marketingAccountsRoutes.js";
import productsRoutes from "./routes/products.js";
import purchasesRoutes from "./routes/purchases.js";
import quickActionsRoutes from "./routes/quickActionsRoutes.js";
import themeRoutes from "./routes/themeRoutes.js";
import trustRoutes from "./routes/trustRoutes.js";
import collaboratorsRoutes from "./routes/collaboratorsRoutes.js";

dotenv.config();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const app = express();
const port = process.env.PORT || 5000;
const defaultAllowedOrigins = [
  "http://localhost:5173",
  "https://user-test.teiltd.in",
  "https://app-test.teiltd.in",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://127.0.0.1:5175"
];

const configuredOrigins = String(process.env.CLIENT_ORIGIN || "")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

const allowedOrigins = [...new Set([...configuredOrigins, ...defaultAllowedOrigins])];

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Accept", "Origin", "X-Requested-With", "X-User-Id"],
  optionsSuccessStatus: 204
};

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Vary", "Origin");
    res.header("Access-Control-Allow-Credentials", "true");
  }
  res.header("Access-Control-Allow-Methods", corsOptions.methods.join(", "));
  res.header("Access-Control-Allow-Headers", corsOptions.allowedHeaders.join(", "));

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.use(cors(corsOptions));
app.use(express.json({ limit: "50mb" }));

app.get("/api/health", (req, res) => {
  res.status(200).json({ success: true, message: "Backend is running" });
});

app.use("/api/trusts", trustRoutes);
app.use("/api/collaborators", collaboratorsRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/achievements", achievementsRoutes);
app.use("/api/app-display", appDisplayRoutes);
app.use("/api/attributes", attributesRoutes);
app.use("/api/catalog-snapshot", catalogRoutes);
app.use("/api/categories", categoriesRoutes);
app.use("/api/contact-trust", contactTrustRoutes);
app.use("/api/donations", donationsRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/aab", aabRoutes);
app.use("/api/play-release", playReleaseRoutes);
app.use("/api/ios-release", iosReleaseRoutes);
app.use("/api/directory-display", directoryDisplayRoutes);
app.use("/api/executive-body", executiveBodyRoutes);
app.use("/api/events", eventsRoutes);
app.use("/api/facilities", facilitiesRoutes);
app.use("/api/marquee-updates", marqueeRoutes);
app.use("/api/member-profile", memberProfileRoutes);
app.use("/api/menu-actions", menuActionsRoutes);
app.use("/api/gallery", galleryRoutes);
app.use("/api/home-actions", homeActionsRoutes);
app.use("/api/sponsors", sponsorRoutes);
app.use("/api/marketing-accounts", marketingAccountsRoutes);
app.use("/api/themes", themeRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/noticeboard", noticeboardRoutes);
app.use("/api/page-tracking", pageTrackingRoutes);
app.use("/api/permissions", permissionsRoutes);
app.use("/api/module-flags", moduleFlagsRoutes);
app.use("/api/products", productsRoutes);
app.use("/api/purchases", purchasesRoutes);
app.use("/api/quick-actions", quickActionsRoutes);

async function startServer() {
  try {
    await ensureFeatureBuckets();
  } catch (error) {
    console.warn("Storage bucket initialization warning:", error.message);
  }

  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

startServer();
