import bcrypt from "bcryptjs";
import { db } from "./client.js";
import {
  RoleNameEnum,
  PermissionCode,
  RoleDefaultPermissions,
  DEFAULT_ROUTING_SETTINGS,
  type RoleName
} from "@coastal-view/shared";

import { hashPassword, hashPin } from "../utils/password.js";
import { importMenuFromCsv } from "./import-menu.js";

export async function seedDatabase(customDb = db, options?: { forceSeedUsers?: boolean }) {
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

  // 4. Seed Test Users (ONLY when in test mode or explicitly requested by test runner)
  // In production / normal runs, no default users or passwords are seeded. The first owner is created via setup-owner.js.
  if (process.env.NODE_ENV === "test" || options?.forceSeedUsers) {
    const testUsers = [
      {
        id: "usr_owner",
        username: "owner",
        email: "owner@coastalview.local",
        mobile: "9830011111",
        fullName: "Anirban Banerjee",
        role: "owner" as RoleName,
        password: "Owner@123456",
        totpEnabled: true
      },
      {
        id: "usr_manager",
        username: "manager",
        email: "manager@coastalview.local",
        mobile: "9830022222",
        fullName: "Susanta",
        role: "manager" as RoleName,
        password: "Manager@123456",
        totpEnabled: false
      },
      {
        id: "usr_reception",
        username: "reception",
        email: "reception@coastalview.local",
        mobile: "9830033333",
        fullName: "Siddharth Roy",
        role: "reception" as RoleName,
        password: "Staff@123456",
        totpEnabled: false
      },
      {
        id: "usr_waiter",
        username: "waiter",
        email: "waiter@coastalview.local",
        mobile: "9830044444",
        fullName: "Amit Halder",
        role: "waiter" as RoleName,
        password: "Staff@123456",
        pin: "1234",
        totpEnabled: false
      },
      {
        id: "usr_cook",
        username: "cook",
        email: "cook@coastalview.local",
        mobile: "9830055555",
        fullName: "Chef Suresh Das",
        role: "cook" as RoleName,
        password: "Staff@123456",
        pin: "5678",
        totpEnabled: false
      },
      {
        id: "usr_housekeeping",
        username: "housekeeping",
        email: "housekeeping@coastalview.local",
        mobile: "9830066666",
        fullName: "Rina Mondal",
        role: "housekeeping" as RoleName,
        password: "Staff@123456",
        pin: "9012",
        totpEnabled: false
      },
      {
        id: "usr_waiter2",
        username: "waiter2",
        email: "waiter2@coastalview.local",
        mobile: "9830044445",
        fullName: "Rohan Jana",
        role: "waiter" as RoleName,
        password: "Staff@123456",
        pin: "1235",
        totpEnabled: false
      },
      {
        id: "usr_cook2",
        username: "cook2",
        email: "cook2@coastalview.local",
        mobile: "9830055556",
        fullName: "Chef Bikram Roy",
        role: "cook" as RoleName,
        password: "Staff@123456",
        pin: "5679",
        totpEnabled: false
      },
      {
        id: "usr_housekeeping2",
        username: "housekeeping2",
        email: "housekeeping2@coastalview.local",
        mobile: "9830066667",
        fullName: "Mina Patra",
        role: "housekeeping" as RoleName,
        password: "Staff@123456",
        pin: "9013",
        totpEnabled: false
      }
    ];

    for (const u of testUsers) {
      const existing = customDb.findUserByEmail(u.email);
      if (!existing) {
        const passwordHash = await hashPassword(u.password);
        const pinHash = (u as any).pin ? await hashPin((u as any).pin) : null;
        const roleRow = customDb.findRoleByName(u.role);
        if (roleRow) {
          customDb.insertUser({
            id: u.id,
            username: u.username,
            email: u.email,
            mobile: u.mobile,
            full_name: u.fullName,
            role_id: roleRow.id,
            password_hash: passwordHash,
            pin_hash: pinHash,
            must_change_password: false,
            require_2fa_setup: false,
            totp_secret: null,
            totp_enabled: false,
            is_demo: true,
            is_active: true,
            failed_login_count: 0,
            failed_pin_count: 0,
            created_at: now,
            updated_at: now
          });
        }
      }
    }
  }

  // Ensure existing seeded manager account named Pooja / Pooja Sharma is updated to Susanta
  if (process.env.NODE_ENV !== "test") {
    let managerRenamed = false;
    for (const u of customDb.data.users || []) {
      if (
        (u.id === "usr_manager" || u.role_id === "role_manager") &&
        /^pooja(\s+sharma)?$/i.test(String(u.full_name || "").trim())
      ) {
        u.full_name = "Susanta";
        u.updated_at = now;
        managerRenamed = true;
      }
    }
    if (managerRenamed) {
      customDb.save();
    }
  }

  // 4b. Seed Routing Settings & Reception Permission Default
  if (customDb.getSettingValue("manager_has_reception_permissions", undefined as any) === undefined) {
    customDb.upsertSetting("manager_has_reception_permissions", "true", "system", now);
  }
  if (customDb.getSettingValue("routing_settings", undefined as any) === undefined) {
    customDb.upsertSetting("routing_settings", JSON.stringify(DEFAULT_ROUTING_SETTINGS), "system", now);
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
  const isProdSeed = process.env.NODE_ENV === "production" && !options?.forceSeedUsers;
  for (let r = 101; r <= 107; r++) {
    const status = isProdSeed ? "available" : ((r === 101 || r === 102) ? "occupied" : (r === 105 ? "dirty" : "available"));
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
    const status = isProdSeed ? "available" : (r === 204 ? "maintenance" : "available");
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

  // 7. Seed Effective-Dated Tax Rates & Categories [CONFIRM WITH CA]
  customDb.insertTaxRate({
    id: "tax_room_slab1",
    category: "room_accommodation",
    slab_min_paise: 0,
    slab_max_paise: 700000,
    rate_percent: 5,
    effective_from: "2024-01-01T00:00:00.000Z",
    effective_to: null,
    notes: "5% GST for room tariffs <= ₹7,000 [CONFIRM WITH CA]"
  });
  customDb.insertTaxRate({
    id: "tax_room_slab2",
    category: "room_accommodation",
    slab_min_paise: 700001,
    slab_max_paise: 0,
    rate_percent: 18,
    effective_from: "2024-01-01T00:00:00.000Z",
    effective_to: null,
    notes: "18% GST for room tariffs > ₹7,000 [CONFIRM WITH CA]"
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

  // Seed Tax Categories
  const categoriesList = [
    { id: "accommodation", name: "Accommodation", sac_code: "996311", default_rate_percent: 5, cgst_percent: 2.5, sgst_percent: 2.5, igst_percent: 5, itc_eligible: true, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "restaurant_food", name: "Restaurant food", sac_code: "996331", default_rate_percent: 5, cgst_percent: 2.5, sgst_percent: 2.5, igst_percent: 5, itc_eligible: false, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "beverages", name: "Beverages", sac_code: "996332", default_rate_percent: 5, cgst_percent: 2.5, sgst_percent: 2.5, igst_percent: 5, itc_eligible: false, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "laundry", name: "Laundry", sac_code: "998721", default_rate_percent: 18, cgst_percent: 9, sgst_percent: 9, igst_percent: 18, itc_eligible: true, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "extra_bed", name: "Extra bed", sac_code: "996311", default_rate_percent: 5, cgst_percent: 2.5, sgst_percent: 2.5, igst_percent: 5, itc_eligible: true, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "driver_room", name: "Driver room", sac_code: "996311", default_rate_percent: 5, cgst_percent: 2.5, sgst_percent: 2.5, igst_percent: 5, itc_eligible: true, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "other_services", name: "Other services", sac_code: "999799", default_rate_percent: 18, cgst_percent: 9, sgst_percent: 9, igst_percent: 18, itc_eligible: true, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "goods_mrp_water", name: "Packaged Water / Goods at MRP [CONFIRM WITH CA]", sac_code: "2201 [CONFIRM WITH CA]", description: "CONFIRM WITH CA: Set GST rate, HSN code, and ITC flag for sealed packaged goods", default_rate_percent: 0, cgst_percent: 0, sgst_percent: 0, igst_percent: 0, itc_eligible: true, is_exempt: false, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "exempt_nil", name: "Exempt / Nil-Rated [CONFIRM WITH CA]", sac_code: "EXEMPT [CONFIRM WITH CA]", description: "CONFIRM WITH CA: Plain loose water or exempt items", default_rate_percent: 0, cgst_percent: 0, sgst_percent: 0, igst_percent: 0, itc_eligible: false, is_exempt: true, effective_from: "2024-01-01T00:00:00.000Z" },
    { id: "non_gst", name: "Non-GST Pass-Through [CONFIRM WITH CA]", sac_code: "NON-GST [CONFIRM WITH CA]", description: "CONFIRM WITH CA: Pass-through amounts (off by default)", default_rate_percent: 0, cgst_percent: 0, sgst_percent: 0, igst_percent: 0, itc_eligible: false, is_exempt: true, effective_from: "2024-01-01T00:00:00.000Z" }
  ];
  for (const cat of categoriesList) {
    if (!(customDb.data.taxCategories || []).some((c: any) => c.id === cat.id)) {
      customDb.insertTaxCategory(cat);
    }
  }

  // Seed Accommodation Slabs only if missing so operator overrides persist
  const defaultSlabs = [
    {
      id: "slab_exempt",
      from_amount_paise: 0,
      to_amount_paise: 0,
      rate_percent: 0,
      is_exempt: true,
      effective_from: "2024-01-01T00:00:00.000Z",
      effective_to: null,
      notes: "Exempt limit placeholder [CONFIRM WITH CA]"
    },
    {
      id: "slab_standard_5",
      from_amount_paise: 0,
      to_amount_paise: 700000,
      rate_percent: 5,
      is_exempt: false,
      effective_from: "2024-01-01T00:00:00.000Z",
      effective_to: null,
      notes: "5% GST hospitality slab for tariffs <= ₹7,000/night [CONFIRM WITH CA]"
    },
    {
      id: "slab_higher_18",
      from_amount_paise: 700001,
      to_amount_paise: null,
      rate_percent: 18,
      is_exempt: false,
      effective_from: "2024-01-01T00:00:00.000Z",
      effective_to: null,
      notes: "18% GST slab for tariffs > ₹7,000/night [CONFIRM WITH CA]"
    }
  ];
  for (const slab of defaultSlabs) {
    if (!(customDb.data.accommodationSlabs || []).some((s: any) => s.id === slab.id)) {
      customDb.insertAccommodationSlab(slab);
    }
  }

  // Seed Services & Extras Catalogue (insert missing only so Settings edits survive restart)
  const extrasList = [
    { id: "srv_extra_bed", name: "Extra Bed / Mattress", category: "bed", price_paise: 50000, tax_category_id: "extra_bed", is_active: true, sac_code: "996311", created_at: now, updated_at: now },
    { id: "srv_driver_room", name: "Driver Room (Per Night)", category: "bed", price_paise: 70000, tax_category_id: "driver_room", is_active: true, sac_code: "996311", created_at: now, updated_at: now },
    { id: "srv_laundry", name: "Standard Laundry (Per Set)", category: "laundry", price_paise: 15000, tax_category_id: "laundry", is_active: true, sac_code: "998721", created_at: now, updated_at: now },
    { id: "srv_water", name: "Packaged Drinking Water (1L)", category: "water", price_paise: 3000, tax_category_id: "beverages", is_active: true, sac_code: "996332", created_at: now, updated_at: now },
    { id: "srv_cleaning", name: "Special Deep Cleaning", category: "cleaning", price_paise: 25000, tax_category_id: "other_services", is_active: true, sac_code: "999799", created_at: now, updated_at: now }
  ];
  for (const srv of extrasList) {
    if (!(customDb.data.servicesCatalogue || []).some((s: any) => s.id === srv.id)) {
      customDb.insertServiceExtraItem(srv);
    }
  }

  // 8. Seed Sample Guests & Stays for 101 & 102 (non-production / test only)
  if (process.env.NODE_ENV !== "production" || options?.forceSeedUsers) {
  customDb.insertGuest({
    id: "gst_101",
    full_name: "Rahul Sen",
    mobile: "9876543210",
    email: "rahul.sen@example.com",
    visits_count: 1,
    created_at: now
  });

  customDb.insertGuest({
    id: "gst_101_b",
    full_name: "Ananya Sen",
    mobile: "9876543219",
    email: "ananya.sen@example.com",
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
    let seedRes101Id: string | null = null;
    if (!customDb.data.stays.some(s => s.id === "sty_seed_101")) {
      const r101 = customDb.createReservation("gst_101", "rm_101", yesterday, tomorrow, 250000, "usr_reception");
      r101.reservation.status = "checked_in";
      r101.reservationRoom.status = "checked_in";
      seedRes101Id = r101.reservation.id;
    }

    let seedRes102Id: string | null = null;
    if (!customDb.data.stays.some(s => s.id === "sty_seed_102")) {
      const r102 = customDb.createReservation("gst_102", "rm_102", yesterday, tomorrow, 250000, "usr_reception");
      r102.reservation.status = "checked_in";
      r102.reservationRoom.status = "checked_in";
      seedRes102Id = r102.reservation.id;
    }

    if (!customDb.data.groupBookings.some(g => g.id === "grp_seed_101")) {
      customDb.data.groupBookings.push({
        id: "grp_seed_101",
        lead_guest_id: "gst_101",
        advance_paid_paise: 0,
        payment_mode: "Cash",
        created_at: now
      });
    }

    if (!customDb.data.groupBookings.some(g => g.id === "grp_seed_102")) {
      customDb.data.groupBookings.push({
        id: "grp_seed_102",
        lead_guest_id: "gst_102",
        advance_paid_paise: 0,
        payment_mode: "Cash",
        created_at: now
      });
    }

    if (!customDb.data.stays.some(s => s.id === "sty_seed_101")) {
      customDb.data.stays.push({
        id: "sty_seed_101",
        group_booking_id: "grp_seed_101",
        reservation_id: seedRes101Id,
        room_id: "rm_101",
        room_number: "101",
        rent_per_night_paise: 250000,
        discount_value: 0,
        discount_type: "%" as any,
        gst_inclusive: true,
        gst_percent: 5,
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

    if (!customDb.data.stayOccupants.some(o => o.stay_id === "sty_seed_101")) {
      customDb.data.stayOccupants.push(
        { id: "occ_seed_101_lead", stay_id: "sty_seed_101", guest_id: "gst_101", role: "Lead" },
        { id: "occ_seed_101_adult", stay_id: "sty_seed_101", guest_id: "gst_101_b", role: "Adult" }
      );
    }

    if (!customDb.data.stays.some(s => s.id === "sty_seed_102")) {
      customDb.data.stays.push({
        id: "sty_seed_102",
        group_booking_id: "grp_seed_102",
        reservation_id: seedRes102Id,
        room_id: "rm_102",
        room_number: "102",
        rent_per_night_paise: 250000,
        discount_value: 0,
        discount_type: "%" as any,
        gst_inclusive: true,
        gst_percent: 5,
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

    if (!customDb.data.stayOccupants.some(o => o.stay_id === "sty_seed_102")) {
      customDb.data.stayOccupants.push(
        { id: "occ_seed_102_lead", stay_id: "sty_seed_102", guest_id: "gst_102", role: "Lead" }
      );
    }
    customDb.reconcileReservationStatuses();
  } catch {
    // Stays exist
  }
  }

  // 9 & 10. Seed Coastal View Food Menu (Single Source of Truth from db/seeds/menu.csv)
  importMenuFromCsv(customDb);

  // 11. Seed System Settings Across 15 Operational & Compliance Categories
  const defaultSettings: { key: string; value: string; category?: string; description?: string }[] = [
    // a) Hotel Profile
    { key: "hotel_name", value: JSON.stringify("Hotel Coastal View Manage by Ani's"), category: "hotel_profile" },
    { key: "display_name", value: JSON.stringify("Hotel Coastal View"), category: "hotel_profile" },
    { key: "property_tagline", value: JSON.stringify("Coastal Hospitality, Effortless Operations"), category: "hotel_profile" },
    { key: "property_address", value: JSON.stringify("PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"), category: "hotel_profile" },
    { key: "address_line1", value: JSON.stringify("PLOT NO.:- Rina Rd"), category: "hotel_profile" },
    { key: "address_line2", value: JSON.stringify("Near Mandarmani Beach"), category: "hotel_profile" },
    { key: "city", value: JSON.stringify("Mandarmani"), category: "hotel_profile" },
    { key: "state", value: JSON.stringify("West Bengal"), category: "hotel_profile" },
    { key: "pin", value: JSON.stringify("721455"), category: "hotel_profile" },
    { key: "property_state_code", value: JSON.stringify("19"), category: "hotel_profile" },
    { key: "total_rooms", value: JSON.stringify(16), category: "hotel_profile" },
    { key: "total_floors", value: JSON.stringify(2), category: "hotel_profile" },
    { key: "gstin", value: JSON.stringify("19BDJPD6308M1Z9"), category: "hotel_profile" },
    { key: "gstin_restaurant", value: JSON.stringify("19BDJPD6308M1Z9"), category: "hotel_profile" },
    { key: "pan", value: JSON.stringify("BDJPD6308M"), category: "hotel_profile" },
    { key: "contact_phone", value: JSON.stringify("78120 27551, +91 96205 36361"), category: "hotel_profile" },
    { key: "contact_email", value: JSON.stringify("coastalviewbyanis@gmail.com"), category: "hotel_profile" },
    { key: "website", value: JSON.stringify("https://hotelcoastalview.com"), category: "hotel_profile" },
    { key: "checkin_time", value: JSON.stringify("11:00 A.M."), category: "hotel_profile" },
    { key: "checkout_time", value: JSON.stringify("9:30 A.M."), category: "hotel_profile" },
    { key: "invoice_footer_note", value: JSON.stringify("Hotel Coastal View Manage by Ani's — GST Invoice"), category: "hotel_profile" },
    { key: "terms_and_conditions", value: JSON.stringify("1. All disputes subject to Contai/Kolkata jurisdiction.\n2. Please hand over keys at the reception desk upon departure.\n3. Check-out time is strictly 9:30 A.M."), category: "hotel_profile" },
    { key: "logo_url", value: JSON.stringify("/logo.png"), category: "hotel_profile" },

    // b) Tax and GST
    { key: "gst_registration_type", value: JSON.stringify("regular"), category: "tax_gst" },
    { key: "gst_igst_enabled", value: JSON.stringify(false), category: "tax_gst" },
    { key: "gst_pricing_mode", value: JSON.stringify("exclusive"), category: "tax_gst" },
    { key: "gst_rounding_policy", value: JSON.stringify("invoice"), category: "tax_gst" },
    { key: "invoice_prefix", value: JSON.stringify("CV/"), category: "tax_gst" },
    { key: "gst_composition_disclaimer", value: JSON.stringify("Composition taxable person, not eligible to collect tax on supplies."), category: "tax_gst" },

    // c) Invoice & Printing
    { key: "invoice_default_format", value: JSON.stringify("A4"), category: "invoice_print" },
    { key: "invoice_brand_color", value: JSON.stringify("#14307a"), category: "invoice_print" },
    { key: "invoice_show_paise", value: JSON.stringify(true), category: "invoice_print" },
    { key: "invoice_show_guest_gstin", value: JSON.stringify(true), category: "invoice_print" },
    { key: "invoice_show_pax", value: JSON.stringify(true), category: "invoice_print" },
    { key: "invoice_show_bill_section", value: JSON.stringify(true), category: "invoice_print" },
    { key: "invoice_signature_labels", value: JSON.stringify({ customer: "CUSTOMER'S SIGN", manager: "MANAGER", billSection: "BILL SECTION" }), category: "invoice_print" },
    { key: "invoice_language", value: JSON.stringify("en"), category: "invoice_print" },
    { key: "invoice_duplicate_label", value: JSON.stringify("DUPLICATE FOR RECIPIENT"), category: "invoice_print" },
    { key: "invoice_footer_text", value: JSON.stringify("CHECK OUT TIME 9:30 A.M."), category: "invoice_print" },

    // e) Restaurant & Waiter Settings
    { key: "restaurant_service_charge_enabled", value: JSON.stringify(false), category: "restaurant" },
    { key: "restaurant_service_charge_percent", value: JSON.stringify(0), category: "restaurant" },
    { key: "restaurant_tips_handling", value: JSON.stringify("separate_cash_pool"), category: "restaurant" },
    { key: "waiter_can_take_payments", value: JSON.stringify(false), category: "restaurant" },
    { key: "waiter_pickup_amber_seconds", value: JSON.stringify(180), category: "restaurant" },
    { key: "waiter_pickup_red_seconds", value: JSON.stringify(360), category: "restaurant" },
    { key: "waiter_table_idle_minutes", value: JSON.stringify(20), category: "restaurant" },
    { key: "waiter_edit_approval_paise", value: JSON.stringify(50000), category: "restaurant" },
    { key: "waiter_void_approval_paise", value: JSON.stringify(30000), category: "restaurant" },
    { key: "waiter_team_pickup_target_seconds", value: JSON.stringify(180), category: "restaurant" },
    { key: "waiter_team_delivery_target_seconds", value: JSON.stringify(300), category: "restaurant" },
    { key: "waiter_delivery_checklist", value: JSON.stringify(["Cutlery", "Napkins", "Sauces", "Drinks", "Room bill slip"]), category: "restaurant" },
    { key: "waiter_quick_notes", value: JSON.stringify(["Less spicy", "No onion", "No garlic", "Extra spicy", "Pack separately"]), category: "restaurant" },
    { key: "waiter_quick_messages", value: JSON.stringify([
      { key: "rush", target: "cook", text: "Rush please — guest waiting" },
      { key: "allergy", target: "cook", text: "Guest allergy — please check ticket" },
      { key: "hold_main", target: "cook", text: "Hold the main course until starter is served" },
      { key: "remake", target: "cook", text: "Remake please — guest reported issue" },
      { key: "clear_table", target: "housekeeping", text: "Please clear & sanitize table" },
      { key: "extra_water", target: "housekeeping", text: "Guest needs water / napkins" }
    ]), category: "restaurant" },

    // g) Payments & Bank
    { key: "payment_enabled_modes", value: JSON.stringify(["cash", "upi", "card", "multi"]), category: "payments" },
    { key: "upi_id", value: JSON.stringify("coastalview@upi"), category: "payments" },
    { key: "bank_name", value: JSON.stringify("State Bank of India"), category: "payments" },
    { key: "account_number", value: JSON.stringify("38920192831"), category: "payments" },
    { key: "ifsc_code", value: JSON.stringify("SBIN0001234"), category: "payments" },
    { key: "bank_branch", value: JSON.stringify("Mandarmani Beach Branch"), category: "payments" },
    { key: "upi_qr_on_receipts", value: JSON.stringify(true), category: "payments" },
    { key: "ONLINE_PAYMENTS_ENABLED", value: JSON.stringify(false), category: "payments" },

    // h) Bookings and Policies
    { key: "advance_percentage", value: JSON.stringify(30), category: "bookings_policies" },
    { key: "booking_hold_minutes", value: JSON.stringify(30), category: "bookings_policies" },
    { key: "booking_expiry_hours", value: JSON.stringify(24), category: "bookings_policies" },
    { key: "online_bookings_auto_accept", value: JSON.stringify(false), category: "bookings_policies" },
    { key: "cancellation_policy", value: JSON.stringify("Free cancellation up to 48 hours prior to check-in. 50% charge for late cancellations."), category: "bookings_policies" },

    // i) Guest Portal
    { key: "guest_portal_enabled", value: JSON.stringify(true), category: "guest_portal" },
    { key: "guest_portal_ordering_start", value: JSON.stringify("07:00"), category: "guest_portal" },
    { key: "guest_portal_ordering_end", value: JSON.stringify("23:00"), category: "guest_portal" },
    { key: "guest_portal_require_mobile_last4", value: JSON.stringify(false), category: "guest_portal" },
    { key: "guest_portal_high_value_paise", value: JSON.stringify(300000), category: "guest_portal" },
    { key: "guest_portal_unverified_retention_hours", value: JSON.stringify(24), category: "guest_portal" },
    { key: "guest_portal_max_items_per_order", value: JSON.stringify(20), category: "guest_portal" },
    { key: "guest_portal_max_order_value_paise", value: JSON.stringify(1500000), category: "guest_portal" },
    { key: "guest_portal_max_orders_per_room_per_hour", value: JSON.stringify(5), category: "guest_portal" },
    { key: "guest_portal_max_failed_attempts_per_room", value: JSON.stringify(5), category: "guest_portal" },
    { key: "guest_portal_failed_attempts_window_minutes", value: JSON.stringify(15), category: "guest_portal" },
    { key: "guest_portal_name_similarity_threshold", value: JSON.stringify(0.65), category: "guest_portal" },
    { key: "guest_portal_max_edit_distance_short", value: JSON.stringify(1), category: "guest_portal" },
    { key: "guest_portal_max_edit_distance_long", value: JSON.stringify(2), category: "guest_portal" },
    { key: "guest_portal_tagline", value: JSON.stringify("In-room dining and guest services"), category: "guest_portal" },

    // j) Compliance [CONFIRM WITH LAWYER]
    { key: "compliance_mandatory_id", value: JSON.stringify(true), category: "compliance" },
    { key: "compliance_min_age_checkin", value: JSON.stringify(18), category: "compliance" },
    { key: "compliance_min_minor_age", value: JSON.stringify(18), category: "compliance" },
    { key: "compliance_form_c_reminder", value: JSON.stringify(true), category: "compliance" },
    { key: "compliance_data_retention_days", value: JSON.stringify(365), category: "compliance" },
    { key: "ip_logging_enabled", value: JSON.stringify(false), category: "compliance" },
    { key: "ip_logging_retention_days", value: JSON.stringify(30), category: "compliance" },

    // k) Notifications & Alarms
    { key: "alarm_escalation_minutes", value: JSON.stringify(10), category: "notifications" },
    { key: "alarm_sound_tone", value: JSON.stringify("bell"), category: "notifications" },
    { key: "quiet_hours_start", value: JSON.stringify("23:00"), category: "notifications" },
    { key: "quiet_hours_end", value: JSON.stringify("06:00"), category: "notifications" },

    // n) Data & Backup
    { key: "backup_retention_days", value: JSON.stringify(30), category: "data_backup" },
    { key: "last_backup_timestamp", value: JSON.stringify(now), category: "data_backup" }
  ];

  for (const s of defaultSettings) {
    if (!customDb.getSetting(s.key)) {
      customDb.insertSetting({
        key: s.key,
        value: s.value,
        category: s.category,
        description: s.description || `System setting for ${s.key}`,
        updated_at: now
      });
    }
  }

  // 12. Seed Room Items Catalogue
  const defaultRoomItems = [
    { id: "rit_towel", name: "Fresh Bath Towel", name_hi: "नया तौलिया", photo_url: "/assets/items/towel.jpg", limit_per_request: 4, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "998721", gst_percent: 18, active: true, sort_order: 1 },
    { id: "rit_soap", name: "Bathing Soap & Shampoo Kit", name_hi: "साबुन और शैम्पू किट", photo_url: "/assets/items/soap.jpg", limit_per_request: 4, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 2 },
    { id: "rit_water", name: "Packaged Mineral Water (1L)", name_hi: "मिनरल वाटर बोतल", photo_url: "/assets/items/water.jpg", limit_per_request: 4, is_free: true, rate_paise: 0, tax_category_id: "beverages", sac_code: "996332", gst_percent: 5, active: true, sort_order: 3 },
    { id: "rit_pillow", name: "Extra Feather Pillow", name_hi: "अतिरिक्त तकिया", photo_url: "/assets/items/pillow.jpg", limit_per_request: 2, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 4 },
    { id: "rit_blanket", name: "Warm Woolen Blanket", name_hi: "गर्म कंबल", photo_url: "/assets/items/blanket.jpg", limit_per_request: 2, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 5 },
    { id: "rit_dental", name: "Toothbrush & Dental Kit", name_hi: "टूथब्रश और डेंटल किट", photo_url: "/assets/items/dental.jpg", limit_per_request: 4, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 6 },
    { id: "rit_slippers", name: "Bedroom Slippers", name_hi: "कमरे की चप्पल", photo_url: "/assets/items/slippers.jpg", limit_per_request: 2, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 7 },
    { id: "rit_iron", name: "Iron & Ironing Board", name_hi: "इस्त्री और बोर्ड", photo_url: "/assets/items/iron.jpg", limit_per_request: 1, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 8 },
    { id: "rit_hairdryer", name: "Hairdryer", name_hi: "हेयर ड्रायर", photo_url: "/assets/items/hairdryer.jpg", limit_per_request: 1, is_free: true, rate_paise: 0, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 9 },
    { id: "rit_shaving", name: "Shaving Kit (Disposable Razor + Gel)", name_hi: "शेविंग किट", photo_url: "/assets/items/shaving.jpg", limit_per_request: 2, is_free: false, rate_paise: 6000, tax_category_id: "other_services", sac_code: "999799", gst_percent: 18, active: true, sort_order: 10 }
  ];

  for (const item of defaultRoomItems) {
    if (!(customDb.data.roomItemCatalogue || []).some((i: any) => i.id === item.id)) {
      customDb.insertRoomItemCatalogue({
        ...item,
        created_at: now,
        updated_at: now
      });
    }
  }

  // 13. Seed Tables and Staff Shifts (demo shifts only when in test mode or explicitly seeded active)
  customDb.ensureTables();
  if (process.env.NODE_ENV === "test" || options?.forceSeedUsers) {
    for (const uid of ["usr_waiter", "usr_cook", "usr_housekeeping"]) {
      const u = customDb.findUserById(uid);
      if (u && u.is_active !== false) {
        customDb.toggleStaffShift(uid, true);
      }
    }
  }

  // 14. One-time clear of initial/auto-seeded recipes outside test mode so staff can create recipes manually
  const RECIPES_CLEARED_KEY = "inventory_recipes_cleared_manual_2026_12_08";
  if (process.env.NODE_ENV !== "test" && !customDb.getSetting(RECIPES_CLEARED_KEY)) {
    const clearedCount = (customDb.data.recipes || []).length;
    customDb.data.recipes = [];
    customDb.data.recipeVersions = [];
    customDb.data.recipeLines = [];
    customDb.insertSetting({
      key: RECIPES_CLEARED_KEY,
      value: JSON.stringify(true),
      category: "inventory",
      description: "One-time clear of initial recipes so recipes are created manually",
      updated_at: now
    });
    if (clearedCount > 0) {
      console.log(`Cleared ${clearedCount} initial/auto-seeded recipe(s) so recipes can be created manually.`);
    }
  }

  console.log("Database seeded: 16 rooms, 2 floors, room types, CA tax slabs, sample stays, F&B menu, tables, shifts.");
}
