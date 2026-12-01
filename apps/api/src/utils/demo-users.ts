import type { UserRecord, LocalJsonDb } from "../db/client.js";

export const DEMO_USER_IDS = new Set<string>([
  "usr_owner",
  "usr_manager",
  "usr_reception",
  "usr_waiter",
  "usr_cook",
  "usr_housekeeping",
  "usr_waiter2",
  "usr_cook2",
  "usr_housekeeping2"
]);

export const DEMO_USER_USERNAMES = new Set<string>([
  "owner",
  "manager",
  "reception",
  "waiter",
  "cook",
  "housekeeping",
  "waiter2",
  "cook2",
  "housekeeping2"
]);

export function isDemoUser(u: Pick<UserRecord, "id" | "username" | "email" | "is_demo">): boolean {
  if (u.is_demo === true) return true;
  if (u.is_demo === false) return false;
  if (u.id && DEMO_USER_IDS.has(u.id)) return true;
  const email = (u.email || "").trim().toLowerCase();
  const username = (u.username || "").trim().toLowerCase();
  if (email.endsWith("@coastalview.local") && DEMO_USER_USERNAMES.has(username)) {
    return true;
  }
  return false;
}

export function findActiveDemoUsers(users: UserRecord[]): UserRecord[] {
  return users.filter(u => isDemoUser(u) && u.is_active !== false);
}

export function assertProductionSafeStartup(
  customDb: Pick<LocalJsonDb, "getUsers">,
  options?: { nodeEnv?: string; devRoleSwitcherEnabled?: boolean }
): void {
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  if (nodeEnv !== "production") return;

  if (options?.devRoleSwitcherEnabled) {
    throw new Error("FATAL: ENABLE_DEV_ROLE_SWITCHER must remain false in production.");
  }

  const activeDemos = findActiveDemoUsers(customDb.getUsers());
  if (activeDemos.length > 0) {
    const list = activeDemos.map(u => `${u.username} (${u.id})`).join(", ");
    throw new Error(
      `FATAL: Production server refused to start because active development demo user(s) exist: ${list}. Deactivate all demo accounts first.`
    );
  }
}
