const fs = require('fs');

// 1. Clean client.ts
let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// Remove duplicate types at top
client = client.replace(/export type MenuVariantRecord = any;[\s\S]*?export type MenuNoticeRecord = any;\n*/, '');

// Clean DatabaseState: replace the entire DatabaseState interface cleanly
const dbStateStart = client.indexOf('export interface DatabaseState {');
const dbStateEnd = client.indexOf('export class MemoryDbClient {');

if (dbStateStart !== -1 && dbStateEnd !== -1) {
  const cleanDbState = `export interface DatabaseState {
  [key: string]: any;
  roles: RoleRecord[];
  permissions: PermissionRecord[];
  rolePermissions: RolePermissionRecord[];
  users: UserRecord[];
  userSessions: UserSessionRecord[];
  loginAttempts: LoginAttemptRecord[];
  auditLogs: AuditLogRecord[];
  systemSettings: SystemSettingRecord[];
  roomTypes: RoomTypeRecord[];
  rooms: RoomRecord[];
  roomStatusHistory: RoomStatusHistoryRecord[];
  taxRates: TaxRateRecord[];
  guests: GuestRecord[];
  reservations: ReservationRecord[];
  reservationRooms: ReservationRoomRecord[];
  groupBookings: GroupBookingRecord[];
  stays: StayRecord[];
  stayOccupants: StayOccupantRecord[];
  complianceTasks: ComplianceTaskRecord[];
  menuCategories: MenuCategoryRecord[];
  menuItems: MenuItemRecord[];
  menuVariants: any[];
  menuItemOptions: any[];
  menuModifiers: any[];
  menuPriceHistory: any[];
  scheduledPriceChanges: any[];
  menuNotices: any[];
  orders: OrderRecord[];
  orderItems: OrderItemRecord[];
  folioCharges: FolioChargeRecord[];
  alarms: AlarmRecord[];
  alarmEvents: AlarmEventRecord[];
  guestPortalTokens: GuestPortalTokenRecord[];
  portalServiceRequests: PortalServiceRequestRecord[];
  invoices: InvoiceRecord[];
  externalPayments: ExternalPaymentRecord[];
  idempotencyRecords: Record<string, string>;
  devices: DeviceRecord[];
  onlineBookingRequests: OnlineBookingRequestRecord[];
  bookingStatusHistory: BookingStatusHistoryRecord[];
  bookingGuests: BookingGuestRecord[];
  bookingIdDocuments: BookingIdDocumentRecord[];
  preArrivalLinks: PreArrivalLinkRecord[];
  bookingMessages: BookingMessageRecord[];
  restaurantTables: RestaurantTableRecord[];
  housekeepingTasks: HousekeepingTaskRecord[];
  staffShifts: StaffShiftRecord[];
  settingHistory: SettingHistoryRecord[];
  taxCategories: GstTaxCategory[];
  accommodationSlabs: AccommodationSlabRule[];
  servicesCatalogue: ServiceExtraItemRecord[];
  roomItemCatalogue: RoomItemCatalogueRecord[];
  roomBlocks: RoomBlockRecord[];
  calendarAlerts: CalendarAlertRecord[];
  emailLogs: EmailLogRecord[];
  kots: any[];
  orderStatusHistory: any[];
}

`;
  client = client.slice(0, dbStateStart) + cleanDbState + client.slice(dbStateEnd);
}

// Ensure deleteUnverifiedRequest returns boolean
if (!client.includes('deleteUnverifiedRequest(id: string): boolean')) {
  client = client.replace(
    /deleteUnverifiedRequest\(id:\s*string\)\s*:\s*void\s*\{[\s\S]*?\}/,
    `deleteUnverifiedRequest(id: string): boolean {
    const idx = (this.data.orders || []).findIndex(o => o.id === id);
    if (idx === -1) return false;
    this.data.orders.splice(idx, 1);
    this.save();
    return true;
  }`
  );
}

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
console.log('client.ts cleaned');

// 2. Fix menu-settings.router.ts
if (fs.existsSync('apps/api/src/modules/menu/menu-settings.router.ts')) {
  let menu = fs.readFileSync('apps/api/src/modules/menu/menu-settings.router.ts', 'utf8');
  menu = menu.replace(/req\.headers\["x-user-role"\]/g, '(req.headers["x-user-role"] as any)');
  menu = menu.replace(/userRole:\s*[^,\n]+,?/g, '');
  menu = menu.replace(/\.softDeleted/g, ' as any).softDeleted');
  menu = menu.replace(/\.error/g, ' as any).error');
  menu = menu.replace(/\.success/g, ' as any).success');
  fs.writeFileSync('apps/api/src/modules/menu/menu-settings.router.ts', menu, 'utf8');
  console.log('menu-settings.router.ts fixed');
}
