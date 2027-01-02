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
import { reportExclusionsRouter } from "./modules/reports/report-exclusions.router.js";
import { onlineBookingsRouter } from "./modules/online-bookings/online-bookings.router.js";
import { tablesRouter } from "./modules/tables/tables.router.js";
import { waiterRouter } from "./modules/waiter/waiter.router.js";
import { kitchenRouter } from "./modules/kitchen/kitchen.router.js";
import { kitchenDiagnosticsRouter } from "./modules/kitchen/kitchen.diagnostics.js";
import { verifyLabRouter } from "./modules/dev/verify-lab.router.js";
import { jobDiagnosticsRouter } from "./modules/dev/job-diagnostics.router.js";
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
import { inventoryRouter } from "./modules/inventory/inventory.router.js";
import {
  groupBookingsRouter,
  companiesRouter,
  publicRoomingListRouter,
  kitchenGroupMealsRouter,
  publicVerifyInvoiceRouter,
  publicMemberUploadRouter
} from "./modules/group-bookings/group-bookings.router.js";
import { db } from "./db/client.js";
import { checkPostgresHealth } from "./db/pg-health.js";
import { requireAuth } from "./middleware/auth.js";
import { monitoringRouter, publicStatusRouter } from "./modules/monitoring/monitoring.router.js";
import {
  getRuntimeMetrics,
  isSafeModeActive,
  recordHttpSample,
  recordIncident
} from "./modules/monitoring/runtime-health.service.js";

export const app = express();

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  xFrameOptions: { action: "deny" },
  xContentTypeOptions: true,
  hidePoweredBy: true,
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: false }
}));

if (config.TRUST_PROXY_HOPS > 0) {
  app.set("trust proxy", config.TRUST_PROXY_HOPS);
}

// Enforce X-Robots-Tag: noindex on staff, portal, API, and unlaunched public web hosts
app.use((req, res, next) => {
  const host = (req.hostname || "").toLowerCase();
  const isPublicLaunchedSite =
    config.SITE_LAUNCHED &&
    config.PUBLIC_WEB_HOST &&
    (host === config.PUBLIC_WEB_HOST.toLowerCase() || host === `www.${config.PUBLIC_WEB_HOST.toLowerCase()}`);

  if (config.NODE_ENV === "production" && !isPublicLaunchedSite) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  next();
});

// Host-based separation: block staff API endpoints when accessed via guest portal host
const STAFF_ONLY_PREFIXES = [
  "/api/v1/auth",
  "/api/v1/users",
  "/api/v1/audit",
  "/api/v1/rooms",
  "/api/v1/reservations",
  "/api/v1/checkin",
  "/api/v1/checkout",
  "/api/v1/staff",
  "/api/v1/reports",
  "/api/v1/online-bookings",
  "/api/v1/tables",
  "/api/v1/kitchen",
  "/api/v1/housekeeping",
  "/api/v1/devices",
  "/api/devices",
  "/api/v1/settings",
  "/api/v1/printing",
  "/api/v1/scan-lab",
  "/api/v1/email",
  "/api/v1/calendar",
  "/api/v1/reminders",
  "/api/v1/whatsapp",
  "/api/v1/floors",
  "/api/v1/expenses",
  "/api/v1/routing",
  "/api/v1/inventory",
  "/api/v1/group-bookings",
  "/api/v1/companies"
];

app.use((req, res, next) => {
  if (config.PORTAL_HOST && (req.hostname || "").toLowerCase() === config.PORTAL_HOST.toLowerCase()) {
    if (STAFF_ONLY_PREFIXES.some(p => req.path.startsWith(p))) {
      return res.status(403).json({ error: "Staff endpoints are not accessible from the guest portal host." });
    }
  }
  next();
});

const extraOrigins = config.CORS_EXTRA_ORIGINS.split(",").map(s => s.trim()).filter(Boolean);
const devOrigins = config.NODE_ENV === "production"
  ? []
  : [
      "http://localhost:3000",
      "http://localhost:5173",
      "http://localhost:5174",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:5173",
      "http://127.0.0.1:5174",
      "capacitor://localhost",
      "http://localhost",
      "http://127.0.0.1"
    ];

const allowedOrigins = [
  config.CLIENT_ORIGIN,
  ...extraOrigins,
  ...devOrigins
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || config.NODE_ENV === "test") {
      callback(null, true);
    } else {
      if (config.NODE_ENV !== "production") {
        try {
          const url = new URL(origin);
          if (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.startsWith("192.168.")) {
            return callback(null, true);
          }
        } catch {}
      }
      callback(new Error(`CORS blocked for origin: ${origin}`));
    }
  },
  credentials: true
}));

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));
app.use(cookieParser(config.SESSION_SECRET));

