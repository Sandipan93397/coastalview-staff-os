#!/usr/bin/env node
import { execSync } from "child_process";
import fs from "fs";
import path from "path";

const root = process.cwd();
const binDir = path.join(root, "node_modules", ".bin");
const ext = process.platform === "win32" ? ".cmd" : "";
const tscBin = path.join(binDir, `tsc${ext}`);
const viteBin = path.join(binDir, `vite${ext}`);

if (!fs.existsSync(tscBin) || !fs.existsSync(viteBin)) {
  console.log("[prebuild] Missing build tools (tsc/vite); installing devDependencies...");
  execSync("npm install --include=dev --no-audit --no-fund", {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "development" }
  });
}
