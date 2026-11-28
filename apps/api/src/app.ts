import express from "express";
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
import { db } from "./db/client.js";

export const app = express();

app.use(helmet({
  contentSecurityPolicy: false
}));

app.use(cors({
  origin: config.CLIENT_ORIGIN,
  credentials: true
}));

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(cookieParser(config.SESSION_SECRET));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later." }
});
app.use(globalLimiter);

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

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});
