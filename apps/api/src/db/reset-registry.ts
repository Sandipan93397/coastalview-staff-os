/**
 * Single Source of Truth Registry for Safe "Reset Test Data" Tool.
 * Every JSON DatabaseState collection and every PostgreSQL table in infra/migrations/*.sql
 * MUST be classified here as KEEP or CLEAR (for each preset).
 *
 * A build-time Vitest test fails if any table/collection is missing from this registry.
 */

export type ResetAction = "KEEP" | "CLEAR";
export type ResetPreset = "keep-setup" | "keep-setup-and-guests" | "full-factory" | "custom";

export interface ResetRegistryEntry {
  /** JSON store key in DatabaseState (or null if PG-only table) */
  jsonKey: string | null;
  /** PostgreSQL table name in infra/migrations (or null if JSON-only collection) */
  pgTable: string | null;
  /** Default action under preset "keep-setup" */
  defaultAction: ResetAction;
  /** Action under preset "keep-setup-and-guests" */
  guestsPresetAction: ResetAction;
  /** Action under preset "full-factory" */
  factoryPresetAction: ResetAction;
  /** Deletion order priority for CLEAR tables (higher = delete earlier, children before parents) */
  deleteOrder: number;
  /** True if append-only in Postgres (requires maintenance role to delete) */
  appendOnly?: boolean;
  /** Notes on row-level filtering or post-reset state normalization */
  note?: string;
}

