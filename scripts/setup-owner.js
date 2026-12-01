import readline from "readline";
import crypto from "crypto";
import { db } from "../apps/api/dist/db/client.js";
import { seedDatabase } from "../apps/api/dist/db/seed.js";
import { hashPassword, validateStrongPassword } from "../apps/api/dist/utils/password.js";

async function prompt(question, isSecret = false) {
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

function parseArgs() {
  const args = {};
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg.startsWith("--")) {
      if (arg.includes("=")) {
        const [k, ...v] = arg.slice(2).split("=");
        args[k] = v.join("=");
      } else if (i + 1 < process.argv.length && !process.argv[i + 1].startsWith("--")) {
        args[arg.slice(2)] = process.argv[++i];
      } else {
        args[arg.slice(2)] = true;
      }
    }
  }
  return args;
}

async function setupOwner() {
  console.log("\n=======================================================");
  console.log("🌊 Coastal View OS - Initial Owner Account Setup");
  console.log("=======================================================\n");

  const cliArgs = parseArgs();

  const existingOwner = db.getUsers().find(u => {
    const role = db.findRoleById(u.role_id);
    return role?.name === "owner";
  });

  if (existingOwner && cliArgs.reset) {
    const password = cliArgs.password || await prompt("Enter New Owner Password: ", true);
    const validation = validateStrongPassword(password);
    if (!validation.valid) {
      console.error(`❌ Weak password: ${validation.reason}`);
      process.exit(1);
    }
    const passwordHash = await hashPassword(password);
    db.updateUser(existingOwner.id, {
      password_hash: passwordHash,
      username: cliArgs.username ? cliArgs.username.toLowerCase() : (existingOwner.username || "owner"),
      failed_login_count: 0,
      locked_until: null,
      updated_at: new Date().toISOString()
    });
    console.log("\n✅ Password reset successfully for owner account!");
    console.log(`   Username/Email: ${existingOwner.username || existingOwner.email}`);
    process.exit(0);
  }

  if (existingOwner && !cliArgs.reset) {
    console.log(`⚠️  An owner account already exists: ${existingOwner.email} (${existingOwner.full_name})`);
    const proceed = await prompt("Do you want to create an additional owner account? (y/N): ");
    if (proceed.toLowerCase() !== "y") {
      console.log("Setup aborted.");
      process.exit(0);
    }
  }

  const fullName = cliArgs.fullName || await prompt("Enter Owner Full Name (e.g. Anirban Banerjee): ");
  if (!fullName) {
    console.error("❌ Full name is required.");
    process.exit(1);
  }

  const username = cliArgs.username || await prompt("Enter Username (e.g. anirban): ");
  if (!username) {
    console.error("❌ Username is required.");
    process.exit(1);
  }

  const email = cliArgs.email || await prompt("Enter Owner Email (e.g. owner@coastalview.local): ");
  if (!email || !email.includes("@")) {
    console.error("❌ Valid email is required.");
    process.exit(1);
  }

  const mobile = cliArgs.mobile || await prompt("Enter Mobile Number (10 digits): ");
  if (!mobile) {
    console.error("❌ Mobile number is required.");
    process.exit(1);
  }

  let password = cliArgs.password;
  while (!password) {
    const pass = await prompt("Enter Strong Password (min 10 chars, upper, lower, number, symbol): ");
    const validation = validateStrongPassword(pass);
    if (!validation.valid) {
      console.log(`❌ Invalid password: ${validation.reason}`);
    } else {
      password = pass;
    }
  }

  const validation = validateStrongPassword(password);
  if (!validation.valid) {
    console.error(`❌ Invalid password: ${validation.reason}`);
    process.exit(1);
  }

  let ownerRole = db.findRoleByName("owner");
  if (!ownerRole) {
    console.log("Seeding core roles & permissions...");
    await seedDatabase(db);
    ownerRole = db.findRoleByName("owner");
  }

  console.log("\nHashing password securely with Argon2id...");
  const passwordHash = await hashPassword(password);
  const userId = "usr_owner_" + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();

  const newOwner = {
    id: userId,
    username: username.toLowerCase(),
    email: email.toLowerCase(),
    mobile: mobile,
    full_name: fullName,
    role_id: ownerRole.id,
    password_hash: passwordHash,
    must_change_password: false,
    totp_enabled: false,
    totp_secret: null,
    is_active: true,
    failed_login_count: 0,
    created_at: now,
    updated_at: now
  };

  db.insertUser(newOwner);

  console.log("\n=======================================================");
  console.log("✅ Initial Owner Account Successfully Provisioned!");
  console.log(`   Full Name: ${fullName}`);
  console.log(`   Username:  ${username.toLowerCase()}`);
  console.log(`   Email:     ${email.toLowerCase()}`);
  console.log(`   Role:      Owner (Full Access)`);
  console.log("=======================================================\n");
  console.log("You may now log in securely at: http://127.0.0.1:5173/manager\n");
}

setupOwner().catch(err => {
  console.error("Setup error:", err);
  process.exit(1);
});
