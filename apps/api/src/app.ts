import express from "express";
import fs from "fs";
import path from "path";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { config } from "./config/env.js";
import { authRouter } from "./modules/auth/auth.router.js";
import { usersRouter } from "./modules/users/users.router.js";
import { auditRouter } from "./modules/audit/audit.router.js";
import { roomsRouter } from "./modules/rooms/rooms.router.js";
import { reservationsRouter } from "./modules/reservations/reservations.router.js";
import { checkinRouter } from "./modules/checkin/checkin.router.js";
import { ordersRouter } from "./modules/orders/orders.router.js";
import { alarmsRouter } from "./modules/alarms/alarms.router.js";
import { guestRouter } from "./modules/guest/guest.router.js";
import { checkoutRouter } from "./modules/checkout/checkout.router.js";
import { staffRouter } from "./modules/staff/staff.router.js";
import { websiteRouter } from "./modules/integrations/website.router.js";
import { reportsRouter } from "./modules/reports/reports.router.js";
import { onlineBookingsRouter } from "./modules/online-bookings/online-bookings.router.js";
import { tablesRouter } from "./modules/tables/tables.router.js";
import { kitchenRouter } from "./modules/kitchen/kitchen.router.js";
import { kitchenDiagnosticsRouter } from "./modules/kitchen/kitchen.diagnostics.js";
import { APP_BUNDLE_VERSION } from "./modules/kitchen/kitchen.service.js";
import { housekeepingRouter } from "./modules/housekeeping/housekeeping.router.js";
import { devicesRouter } from "./modules/devices/devices.router.js";
import { settingsRouter } from "./modules/settings/settings.router.js";
import { menuSettingsRouter } from "./modules/menu/menu-settings.router.js";
import { printingRouter } from "./modules/printing/printing.router.js";
import { scanLabRouter } from "./modules/ocr/scan-lab.router.js";
import { emailRouter } from "./modules/email/email.router.js";
import { remindersRouter } from "./modules/reminders/checkout-reminders.router.js";
import { calendarRouter } from "./modules/calendar/calendar.router.js";
import { whatsappRouter } from "./modules/whatsapp/whatsapp.router.js";
import { floorsRouter } from "./modules/floors/floors.router.js";
import { routingRouter } from "./modules/routing/routing.router.js";
import { expensesRouter } from "./modules/expenses/expenses.router.js";
import { db } from "./db/client.js";

export const app = express();

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  xFrameOptions: { action: "deny" },
  xContentTypeOptions: true,
  hidePoweredBy: true,
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true }
}));

if (config.TRUST_PROXY_HOPS > 0) {
  app.set("trust proxy", config.TRUST_PROXY_HOPS);
}

const extraOrigins = config.CORS_EXTRA_ORIGINS.split(",").map(s => s.trim()).filter(Boolean);

const allowedOrigins = [
  config.CLIENT_ORIGIN,
  ...extraOrigins,
  "http://localhost:3000",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "capacitor://localhost",
  "http://localhost",
  "http://127.0.0.1",
  "http://192.168.0.100:5173",
  "http://192.168.0.100:4000"
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || config.NODE_ENV === "test") {
      callback(null, true);
    } else {
      try {
        const url = new URL(origin);
        if (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.startsWith("192.168.")) {
          return callback(null, true);
        }
      } catch {}
      callback(new Error(`CORS blocked for origin: ${origin}`));
    }
  },
  credentials: true
}));

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(cookieParser(config.SESSION_SECRET));

// Dedicated strict anti-brute force limiter for authentication
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.NODE_ENV === "test" || process.env.NODE_ENV === "development",
  message: { error: "Too many login attempts from this IP, please try again in 15 minutes." }
});
app.use("/api/v1/auth/login", authLimiter);

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => config.NODE_ENV === "test" || process.env.NODE_ENV === "development" || req.path.startsWith("/api/v1/guest"),
  message: { error: "Too many requests, please try again later." }
});
app.use(globalLimiter);

