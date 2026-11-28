import { app } from "./app.js";
import { config } from "./config/env.js";
import { seedDatabase } from "./db/seed.js";

async function main() {
  await seedDatabase();

  app.listen(config.PORT, () => {
    console.log(`Coastal View OS API server running on port ${config.PORT}`);
    console.log(`Health endpoint: http://localhost:${config.PORT}/health`);
  });
}

main().catch(err => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
