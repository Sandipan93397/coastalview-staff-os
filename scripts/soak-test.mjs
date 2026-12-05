/**
 * Coastal View OS — Soak & Concurrency Load Script
 * Usage:
 *   BASE_URL=http://127.0.0.1:4000 SOAK_DURATION_MINUTES=480 node scripts/soak-test.mjs
 */
const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:4000";
const DURATION_MIN = Math.max(0.1, Number(process.env.SOAK_DURATION_MINUTES || 1));
const END_AT = Date.now() + DURATION_MIN * 60 * 1000;

let totalRequests = 0;
let total5xx = 0;
let maxHeapMb = 0;

async function hit(path) {
  totalRequests++;
  try {
    const res = await fetch(`${BASE_URL}${path}`);
    if (res.status >= 500) total5xx++;
    return res;
  } catch {
    total5xx++;
    return null;
  }
}

async function runWave() {
  const tasks = [];
  // 10 staff + 5 PCs + 30 guest sessions simulated
  for (let i = 0; i < 15; i++) tasks.push(hit("/health"));
  for (let i = 0; i < 10; i++) tasks.push(hit("/ready"));
  for (let i = 0; i < 20; i++) tasks.push(hit("/api/v1/public/status"));
  await Promise.all(tasks);

  const healthRes = await hit("/health");
  if (healthRes && healthRes.ok) {
    const data = await healthRes.json();
    if (data.heapUsedMb > maxHeapMb) maxHeapMb = data.heapUsedMb;
    console.log(
      `[Soak] req=${totalRequests} 5xx=${total5xx} heap=${data.heapUsedMb}MB lag=${data.eventLoopLagP99Ms}ms sse=${data.sseClients}`
    );
  }
}

console.log(`Starting soak test against ${BASE_URL} for ${DURATION_MIN} minute(s)...`);
while (Date.now() < END_AT) {
  await runWave();
  await new Promise(r => setTimeout(r, 2000));
}

console.log(`Soak complete: totalRequests=${totalRequests}, total5xx=${total5xx}, peakHeapMb=${maxHeapMb}`);
if (total5xx > 0) process.exit(1);
