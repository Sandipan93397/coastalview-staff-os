import bcrypt from "bcryptjs";
import { db } from "./client.js";
import {
  RoleNameEnum,
  PermissionCode,
  RoleDefaultPermissions,
  type RoleName
} from "@coastal-view/shared";

export async function seedDatabase(customDb = db) {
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
      totpSecret: "JBSWY3DPEHPK3PXP"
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

  // 5. Seed Room Types
  customDb.insertRoomType({
    id: "rt_deluxe",
    name: "Deluxe Room",
    base_rate_paise: 250000,
    base_occupancy: 2,
    max_occupancy: 3,
    extra_bed_rate_paise: 50000
  });

  customDb.insertRoomType({
    id: "rt_suite",
    name: "Executive Suite",
    base_rate_paise: 300000,
    base_occupancy: 2,
    max_occupancy: 4,
    extra_bed_rate_paise: 50000
  });

  // 6. Seed 16 Rooms Across 2 Floors (1st Floor: 101-107, 2nd Floor: 201-209)
  for (let r = 101; r <= 107; r++) {
    const status = (r === 101 || r === 102) ? "occupied" : (r === 105 ? "dirty" : "available");
    customDb.insertRoom({
      id: `rm_${r}`,
      room_number: String(r),
      floor: 1,
      room_type_id: "rt_deluxe",
      status,
      created_at: now,
      updated_at: now
    });
  }

  for (let r = 201; r <= 209; r++) {
    const status = r === 204 ? "maintenance" : "available";
    customDb.insertRoom({
      id: `rm_${r}`,
      room_number: String(r),
      floor: 2,
      room_type_id: "rt_suite",
      status,
      created_at: now,
      updated_at: now
    });
  }

  // 7. Seed Effective-Dated Tax Rates
  customDb.insertTaxRate({
    id: "tax_room_slab1",
    category: "room_accommodation",
    slab_min_paise: 0,
    slab_max_paise: 750000,
    rate_percent: 12,
    effective_from: "2024-01-01T00:00:00.000Z",
    effective_to: null,
    notes: "12% GST for room tariffs <= ₹7,500 [CONFIRM WITH CA]"
  });

  customDb.insertTaxRate({
    id: "tax_food_gst",
    category: "restaurant_food",
    slab_min_paise: 0,
    slab_max_paise: 0,
    rate_percent: 5,
    effective_from: "2024-01-01T00:00:00.000Z",
    effective_to: null,
    notes: "5% GST on Restaurant Services [CONFIRM WITH CA]"
  });

  // 8. Seed Sample Guests & Stays for 101 & 102
  customDb.insertGuest({
    id: "gst_101",
    full_name: "Rahul Sen",
    mobile: "9876543210",
    email: "rahul.sen@example.com",
    visits_count: 1,
    created_at: now
  });

  customDb.insertGuest({
    id: "gst_102",
    full_name: "Meera Das",
    mobile: "9123456780",
    email: "meera.das@example.com",
    visits_count: 1,
    created_at: now
  });

  const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0];
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];

  try {
    customDb.createReservation("gst_101", "rm_101", yesterday, tomorrow, 250000, "usr_reception");
    customDb.createReservation("gst_102", "rm_102", yesterday, tomorrow, 250000, "usr_reception");

    if (!customDb.findActiveStayByRoomNumber("101")) {
      customDb.data.stays.push({
        id: "sty_seed_101",
        group_booking_id: "grp_seed_101",
        room_id: "rm_101",
        room_number: "101",
        rent_per_night_paise: 250000,
        discount_value: 0,
        discount_type: "%",
        gst_inclusive: true,
        gst_percent: 12,
        check_in_date: yesterday,
        check_out_date: tomorrow,
        bed_charge_paise: 0,
        bed_charge_mode: "fixed",
        other_charge_paise: 0,
        other_charge_mode: "fixed",
        status: "active",
        created_at: now
      });
    }

    if (!customDb.findActiveStayByRoomNumber("102")) {
      customDb.data.stays.push({
        id: "sty_seed_102",
        group_booking_id: "grp_seed_102",
        room_id: "rm_102",
        room_number: "102",
        rent_per_night_paise: 250000,
        discount_value: 0,
        discount_type: "%",
        gst_inclusive: true,
        gst_percent: 12,
        check_in_date: yesterday,
        check_out_date: tomorrow,
        bed_charge_paise: 0,
        bed_charge_mode: "fixed",
        other_charge_paise: 0,
        other_charge_mode: "fixed",
        status: "active",
        created_at: now
      });
    }

    customDb.createGuestPortalToken("sty_seed_101", "101", "Ananya Sen", "9876543210");
    customDb.createGuestPortalToken("sty_seed_102", "102", "Rajesh Sharma", "9876543211");
  } catch {
    // Stays exist
  }

  // 9. Seed Menu Categories
  const categories = [
    { id: "cat_beverages", name: "Beverages", display_order: 1 },
    { id: "cat_breakfast", name: "Breakfast", display_order: 2 },
    { id: "cat_snacks", name: "Snacks", display_order: 3 },
    { id: "cat_main", name: "Main Course", display_order: 4 },
    { id: "cat_dessert", name: "Dessert", display_order: 5 }
  ];
  categories.forEach(c => customDb.insertMenuCategory(c));

  // 10. Seed Menu Items
  const menu = [
    { id: "menu_chai", category_id: "cat_beverages", name: "Masala Chai", price_paise: 3000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 5 },
    { id: "menu_coffee", category_id: "cat_beverages", name: "Filter Coffee", price_paise: 5000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 5 },
    { id: "menu_lime_soda", category_id: "cat_beverages", name: "Fresh Lime Soda", price_paise: 7000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 5 },
    { id: "menu_water", category_id: "cat_beverages", name: "Mineral Water (1L)", price_paise: 3000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 1 },
    { id: "menu_paratha", category_id: "cat_breakfast", name: "Aloo Paratha with Curd", price_paise: 12000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 15 },
    { id: "menu_omelette", category_id: "cat_breakfast", name: "Bread Omelette / Toast", price_paise: 10000, tax_percent: 5, is_veg: false, is_sold_out: false, prep_time_minutes: 10 },
    { id: "menu_sandwich", category_id: "cat_snacks", name: "Veg Sandwich", price_paise: 9000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 10 },
    { id: "menu_fries", category_id: "cat_snacks", name: "French Fries", price_paise: 11000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 10 },
    { id: "menu_paneer", category_id: "cat_main", name: "Paneer Butter Masala", price_paise: 24000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 20 },
    { id: "menu_dal_rice", category_id: "cat_main", name: "Dal Tadka & Rice", price_paise: 18000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 15 },
    { id: "menu_jamun", category_id: "cat_dessert", name: "Gulab Jamun (2)", price_paise: 8000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 3 },
    { id: "menu_icecream", category_id: "cat_dessert", name: "Ice Cream", price_paise: 7000, tax_percent: 5, is_veg: true, is_sold_out: false, prep_time_minutes: 2 }
  ];
  menu.forEach(m => customDb.insertMenuItem(m));

  // 11. Seed System Settings
  const defaultSettings = [
    { key: "hotel_name", value: JSON.stringify("Hotel Coastal View Manage by Ani's") },
    { key: "property_tagline", value: JSON.stringify("Coastal Hospitality, Effortless Operations") },
    { key: "property_address", value: JSON.stringify("PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455") },
    { key: "total_rooms", value: JSON.stringify(16) },
    { key: "total_floors", value: JSON.stringify(2) },
    { key: "gstin", value: JSON.stringify("19BDJPD6308M1Z9") },
    { key: "contact_phone", value: JSON.stringify("78120 27551, +91 96205 36361") },
    { key: "contact_email", value: JSON.stringify("coastalviewbyanis@gmail.com") },
    { key: "checkout_time", value: JSON.stringify("9:30 A.M.") },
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

  console.log("Database seeded: 16 rooms, 2 floors, room types, CA tax slabs, sample stays, F&B menu.");
}
