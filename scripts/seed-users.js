import { db } from "../apps/api/dist/db/client.js";
import { seedDatabase } from "../apps/api/dist/db/seed.js";

async function run() {
  await seedDatabase(db, { forceSeedUsers: true });
  console.log("Users in DB:", db.getUsers().length);
  process.exit(0);
}
run();
