import { z } from "zod";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";

export function parseBashEnvFile(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  let i = 0;
  const n = raw.length;
  while (i < n) {
    while (i < n && (raw[i] === " " || raw[i] === "\t" || raw[i] === "\r" || raw[i] === "\n")) i++;
    if (i >= n) break;
    if (raw[i] === "#") {
      while (i < n && raw[i] !== "\n") i++;
      continue;
    }
    const eq = raw.indexOf("=", i);
    const nl = raw.indexOf("\n", i);
    if (eq < 0 || (nl >= 0 && nl < eq)) {
      i = nl >= 0 ? nl + 1 : n;
      continue;
    }
    const key = raw.slice(i, eq).trim();
    i = eq + 1;
    while (i < n && (raw[i] === " " || raw[i] === "\t")) i++;
    let val = "";
    if (i < n && raw[i] === "'") {
      i++;
      while (i < n) {
        if (raw.slice(i, i + 4) === "'\\''") {
          val += "'";
          i += 4;
        } else if (raw[i] === "'") {
          i++;
          while (i < n && raw[i] !== "\n") i++;
          break;
        } else {
          val += raw[i++];
        }
      }
    } else if (i < n && raw[i] === "\"") {
      i++;
      while (i < n) {
        if (raw[i] === "\\" && i + 1 < n) {
          const next = raw[i + 1];
          val += next === "n" ? "\n" : next === "r" ? "\r" : next === "t" ? "\t" : next;
          i += 2;
        } else if (raw[i] === "\"") {
          i++;
          while (i < n && raw[i] !== "\n") i++;
          break;
        } else {
          val += raw[i++];
        }
      }
    } else {
      const end = raw.indexOf("\n", i);
      val = (end >= 0 ? raw.slice(i, end) : raw.slice(i)).trim();
      i = end >= 0 ? end + 1 : n;
    }
    if (key) result[key] = val;
  }
  return result;
}

// Load local .env first, then workspace root .env (e.g. when launched via `npm --prefix apps/api`)
for (const candidate of [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../../.env")
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
  }
}

// On Hostinger Node.js hosting (LSNODE_SOCKET), runtime environment configuration lives in hbuilds/config/.env
// using bash single-quote escaping (`'\''`). Load it directly so restarts immediately pick up changes.
if (process.env.LSNODE_SOCKET) {
  let realCwd = process.cwd();
  try {
    realCwd = fs.realpathSync(realCwd);
  } catch {}
  for (const candidate of [
    path.resolve(realCwd, "../../../config/.env"),
    path.resolve(process.cwd(), "../../config/.env")
  ]) {
    if (fs.existsSync(candidate)) {
      const parsedHostinger = parseBashEnvFile(fs.readFileSync(candidate, "utf8"));
      for (const [k, v] of Object.entries(parsedHostinger)) {
        process.env[k] = v;
      }
      break;
    }
  }
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  SESSION_SECRET: z.string().default("coastal-view-session-secret-at-least-32-chars-long"),
  DATABASE_URL: z.string().default("postgres://coastal_admin:coastal_secret_password@localhost:5432/coastal_view_db"),
  DATABASE_DIALECT: z.enum(["postgres", "sqlite"]).default("sqlite"),
  SQLITE_PATH: z.string().default("./coastal_view.sqlite"),
  ENABLE_DEV_ROLE_SWITCHER: z.preprocess(val => val === "true" || val === true, z.boolean()).default(false),

  // Tunnel / reverse-proxy deployment (e.g. Cloudflare Tunnel)
  // Data file for the JSON store. Use a separate file for the dev tunnel so test data never mixes with real data.
  DATA_FILE: z.string().default("./coastal_view.json"),
  // Comma-separated extra browser origins allowed by CORS (e.g. https://dev-app.hotelcoastalview.online)
  CORS_EXTRA_ORIGINS: z.string().default(""),
  // Number of reverse proxies in front of the API (cloudflared -> Vite proxy -> API = 2). 0 = none.
  TRUST_PROXY_HOPS: z.coerce.number().default(0),
  // Force the Secure flag on the session cookie (set true when served over HTTPS)
  COOKIE_SECURE: z.preprocess(val => val === "true" || val === true, z.boolean()).default(false),

  // Production host separation & build metadata
  SITE_LAUNCHED: z.preprocess(val => val === "true" || val === true, z.boolean()).default(false),
  STAFF_HOST: z.string().default(""),
  PORTAL_HOST: z.string().default(""),
  API_HOST: z.string().default(""),
  PUBLIC_WEB_HOST: z.string().default(""),
  APP_BUILD_VERSION: z.string().default(""),
  ENABLE_PGBOSS: z.preprocess(val => val === "true" || val === true, z.boolean()).default(false),

  // Outbound Email / SMTP Configuration
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: z.preprocess(val => val === "true" || val === true, z.boolean()).default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM_NAME: z.string().default("Hotel Coastal View Manage by Ani's"),
  MAIL_FROM_ADDRESS: z.string().optional(),
  MAIL_REPLY_TO: z.string().default("bookings@hotelcoastalview.online"),
  EMAIL_DAILY_CAP: z.coerce.number().default(500),
  EMAIL_RATE_PER_SECOND: z.coerce.number().default(2),
  EMAIL_DRY_RUN: z.preprocess(val => val === "true" || val === true, z.boolean()).default(false),
  REPORTS_OWNER_EMAIL: z.string().optional()
});

const parsed = EnvSchema.parse(process.env);

// Production guards
if (parsed.NODE_ENV === "production") {
  if (parsed.DATABASE_DIALECT !== "postgres") {
    throw new Error("FATAL: Production environment requires DATABASE_DIALECT=postgres (JSON/SQLite store is forbidden).");
  }
  if (process.env.DATA_FILE && process.env.DATA_FILE.trim() !== "") {
    throw new Error("FATAL: Production environment refuses to start when DATA_FILE is configured.");
  }
  if (parsed.DATABASE_URL.includes("coastal_secret_password")) {
    throw new Error("FATAL: Production environment cannot use default database password.");
  }
  if (parsed.SESSION_SECRET.includes("coastal-view-session-secret-at-least-32-chars-long") || parsed.SESSION_SECRET.length < 32) {
    throw new Error("FATAL: Production environment requires a strong, unique SESSION_SECRET (32+ chars).");
  }
  if (parsed.SMTP_HOST) {
    const hostLower = parsed.SMTP_HOST.toLowerCase();
    const catcherHosts = ["localhost", "127.0.0.1", "mailpit", "mailhog", "smtp4dev"];
    if (catcherHosts.some(catcher => hostLower.includes(catcher))) {
      throw new Error(`FATAL: Production environment cannot use local development mail catcher (${parsed.SMTP_HOST}) as SMTP_HOST`);
    }
  }
}

export const config = parsed;
