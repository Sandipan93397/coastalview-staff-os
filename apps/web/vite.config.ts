const apiTarget = process.env.VITE_API_URL || "http://localhost:4000";
// Hostnames allowed to reach the dev/preview server through a tunnel, comma separated.
// e.g. VITE_ALLOWED_HOSTS=dev-app.hotelcoastalview.online
const allowedHosts = (process.env.VITE_ALLOWED_HOSTS || "").split(",").map(s => s.trim()).filter(Boolean);

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const proxy = {
  "/api": { target: apiTarget, changeOrigin: true },
  "/health": { target: apiTarget, changeOrigin: true }
};

const noCacheHeaders = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  Pragma: "no-cache"
};

export default defineConfig({
  plugins: [react()],
  server: { host: "0.0.0.0", port: 5173, allowedHosts, proxy, headers: noCacheHeaders },
  preview: { host: "0.0.0.0", port: 5173, allowedHosts, proxy, headers: noCacheHeaders }
});
