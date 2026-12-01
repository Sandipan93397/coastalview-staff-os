import readline from "readline";
import crypto from "crypto";
import { db } from "../apps/api/dist/db/client.js";
import { seedDatabase } from "../apps/api/dist/db/seed.js";
import { hashPassword, validateStrongPassword } from "../apps/api/dist/utils/password.js";

function prompt(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

const TEAM_ROLES = [
  { role: "owner", defaultCount: 1, label: "Owner" },
  { role: "manager", defaultCount: 1, label: "Manager" },
  { role: "waiter", defaultCount: 2, label: "Waiter" },
  { role: "cook", defaultCount: 2, label: "Cook" },
  { role: "housekeeping", defaultCount: 2, label: "Housekeeper" }
];

async function setupTeam() {
  console.log("\n=======================================================");
  console.log("🌊 Coastal View OS - One-Time Team Account Setup");
  console.log("   (No default passwords are shipped; you set each one)");
  console.log("=======================================================\n");

  await seedDatabase(db, { forceSeedUsers: false });

  for (const group of TEAM_ROLES) {
    const countRaw = await prompt(`How many ${group.label} accounts to create? [${group.defaultCount}]: `);
    const count = countRaw ? Math.max(0, parseInt(countRaw, 10) || 0) : group.defaultCount;

    for (let i = 1; i <= count; i++) {
      const suffix = count > 1 ? `${i}` : "";
      const suggestedUsername = `${group.role}${suffix}`;
      console.log(`\n--- ${group.label} #${i} ---`);
      const fullName = await prompt(`Full Name (e.g. ${group.label} ${i}): `);
      const username = (await prompt(`Username [${suggestedUsername}]: `)) || suggestedUsername;
      const email = (await prompt(`Email [${username}@coastalview.local]: `)) || `${username}@coastalview.local`;
      const mobile = await prompt(`Mobile (10 digits, optional): `);

      const existing = db.findUserByEmail(email) || db.findUserByUsername(username);
      if (existing) {
        console.log(`⚠️  Account "${username}" (${email}) already exists. Skipping.`);
        continue;
      }

      let password = "";
      while (true) {
        password = await prompt(`Password for ${username} (min 8 chars, upper+lower+number): `);
        const check = validateStrongPassword(password);
        if (check.valid) break;
        console.log(`❌ ${check.reason}`);
      }

      const roleRow = db.findRoleByName(group.role);
      if (!roleRow) {
        console.error(`Role ${group.role} not found.`);
        process.exit(1);
      }

      const now = new Date().toISOString();
      const passwordHash = await hashPassword(password);
      db.insertUser({
        id: `usr_${crypto.randomUUID()}`,
        username: username.toLowerCase(),
        email: email.toLowerCase(),
        mobile: mobile || null,
        full_name: fullName || username,
        role_id: roleRow.id,
        password_hash: passwordHash,
        pin_hash: null,
        must_change_password: false,
        totp_secret: null,
        totp_enabled: false,
        is_active: true,
        failed_login_count: 0,
        failed_pin_count: 0,
        created_at: now,
        updated_at: now
      });
      console.log(`✅ Created ${group.label}: ${username}`);
    }
  }

  console.log("\n🎉 Team setup complete! All accounts saved.\n");
  process.exit(0);
}

setupTeam().catch((err) => {
  console.error("Team setup failed:", err);
  process.exit(1);
});
