import bcrypt from "bcryptjs";
import { db } from "./client.js";
import {
  RoleNameEnum,
  PermissionCode,
  RoleDefaultPermissions,
  type RoleName
} from "@coastal-view/shared";

export async function seedDatabase(customDb: any = db) {
  const now = new Date().toISOString();

  // 1. Seed Roles
  const rolesList: { id: string; name: RoleName; description: string }[] = [
    { id: "role_owner", name: "owner", description: "Property Owner - Full Access & Audit" },
    { id: "role_manager", name: "manager", description: "General Manager - Full Access & Approvals" },
    { id: "role_reception", name: "reception", description: "Front Desk & Guest Services" },
    { id: "role_waiter", name: "waiter", description: "Food & Beverage Order Taking & Delivery" },
    { id: "role_cook", name: "cook", description: "Kitchen Chef & Ticket Preparation" },
    { id: "role_housekeeping", name: "housekeeping", description: "Housekeeping & Room Cleanliness" }
  ];

  for (const r of rolesList) {
    customDb.insertRole({
      id: r.id,
      name: r.name,
      description: r.description,
      created_at: now
    });
  }

  // 2. Seed Permissions
  const permCodes = Object.values(PermissionCode);
  for (const code of permCodes) {
    customDb.insertPermission({
      id: `perm_${code.replace(/[:]/g, "_")}`,
      code,
      description: `Permission to ${code}`
    });
  }

  // 3. Link Role Permissions
  for (const r of rolesList) {
    const defaultPerms = RoleDefaultPermissions[r.name];
    for (const p of defaultPerms) {
      customDb.insertRolePermission({
        role_id: r.id,
        permission_id: `perm_${p.replace(/[:]/g, "_")}`
      });
    }
  }

  // 4. Seed Development Users
  const devUsers = [
    {
      id: "usr_owner",
      email: "owner@coastalview.local",
      fullName: "Anirban Banerjee",
      role: "owner" as RoleName,
      password: "Owner@123456",
      totpEnabled: true,
      totpSecret: "JBSWY3DPEHPK3PXP" // Standard test secret base32
    },
    {
      id: "usr_manager",
      email: "manager@coastalview.local",
      fullName: "Pooja Sharma",
      role: "manager" as RoleName,
      password: "Manager@123456",
      totpEnabled: true,
      totpSecret: "JBSWY3DPEHPK3PXP"
    },
    {
      id: "usr_reception",
      email: "reception@coastalview.local",
      fullName: "Siddharth Roy",
      role: "reception" as RoleName,
      password: "Staff@123456",
      totpEnabled: false
    },
    {
      id: "usr_waiter",
      email: "waiter@coastalview.local",
      fullName: "Amit Halder",
      role: "waiter" as RoleName,
      password: "Staff@123456",
      totpEnabled: false
    },
    {
      id: "usr_cook",
      email: "cook@coastalview.local",
      fullName: "Chef Suresh Das",
      role: "cook" as RoleName,
      password: "Staff@123456",
      totpEnabled: false
    },
    {
      id: "usr_housekeeping",
      email: "housekeeping@coastalview.local",
      fullName: "Rina Mondal",
      role: "housekeeping" as RoleName,
      password: "Staff@123456",
      totpEnabled: false
    }
  ];

  for (const u of devUsers) {
    const existing = customDb.findUserByEmail(u.email);
    if (!existing) {
      const passwordHash = await bcrypt.hash(u.password, 10);
      const roleRow = customDb.findRoleByName(u.role);
      if (roleRow) {
        customDb.insertUser({
          id: u.id,
          email: u.email,
          full_name: u.fullName,
          role_id: roleRow.id,
          password_hash: passwordHash,
          totp_secret: u.totpSecret || null,
          totp_enabled: u.totpEnabled,
          is_active: true,
          failed_login_count: 0,
          created_at: now,
          updated_at: now
        });
      }
    }
  }

  // 5. Seed System Settings
  const defaultSettings = [
    { key: "hotel_name", value: JSON.stringify("Coastal View Luxury Stay & Dining") },
    { key: "property_tagline", value: JSON.stringify("Coastal Hospitality, Effortless Operations") },
    { key: "total_rooms", value: JSON.stringify(16) },
    { key: "total_floors", value: JSON.stringify(2) },
    { key: "gstin", value: JSON.stringify("19AAACC1265B1ZB") },
    { key: "contact_phone", value: JSON.stringify("+91 98765 43210") },
    { key: "contact_email", value: JSON.stringify("stay@coastalview.in") },
    { key: "currency_code", value: JSON.stringify("INR") }
  ];

  for (const s of defaultSettings) {
    customDb.insertSetting({
      key: s.key,
      value: s.value,
      description: `Default system setting for ${s.key}`,
      updated_at: now
    });
  }

  console.log("Database seeded successfully with roles, permissions, dev staff, and settings.");
}
