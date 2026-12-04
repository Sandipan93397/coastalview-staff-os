#!/usr/bin/env node
/**
 * Neon / Postgres Setup-Only Import (Option B)
 * Imports a setup-only snapshot into a fresh target data file / database.
 */
import fs from "fs";
import path from "path";
import { MemoryDbClient } from "../apps/api/src/db/client.ts";

const inFile = process.argv[2];
const targetDataFile = process.argv[3] || path.resolve(process.cwd(), process.env.DATA_FILE || "apps/api/coastal_view.dev.json");
if (!inFile || !fs.existsSync(inFile)) {
  console.error("Usage: node scripts/import-setup.mjs <setup-export.json> [targetDataFile]");
  process.exit(1);
}

const snapshot = JSON.parse(fs.readFileSync(inFile, "utf8"));
const client = new MemoryDbClient(targetDataFile);
for (const [k, v] of Object.entries(snapshot)) {
  client.data[k] = v;
}
client.save();
console.log(`Imported setup snapshot into ${targetDataFile}`);
