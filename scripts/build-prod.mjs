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
const tscBin = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
if (!fs.existsSync(tscBin)) {
  console.log("[build:prod] Build toolchain missing (devDependencies skipped); installing with --include=dev...");
  execSync("npm install --include=dev --no-audit --no-fund", {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "development" }
  });
}

execSync("npm run build --workspaces", {
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_ENABLE_DEV_ROLE_SWITCHER: "false",
    APP_BUILD_VERSION: buildVersion
  }
});

const meta = {
  version: buildVersion,
  gitSha,
  builtAtUTC: new Date().toISOString()
};
fs.writeFileSync(path.join(root, "dist-meta.json"), JSON.stringify(meta, null, 2), "utf8");
console.log(`[build:prod] Complete. Wrote dist-meta.json (${buildVersion}).`);