// Dedicated strict anti-brute force limiter for authentication (skips successful logins)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX || 300),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.NODE_ENV === "test" || process.env.NODE_ENV === "development",
  message: { error: "Too many login attempts from this IP, please try again in 15 minutes." }
});
app.use("/api/v1/auth/login", authLimiter);

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.GLOBAL_RATE_LIMIT_MAX || 25000),
  keyGenerator: (req) => String(req.cookies?.coastal_session || req.ip || "unknown"),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) =>
    config.NODE_ENV === "test" ||
    process.env.NODE_ENV === "development" ||
    !req.path.startsWith("/api/") ||
    req.path.startsWith("/api/v1/guest") ||
    req.path.endsWith("/stream"),
  message: { error: "Too many requests, please try again later." }
});
app.use(globalLimiter);

// Very high per-IP safety-net ceiling for guest portal ONLY (shared hotel WiFi); never used to identify or throttle guests
const guestSafetyNetIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.GUEST_IP_CEILING_MAX || 20000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests from hotel network, please try again shortly." }
});
app.use("/api/v1/guest", guestSafetyNetIpLimiter);

// Health check (liveness) with UTC and IST timestamps + build version stamp + runtime health
app.get("/health", (req, res) => {
  const now = new Date();
  const istString = now.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  const metrics = getRuntimeMetrics();
  res.json({
    status: "healthy",
    version: config.APP_BUILD_VERSION || APP_BUNDLE_VERSION,
    uptime: process.uptime(),
    timestampUTC: now.toISOString(),
    timestampIST: istString,
    safeMode: metrics.safeMode,
    lastRestartReason: metrics.lastRestartReason,
    heapUsedMb: metrics.memory.heapUsedMb,
    eventLoopLagP99Ms: metrics.eventLoopLagP99Ms,
    sseClients: metrics.sseClients,
    hotel: "Coastal View Luxury Stay & Dining"
  });
});

// Readiness check (database, queue, storage, worker heartbeat)
app.get("/ready", async (req, res) => {
  const dbCheck = config.DATABASE_DIALECT === "postgres"
    ? await checkPostgresHealth()
    : { ok: true, mode: "local-test" };

  let storageOk = true;
  try {
    const vaultDir = path.resolve(process.cwd(), "vault");
    fs.mkdirSync(vaultDir, { recursive: true });
    fs.accessSync(vaultDir, fs.constants.W_OK);
  } catch {
    storageOk = false;
  }

  const metrics = getRuntimeMetrics();
  const ready = dbCheck.ok && storageOk && metrics.worker.healthy;
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    version: config.APP_BUILD_VERSION || APP_BUNDLE_VERSION,
    safeMode: metrics.safeMode,
    checks: {
      database: dbCheck,
      queue: { mode: config.ENABLE_PGBOSS ? "pg-boss" : "in-process" },
      worker: metrics.worker,
      storage: { ok: storageOk }
    }
  });
});

function findStaffApkPath(): string | undefined {
  const candidates = [
    path.resolve(process.cwd(), "apps/api/assets/staff.apk"),
    path.resolve(process.cwd(), "assets/staff.apk"),
    path.resolve(process.cwd(), "../assets/staff.apk"),
    path.resolve(process.cwd(), "apps/staff-android/app/build/outputs/apk/release/app-release.apk"),
    path.resolve(process.cwd(), "../staff-android/app/build/outputs/apk/release/app-release.apk"),
    path.resolve(process.cwd(), "apps/staff-android/app/build/outputs/apk/debug/app-debug.apk"),
    path.resolve(process.cwd(), "../staff-android/app/build/outputs/apk/debug/app-debug.apk"),
    path.resolve(process.cwd(), "../../apps/staff-android/app/build/outputs/apk/release/app-release.apk"),
    path.resolve(process.cwd(), "../../apps/staff-android/app/build/outputs/apk/debug/app-debug.apk")
  ];
  return candidates.find(c => fs.existsSync(c));
}

function getLatestStaffAppVersion(): { versionCode: number; versionName: string } {
  const gradleCandidates = [
    path.resolve(process.cwd(), "apps/staff-android/app/build.gradle.kts"),
    path.resolve(process.cwd(), "../staff-android/app/build.gradle.kts"),
    path.resolve(process.cwd(), "../../apps/staff-android/app/build.gradle.kts")
  ];
  const gradlePath = gradleCandidates.find(c => fs.existsSync(c));
  let versionCode = Number(process.env.STAFF_APP_VERSION_CODE || 2);
  let versionName = process.env.STAFF_APP_VERSION_NAME || "1.0.2";
  if (gradlePath) {
    try {
      const txt = fs.readFileSync(gradlePath, "utf8");
      const codeMatch = txt.match(/versionCode\s*=\s*(\d+)/);
      const nameMatch = txt.match(/versionName\s*=\s*"([^"]+)"/);
      if (codeMatch) versionCode = Number(codeMatch[1]);
      if (nameMatch) versionName = nameMatch[1];
    } catch {
      // ignore read errors
    }
  }
  return { versionCode, versionName };
}

