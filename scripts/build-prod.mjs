#!/usr/bin/env node
/**
 * Production build script for Coastal View OS (API, Web App, Guest Portal)
 * Stamps git commit + UTC build timestamp into dist-meta.json.
 */
import { execSync } from "child_process";
import fs from "fs";
import path from "path";

const root = process.cwd();
let gitSha = "unknown";
try {
  gitSha = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
} catch {}

const buildVersion = `${gitSha}-${new Date().toISOString().replace(/[:.]/g, "-")}`;
console.log(`[build:prod] Building Coastal View OS version ${buildVersion}...`);

// PaaS builders (e.g. Hostinger) often set NODE_ENV=production during `npm install`,
// which skips devDependencies (typescript, vite, @types/*). Ensure build tools exist before compiling.
execSync("node scripts/ensure-build-tools.mjs", { stdio: "inherit" });

execSync("npm run build --workspaces", {
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_ENABLE_DEV_ROLE_SWITCHER: "false",
    APP_BUILD_VERSION: buildVersion
  }
});

// Ensure reset-test-data tool is absent from production build artifacts
for (const rel of [
  "apps/api/dist/tools/reset-test-data.js",
  "apps/api/dist/tools/reset-test-data.d.ts",
  "apps/api/dist/tools/reset-test-data.js.map"
]) {
  const target = path.join(root, rel);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
}

const meta = {
  version: buildVersion,
  gitSha,
  builtAtUTC: new Date().toISOString()
};
fs.writeFileSync(path.join(root, "dist-meta.json"), JSON.stringify(meta, null, 2), "utf8");
console.log(`[build:prod] Complete. Wrote dist-meta.json (${buildVersion}).`);