// Very high per-IP safety-net ceiling for guest portal ONLY (shared hotel WiFi); never used to identify or throttle guests
const guestSafetyNetIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.GUEST_IP_CEILING_MAX || 5000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests from hotel network, please try again shortly." }
});
app.use("/api/v1/guest", guestSafetyNetIpLimiter);

// Health check with UTC and IST timestamps
app.get("/health", (req, res) => {
  const now = new Date();
  const istString = now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  res.json({
    status: "healthy",
    uptime: process.uptime(),
    timestampUTC: now.toISOString(),
    timestampIST: istString,
    hotel: "Coastal View Luxury Stay & Dining"
  });
});

// Direct APK download with correct Android package MIME type
app.get("/download/staff.apk", (req, res) => {
  const candidates = [
    path.resolve(process.cwd(), "apps/staff-android/app/build/outputs/apk/release/app-release.apk"),
    path.resolve(process.cwd(), "../staff-android/app/build/outputs/apk/release/app-release.apk"),
    path.resolve(process.cwd(), "apps/staff-android/app/build/outputs/apk/debug/app-debug.apk"),
    path.resolve(process.cwd(), "../staff-android/app/build/outputs/apk/debug/app-debug.apk"),
    path.resolve(process.cwd(), "../../apps/staff-android/app/build/outputs/apk/release/app-release.apk"),
    path.resolve(process.cwd(), "../../apps/staff-android/app/build/outputs/apk/debug/app-debug.apk")
  ];
  const apkPath = candidates.find(c => fs.existsSync(c));
  if (!apkPath) {
    return res.status(404).send("APK build not found");
  }
  res.setHeader("Content-Type", "application/vnd.android.package-archive");
  res.setHeader("Content-Disposition", 'attachment; filename="coastal-staff.apk"');
  res.sendFile(apkPath);
});

// Public Settings
app.get("/api/v1/settings/public", (req, res) => {
  const settings = db.getSettings();
  const settingsObj: Record<string, any> = {};
  for (const s of settings) {
    try {
      settingsObj[s.key] = JSON.parse(s.value);
    } catch {
      settingsObj[s.key] = s.value;
    }
  }
  res.json({ settings: settingsObj });
});

// Never serve stale cached data for API endpoints and expose bundle version for WebView cache checks
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-App-Bundle-Version", APP_BUNDLE_VERSION);
  next();
});

// Module routes
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", usersRouter);
app.use("/api/v1/audit", auditRouter);
app.use("/api/v1/rooms", roomsRouter);
app.use("/api/v1/reservations", reservationsRouter);
app.use("/api/v1/checkin", checkinRouter);
app.use("/api/v1/orders", ordersRouter);
app.use("/api/v1/alarms", alarmsRouter);
app.use("/api/v1/guest", guestRouter);
app.use("/api/v1/checkout", checkoutRouter);
app.use("/api/v1/staff", staffRouter);
app.use("/api/v1/integrations/website", websiteRouter);
app.use("/api/v1/reports", reportsRouter);
app.use("/api/v1/online-bookings", onlineBookingsRouter);
app.use("/api/v1/tables", tablesRouter);
app.use("/api/v1/kitchen", kitchenRouter);
app.use("/api/v1/dev", kitchenDiagnosticsRouter);
app.use("/api/v1/housekeeping", housekeepingRouter);
app.use("/api/v1/devices", devicesRouter);
app.use("/api/devices", devicesRouter);
app.use("/api/v1/settings/menu", menuSettingsRouter);
app.use("/api/v1/settings", settingsRouter);
app.use("/api/v1/printing", printingRouter);
app.use("/api/v1/scan-lab", scanLabRouter);
app.use("/api/v1/email", emailRouter);
app.use("/api/v1/calendar", calendarRouter);
app.use("/api/v1/reminders", remindersRouter);
app.use("/api/v1/whatsapp", whatsappRouter);
app.use("/api/v1/floors", floorsRouter);
app.use("/api/v1/expenses", expensesRouter);
app.use("/api/v1/routing", routingRouter);

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});
