import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";
import { config } from "../config/env.js";

// Initialize SQLite for local tests and standalone development
const sqlite = new Database(config.NODE_ENV === "test" ? ":memory:" : config.SQLITE_PATH);
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite, { schema });
export { sqlite };
