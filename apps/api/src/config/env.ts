import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),
  SESSION_SECRET: z.string().default("coastal-view-session-secret-at-least-32-chars-long"),
  DATABASE_URL: z.string().default("postgres://coastal_admin:coastal_secret_password@localhost:5432/coastal_view_db"),
  DATABASE_DIALECT: z.enum(["postgres", "sqlite"]).default("sqlite"),
  SQLITE_PATH: z.string().default("./coastal_view.sqlite")
});

export const config = EnvSchema.parse(process.env);
