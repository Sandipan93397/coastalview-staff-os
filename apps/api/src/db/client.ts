import crypto from "crypto";
import fs from "fs";
import path from "path";
import { config } from "../config/env.js";

export interface RoleRecord {
  id: string;
  name: string;
  description?: string | null;
  created_at: string;
}

export interface PermissionRecord {
  id: string;
  code: string;
  description?: string | null;
}

export interface RolePermissionRecord {
  role_id: string;
  permission_id: string;
}

export interface UserRecord {
  id: string;
  email: string;
  full_name: string;
  role_id: string;
  password_hash: string;
  totp_secret?: string | null;
  totp_enabled: boolean;
  is_active: boolean;
  locked_until?: string | null;
  failed_login_count: number;
  created_at: string;
  updated_at: string;
}

export interface UserSessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  user_agent?: string | null;
  ip_address?: string | null;
  is_revoked: boolean;
  expires_at: string;
  created_at: string;
  last_active_at: string;
}

export interface LoginAttemptRecord {
  id: string;
  email: string;
  ip_address?: string | null;
  success: boolean;
  failure_reason?: string | null;
  attempted_at: string;
}

export interface AuditLogRecord {
  id: string;
  user_id?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  before_state?: string | null;
  after_state?: string | null;
  reason?: string | null;
  ip_address?: string | null;
  created_at: string;
}

export interface SystemSettingRecord {
  key: string;
  value: string;
  description?: string | null;
  updated_by?: string | null;
  updated_at: string;
}

export interface DatabaseState {
  roles: RoleRecord[];
  permissions: PermissionRecord[];
  rolePermissions: RolePermissionRecord[];
  users: UserRecord[];
  userSessions: UserSessionRecord[];
  loginAttempts: LoginAttemptRecord[];
  auditLogs: AuditLogRecord[];
  systemSettings: SystemSettingRecord[];
}

export class MemoryDbClient {
  public data: DatabaseState = {
    roles: [],
    permissions: [],
    rolePermissions: [],
    users: [],
    userSessions: [],
    loginAttempts: [],
    auditLogs: [],
    systemSettings: []
  };

  public filePath: string | null = null;

  constructor(filePath?: string) {
    if (filePath && filePath !== ":memory:") {
      this.filePath = path.resolve(filePath);
      this.load();
    }
  }

  public load() {
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, "utf-8");
        this.data = JSON.parse(raw);
      } catch (err) {
        console.warn("Could not load DB state, starting fresh", err);
      }
    }
  }

  public save() {
    if (this.filePath) {
      try {
        fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
        fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), "utf-8");
      } catch (err) {
        console.error("Could not persist DB state", err);
      }
    }
  }

  // Roles
  getRoles(): RoleRecord[] {
    return [...this.data.roles];
  }
  findRoleByName(name: string): RoleRecord | undefined {
    return this.data.roles.find(r => r.name === name);
  }
  findRoleById(id: string): RoleRecord | undefined {
    return this.data.roles.find(r => r.id === id);
  }
  insertRole(role: RoleRecord) {
    if (!this.data.roles.some(r => r.id === role.id || r.name === role.name)) {
      this.data.roles.push(role);
      this.save();
    }
  }

  // Permissions
  getPermissions(): PermissionRecord[] {
    return [...this.data.permissions];
  }
  insertPermission(perm: PermissionRecord) {
    if (!this.data.permissions.some(p => p.id === perm.id || p.code === perm.code)) {
      this.data.permissions.push(perm);
      this.save();
    }
  }

  // Role Permissions
  insertRolePermission(rp: RolePermissionRecord) {
    if (!this.data.rolePermissions.some(x => x.role_id === rp.role_id && x.permission_id === rp.permission_id)) {
      this.data.rolePermissions.push(rp);
      this.save();
    }
  }
  getPermissionsForRole(roleId: string): string[] {
    const permIds = this.data.rolePermissions
      .filter(rp => rp.role_id === roleId)
      .map(rp => rp.permission_id);

    return this.data.permissions
      .filter(p => permIds.includes(p.id))
      .map(p => p.code);
  }

  // Users
  getUsers(): UserRecord[] {
    return [...this.data.users];
  }
  findUserByEmail(email: string): UserRecord | undefined {
    return this.data.users.find(u => u.email.toLowerCase() === email.toLowerCase());
  }
  findUserById(id: string): UserRecord | undefined {
    return this.data.users.find(u => u.id === id);
  }
  insertUser(user: UserRecord) {
    if (!this.data.users.some(u => u.id === user.id || u.email === user.email)) {
      this.data.users.push(user);
      this.save();
    }
  }
  updateUser(id: string, updates: Partial<UserRecord>) {
    const user = this.data.users.find(u => u.id === id);
    if (user) {
      Object.assign(user, updates, { updated_at: new Date().toISOString() });
      this.save();
    }
  }

  // Sessions
  insertSession(session: UserSessionRecord) {
    this.data.userSessions.push(session);
    this.save();
  }
  findSessionByTokenHash(tokenHash: string): UserSessionRecord | undefined {
    return this.data.userSessions.find(s => s.token_hash === tokenHash && !s.is_revoked);
  }
  revokeSession(sessionId: string) {
    const session = this.data.userSessions.find(s => s.id === sessionId);
    if (session) {
      session.is_revoked = true;
      this.save();
    }
  }
  revokeUserSessions(userId: string) {
    this.data.userSessions.forEach(s => {
      if (s.user_id === userId) {
        s.is_revoked = true;
      }
    });
    this.save();
  }

  // Login Attempts
  insertLoginAttempt(attempt: LoginAttemptRecord) {
    this.data.loginAttempts.push(attempt);
    this.save();
  }

  // Audit Logs (Immutable append-only: no update/delete exposed)
  insertAuditLog(log: AuditLogRecord) {
    this.data.auditLogs.push(log);
    this.save();
  }
  getAuditLogs(limit = 100): AuditLogRecord[] {
    return [...this.data.auditLogs].reverse().slice(0, limit);
  }

  // Settings
  insertSetting(setting: SystemSettingRecord) {
    const existing = this.data.systemSettings.find(s => s.key === setting.key);
    if (existing) {
      existing.value = setting.value;
      existing.updated_at = setting.updated_at;
    } else {
      this.data.systemSettings.push(setting);
    }
    this.save();
  }
  getSettings(): SystemSettingRecord[] {
    return [...this.data.systemSettings];
  }
  getSetting(key: string): SystemSettingRecord | undefined {
    return this.data.systemSettings.find(s => s.key === key);
  }

  reset() {
    this.data = {
      roles: [],
      permissions: [],
      rolePermissions: [],
      users: [],
      userSessions: [],
      loginAttempts: [],
      auditLogs: [],
      systemSettings: []
    };
    this.save();
  }
}

export const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");
