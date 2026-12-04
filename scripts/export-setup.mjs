#!/usr/bin/env node
/**
 * Neon / Postgres Setup-Only Export (Option B)
 * Exports ONLY KEEP tables/collections using RESET_REGISTRY so a fresh Neon branch
 * can be seeded cleanly without any test activity.
 */
import fs from "fs";
import path from "path";
import { RESET_REGISTRY, resolveActionForPreset } from "../apps/api/src/db/reset-registry.ts";
import { MemoryDbClient } from "../apps/api/src/db/client.ts";

const dataFile = process.argv[2] || path.resolve(process.cwd(), process.env.DATA_FILE || "apps/api/coastal_view.dev.json");
const outFile = process.argv[3] || path.resolve(process.cwd(), `backups/setup-export-${Date.now()}.json`);

const client = new MemoryDbClient(dataFile);

const exported = {};
for (const entry of RESET_REGISTRY) {
  if (!entry.jsonKey) continue;
  if (resolveActionForPreset(entry, "keep-setup") === "KEEP") {
    let val = client.data[entry.jsonKey];
    if (entry.jsonKey === "users" && Array.isArray(val)) {
      val = val.filter(u => !String(u.id).startsWith("demo_") && !String(u.email).endsWith("@demo.local"));
    }
    exported[entry.jsonKey] = val;
  }
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(exported, null, 2), "utf8");
console.log(`Exported KEEP setup collections to ${outFile}`);
