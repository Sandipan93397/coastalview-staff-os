import { db } from "./client.js";
import { seedDatabase } from "./seed.js";

async function run() {
  await seedDatabase(db);
}

run().catch((err) => {
  console.error("Seeding failed:", err);
  process.exit(1);
});
