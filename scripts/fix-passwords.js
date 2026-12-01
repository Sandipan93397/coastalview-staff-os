import fs from "fs";
import { hashPassword } from "./apps/api/dist/utils/password.js";

async function fixPasswords(file) {
  if (!fs.existsSync(file)) return;
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const staffHash = await hashPassword("Staff@123456");
  const managerHash = await hashPassword("Manager@123456");
  const ownerHash = await hashPassword("Owner@123456");

  for (const u of data.users || []) {
    if (u.username === "reception" || u.role_id === "role_reception") {
      u.password_hash = staffHash;
      u.failed_login_count = 0;
      u.locked_until = null;
    } else if (u.username === "manager" || u.role_id === "role_manager") {
      u.password_hash = managerHash;
      u.failed_login_count = 0;
      u.locked_until = null;
    } else if (u.username === "owner" || u.role_id === "role_owner") {
      u.password_hash = ownerHash;
      u.failed_login_count = 0;
      u.locked_until = null;
    }
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
  console.log("Updated passwords in", file);
}

await fixPasswords("coastal_view.json");
await fixPasswords("apps/api/coastal_view.json");
process.exit(0);