// Public app version endpoint for Android in-app online updater & dataEpoch cache sync
app.get("/api/v1/app/version", (_req, res) => {
  const apkPath = findStaffApkPath();
  const { versionCode, versionName } = getLatestStaffAppVersion();
  const dataEpoch = Number(db.getSettingValue<number>("data_epoch", 1)) || 1;
  res.json({
    versionCode,
    versionName,
    apkAvailable: Boolean(apkPath),
    downloadUrl: "/download/staff.apk",
    dataEpoch
  });
});

// Direct APK download with correct Android package MIME type
app.get("/download/staff.apk", (_req, res) => {
  const apkPath = findStaffApkPath();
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

// Never serve stale cached data for API endpoints and expose bundle version + safe-mode headers
app.use("/api", (req, res, next) => {
  res.on("finish", () => recordHttpSample(res.statusCode));
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-App-Bundle-Version", APP_BUNDLE_VERSION);
  res.setHeader("X-Data-Epoch", String(Number(db.getSettingValue<number>("data_epoch", 1)) || 1));
  if (isSafeModeActive()) {
    res.setHeader("X-Safe-Mode", "true");
  }
  next();
});

// Safe Mode load-shedding for heavy analytics/reports while keeping core PMS, orders, payments & alarms alive
app.use("/api/v1/reports", (_req, res, next) => {
  if (isSafeModeActive()) {
    return res.status(503).json({
      error: "Safe Mode is active due to high load. Heavy reports are temporarily paused while check-in, orders, payments, and alarms remain active."
    });
  }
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
app.use("/api/v1/report-exclusions", reportExclusionsRouter);
app.use("/api/v1/online-bookings", onlineBookingsRouter);
app.use("/api/v1/tables", tablesRouter);
app.use("/api/v1/waiter", waiterRouter);
app.use("/api/v1/kitchen", kitchenRouter);
app.use("/api/v1/inventory", inventoryRouter);
app.use("/api/v1/dev", kitchenDiagnosticsRouter);
app.use("/api/v1/dev", jobDiagnosticsRouter);
if (config.NODE_ENV !== "production" && process.env.ENABLE_DEV_VERIFY_LAB !== "false") {
  app.use("/api/v1/dev", verifyLabRouter);
}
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
app.use("/api/v1/group-bookings", groupBookingsRouter);
app.use("/api/v1/companies", companiesRouter);
app.use("/api/v1/public/rooming-list", publicRoomingListRouter);
app.use("/api/v1/public/verify-invoice", publicVerifyInvoiceRouter);
app.use("/api/v1/public/member-upload", publicMemberUploadRouter);
app.use("/api/v1/public/status", publicStatusRouter);
app.use("/api/v1/monitoring", monitoringRouter);
app.use("/api/v1/kitchen/group-meals", kitchenGroupMealsRouter);

// Single-server static frontend serving (used on Hostinger Node.js & Windows Cloudflare Tunnel).
// Disable explicitly with SERVE_WEB_DIST=false if Nginx serves static assets separately.
if (config.NODE_ENV !== "test" && process.env.SERVE_WEB_DIST !== "false") {
  const entryDir = process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : process.cwd();
  const webDistCandidates = [
    path.resolve(process.cwd(), "apps/web/dist"),
    path.resolve(entryDir, "../../web/dist"),
    path.resolve(process.cwd(), "../web/dist")
  ];
  const webDistDir = webDistCandidates.find(dir => fs.existsSync(path.join(dir, "index.html")));
  if (webDistDir) {
    const webIndexHtml = path.join(webDistDir, "index.html");
    app.use((req, res, next) => {
      if (config.API_HOST && (req.hostname || "").toLowerCase() === config.API_HOST.toLowerCase()) {
        return next();
      }
      return express.static(webDistDir, {
        index: false,
        setHeaders: (staticRes, filePath) => {
          if (filePath.endsWith("index.html")) {
            staticRes.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
            staticRes.setHeader("Pragma", "no-cache");
          }
        }
      })(req, res, next);
    });
    app.get("*", (req, res, next) => {
      if (
        (config.API_HOST && (req.hostname || "").toLowerCase() === config.API_HOST.toLowerCase()) ||
        req.path.startsWith("/api") ||
        req.path === "/health" ||
        req.path === "/ready" ||
        req.path.startsWith("/download")
      ) {
        return next();
      }
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      return res.sendFile(webIndexHtml);
    });
  }
}

app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("Unhandled error:", err);
  recordIncident({
    startedAt: new Date().toISOString(),
    severity: "critical",
    component: "express_route",
    cause: `${req.method} ${req.path}: ${err?.message || "Internal server error"}`
  });
  if (res.headersSent) return;
  res.status(err?.status || 500).json({ error: "Internal server error" });
});