export const RESET_REGISTRY: ResetRegistryEntry[] = [
  // ======================== RBAC, STAFF & DEVICES (KEEP) ========================
  { jsonKey: "roles", pgTable: "roles", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "KEEP", deleteOrder: 0 },
  { jsonKey: "permissions", pgTable: "permissions", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "KEEP", deleteOrder: 0 },
  { jsonKey: "rolePermissions", pgTable: "role_permissions", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "KEEP", deleteOrder: 0 },
  { jsonKey: "users", pgTable: "users", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "KEEP", deleteOrder: 10, note: "Keep 8 real staff; remove demo/test users (full-factory keeps Owner only)" },
  { jsonKey: "staffShifts", pgTable: "staff_shifts", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30 },
  { jsonKey: "devices", pgTable: "devices", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30, note: "Kept by default so phones stay signed in; cleared with --clear-devices" },
  { jsonKey: "staffPushDevices", pgTable: "staff_push_devices", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30, note: "Kept by default so phones stay registered; cleared with --clear-devices" },
  { jsonKey: "staffStatuses", pgTable: "staff_statuses", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30, note: "Reset all kept staff to OFF_DUTY & AVAILABLE" },
  { jsonKey: "staffLoads", pgTable: null, defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30, note: "Reset all staff loads to 0" },

  // ======================== PROPERTY, RATES & SETTINGS (KEEP) ========================
  { jsonKey: "floors", pgTable: "floors", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 15 },
  { jsonKey: "roomTypes", pgTable: "room_types", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 15 },
  { jsonKey: "rooms", pgTable: "rooms", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20, note: "Reset all rooms to AVAILABLE and clean" },
  { jsonKey: "taxRates", pgTable: "tax_rates", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "taxCategories", pgTable: "tax_categories", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "accommodationSlabs", pgTable: "accommodation_slabs", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "systemSettings", pgTable: "system_settings", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "KEEP", deleteOrder: 0, note: "Increment data_epoch; full-factory resets non-epoch settings to defaults" },
  { jsonKey: "whatsappTemplates", pgTable: null, defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "inventorySettings", pgTable: "inventory_settings", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },

  // ======================== MENU, TABLES & CATALOGUES (KEEP) ========================
  { jsonKey: "menuCategories", pgTable: "menu_categories", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 15 },
  { jsonKey: "menuItems", pgTable: "menu_items", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "menuVariants", pgTable: null, defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 25 },
  { jsonKey: "menuItemOptions", pgTable: null, defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 25 },
  { jsonKey: "menuModifiers", pgTable: null, defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 25 },
  { jsonKey: "menuNotices", pgTable: null, defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 25 },
  { jsonKey: "servicesCatalogue", pgTable: "services_catalogue", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "roomItemCatalogue", pgTable: "room_item_catalogue", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "restaurantTables", pgTable: "restaurant_tables", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20, note: "Reset all tables to status='free', current_order_id=null" },
  { jsonKey: "waiterFavouriteItems", pgTable: "waiter_favourite_items", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30 },
  { jsonKey: "quickMessages", pgTable: "quick_messages", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30 },

  // ======================== INVENTORY DEFINITIONS & RECIPES (KEEP) ========================
  { jsonKey: "inventoryCategories", pgTable: "inventory_categories", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 15 },
  { jsonKey: "suppliers", pgTable: "suppliers", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 15 },
  { jsonKey: "inventoryItems", pgTable: "inventory_items", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20, note: "Keep definitions; reset cached cost/on-hand to 0" },
  { jsonKey: "unitConversions", pgTable: "unit_conversions", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 25 },
  { jsonKey: "recipes", pgTable: "recipes", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "recipeVersions", pgTable: "recipe_versions", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 25 },
  { jsonKey: "recipeLines", pgTable: "recipe_lines", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 30 },
  { jsonKey: "expenseCategories", pgTable: "expense_categories", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 15 },
  { jsonKey: "expenseVendors", pgTable: "expense_vendors", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 15 },

  // ======================== SESSIONS & AUTH LOGS (CLEAR) ========================
  { jsonKey: "userSessions", pgTable: "user_sessions", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90, note: "End all sessions so everyone signs in again" },
  { jsonKey: "reportsOtpChallenges", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "reportsUnlockSessions", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "loginAttempts", pgTable: "login_attempts", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },

  // ======================== GUESTS & ID DOCUMENTS (CLEAR in keep-setup, KEEP in keep-setup-and-guests) ========================
  { jsonKey: "guests", pgTable: "guests", defaultAction: "CLEAR", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 40 },
  { jsonKey: "bookingGuests", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 70 },
  { jsonKey: "bookingIdDocuments", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 75 },

  // ======================== RESERVATIONS, STAYS & COMPLIANCE (CLEAR) ========================
  { jsonKey: "stayExtensions", pgTable: "stay_extensions", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 80 },
  { jsonKey: "scheduledRoomMoves", pgTable: "scheduled_room_moves", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 80 },
  { jsonKey: "hourlyExtensions", pgTable: "hourly_extensions", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 80 },
  { jsonKey: "stayPriceHistory", pgTable: "stay_price_history", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 80 },
  { jsonKey: "stayOccupants", pgTable: "stay_occupants", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 80 },
  { jsonKey: "complianceTasks", pgTable: "compliance_tasks", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 80 },
  { jsonKey: "folioCharges", pgTable: "folio_charges", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "stays", pgTable: "stays", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 55 },
  { jsonKey: "reservationRooms", pgTable: "reservation_rooms", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 65 },
  { jsonKey: "reservations", pgTable: "reservations", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 60 },
  { jsonKey: "companies", pgTable: "companies", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 45 },
  { jsonKey: "groupBookings", pgTable: "group_bookings", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 50 },
  { jsonKey: "groupRooms", pgTable: "group_rooms", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 62 },
  { jsonKey: "groupGuests", pgTable: "group_guests", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 72 },
  { jsonKey: "groupPaymentSchedule", pgTable: "group_payment_schedule", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 75 },
  { jsonKey: "groupFolioRules", pgTable: "group_folio_rules", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 75 },
  { jsonKey: "groupStatusHistory", pgTable: "group_status_history", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 75 },
  { jsonKey: "groupDocuments", pgTable: "group_documents", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 75 },
  { jsonKey: "setMenus", pgTable: "set_menus", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "setMenuItems", pgTable: "set_menu_items", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 25 },
  { jsonKey: "serviceCatalogue", pgTable: "service_catalogue", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "CLEAR", deleteOrder: 20 },
  { jsonKey: "groupMeals", pgTable: "group_meals", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 74 },
  { jsonKey: "groupMealItems", pgTable: "group_meal_items", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 78 },
  { jsonKey: "groupServices", pgTable: "group_services", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 74 },
  { jsonKey: "groupTasks", pgTable: "group_tasks", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 76 },
  { jsonKey: "groupMembers", pgTable: "group_members", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 73 },
  { jsonKey: "memberDocuments", pgTable: "member_documents", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 79 },
  { jsonKey: "memberUploadLinks", pgTable: "member_upload_links", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 78 },
  { jsonKey: "invoiceSections", pgTable: "invoice_sections", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 91 },
  { jsonKey: "bookingStatusHistory", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 75 },
  { jsonKey: "preArrivalLinks", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 75 },
  { jsonKey: "bookingMessages", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 75 },
  { jsonKey: "onlineBookingRequests", pgTable: "online_booking_requests", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 65 },
  { jsonKey: "roomBlocks", pgTable: "room_blocks", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 65 },
  { jsonKey: "roomStatusHistory", pgTable: "room_status_history", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 70 },
  { jsonKey: "calendarAlerts", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 70 },

  // ======================== BILLING, INVOICES & PAYMENTS (CLEAR) ========================
  { jsonKey: "externalPayments", pgTable: "external_payments", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95, appendOnly: true },
  { jsonKey: "invoices", pgTable: "invoices", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90, appendOnly: true },
  { jsonKey: "checkoutInvoices", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "idempotencyRecords", pgTable: "idempotency_records", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: null, pgTable: "invoice_sequences", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90, note: "Reset invoice numbering to 000001" },

  // ======================== RESTAURANT, ORDERS & KOTS (CLEAR) ========================
  { jsonKey: "orderItems", pgTable: "order_items", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95 },
  { jsonKey: "kots", pgTable: "kots", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "orderStatusHistory", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "orderEdits", pgTable: "order_edits", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "orderIssues", pgTable: "order_issues", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "orderDraftKeys", pgTable: "order_draft_keys", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "tips", pgTable: "tips", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "waiterCashCollections", pgTable: "waiter_cash_collections", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "settlementBills", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "tableAssignments", pgTable: "table_assignments", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "tableReservations", pgTable: "table_reservations", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "orders", pgTable: "orders", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 88 },

  // ======================== GUEST PORTAL & VERIFICATION (CLEAR) ========================
  { jsonKey: "portalServiceRequests", pgTable: "portal_service_requests", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "guestPortalTokens", pgTable: "guest_portal_tokens", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 88 },
  { jsonKey: "guestPortalSessions", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 88 },
  { jsonKey: "verificationAttempts", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 88 },
  { jsonKey: "roomUnverifiedLocks", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 88 },

  // ======================== HOUSEKEEPING, ALARMS & ROUTING (CLEAR) ========================
  { jsonKey: "housekeepingTasks", pgTable: "housekeeping_tasks", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "lostAndFoundItems", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "linenRequests", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "alarmDeliveries", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95 },
  { jsonKey: "alarmEvents", pgTable: "alarm_events", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 94 },
  { jsonKey: "alarms", pgTable: "alarms", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "jobAssignments", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95 },
  { jsonKey: "jobOffers", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 94 },
  { jsonKey: "workQueue", pgTable: "work_queue", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },

  // ======================== ATTENDANCE, LOGS & EXPENSES (CLEAR) ========================
  { jsonKey: "staffAttendance", pgTable: "staff_attendance", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "shiftHandoverNotes", pgTable: "shift_handover_notes", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "emailLogs", pgTable: "email_logs", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "whatsappLogs", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "whatsappConsents", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "settingHistory", pgTable: "setting_history", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "expenses", pgTable: "expenses", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "menuPriceHistory", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },
  { jsonKey: "scheduledPriceChanges", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 85 },

  // ======================== INVENTORY TRANSACTIONS (CLEAR) ========================
  { jsonKey: "stockReservations", pgTable: "stock_reservations", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95 },
  { jsonKey: "stockCountLines", pgTable: "stock_count_lines", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95 },
  { jsonKey: "stockCounts", pgTable: "stock_counts", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "purchaseLines", pgTable: "purchase_lines", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95 },
  { jsonKey: "supplierPayments", pgTable: "supplier_payments", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 95 },
  { jsonKey: "purchaseReceipts", pgTable: "purchase_receipts", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "stockBatches", pgTable: "stock_batches", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 92 },
  { jsonKey: "stockLedger", pgTable: "stock_ledger", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90, appendOnly: true },
  { jsonKey: "wastageRecords", pgTable: "wastage_records", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "inventoryAlerts", pgTable: "inventory_alerts", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },
  { jsonKey: "ingredientPriceHistory", pgTable: null, defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 90 },

  // ======================== AUDIT & INTERNAL SNAPSHOT META ========================
  { jsonKey: "auditLogs", pgTable: "audit_logs", defaultAction: "CLEAR", guestsPresetAction: "CLEAR", factoryPresetAction: "CLEAR", deleteOrder: 99, appendOnly: true, note: "Cleared then 1 reset summary audit entry written" },
  { jsonKey: null, pgTable: "schema_migrations", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "KEEP", deleteOrder: 0, note: "Migration history must always be kept" },
  { jsonKey: null, pgTable: "app_state_collections", defaultAction: "KEEP", guestsPresetAction: "KEEP", factoryPresetAction: "KEEP", deleteOrder: 0, note: "Synced from reset JSON/state collections" }
];

export function resolveActionForPreset(
  entry: ResetRegistryEntry,
  preset: ResetPreset,
  customOverrides?: Record<string, ResetAction>
): ResetAction {
  if (preset === "custom" && customOverrides) {
    const key = entry.jsonKey || entry.pgTable || "";
    if (key && customOverrides[key]) return customOverrides[key];
    if (entry.pgTable && customOverrides[entry.pgTable]) return customOverrides[entry.pgTable];
  }
  if (preset === "keep-setup-and-guests") return entry.guestsPresetAction;
  if (preset === "full-factory") return entry.factoryPresetAction;
  return entry.defaultAction;
}
