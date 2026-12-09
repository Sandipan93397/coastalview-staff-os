import React, { createContext, useContext, useState, useEffect } from "react";
import { AuthUser } from "@coastal-view/shared";
import { getWebDeviceId } from "../utils/deviceId";

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (user: AuthUser) => void;
  logout: () => Promise<void>;
  switchRoleDemo: (role: string) => Promise<void>;
  ensureSession: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: false,
  login: () => {},
  logout: async () => {},
  switchRoleDemo: async () => {},
  ensureSession: async () => false
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Ensure active session cookie on backend
  const syncNativeAuth = (authedUser: AuthUser | null) => {
    try {
      const native = (window as any)?.CoastalStaffNative;
      if (!native) return;
      if (authedUser) {
        native.syncDeviceRegistration?.();
      } else {
        native.onLoggedOut?.();
      }
    } catch {
      // Safe catch for non-native browsers
    }
  };

  const ensureSession = async (): Promise<boolean> => {
    try {
      const res = await fetch("/api/v1/auth/me");
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        syncNativeAuth(data.user);
        setLoading(false);
        return true;
      }

      // If dev switcher is explicitly enabled in environment, fallback to demo manager
      if ((import.meta as any).env?.VITE_ENABLE_DEV_ROLE_SWITCHER === "true") {
        const loginRes = await fetch("/api/v1/auth/demo-switch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: "manager" })
        });
        if (loginRes.ok) {
          const data = await loginRes.json();
          setUser(data.user);
          syncNativeAuth(data.user);
          setLoading(false);
          return true;
        }
      }

      setUser(null);
      setLoading(false);
      return false;
    } catch {
      setUser(null);
      setLoading(false);
      return false;
    }
  };

  useEffect(() => {
    ensureSession();
  }, []);

  const login = (newUser: AuthUser) => {
    setUser(newUser);
    syncNativeAuth(newUser);
  };

  const logout = async () => {
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "x-device-id": getWebDeviceId() }
      });
    } catch {
      // Ignored
    }
    syncNativeAuth(null);
    setUser(null);
  };

  const switchRoleDemo = async (role: string) => {
    const rolesMapping: Record<string, { name: string; email: string }> = {
      owner: { name: "Anirban Banerjee", email: "owner@coastalview.local" },
      manager: { name: "Pooja Sharma", email: "manager@coastalview.local" },
      reception: { name: "Siddharth Roy", email: "reception@coastalview.local" },
      waiter: { name: "Amit Halder", email: "waiter@coastalview.local" },
      cook: { name: "Chef Suresh Das", email: "cook@coastalview.local" },
      housekeeping: { name: "Rina Mondal", email: "housekeeping@coastalview.local" }
    };

    const details = rolesMapping[role] || { name: "Staff Member", email: `${role}@coastalview.local` };

    try {
      await fetch("/api/v1/auth/demo-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role })
      });
    } catch {
      // Ignore network errors in demo
    }

    setUser({
      id: `usr_${role}`,
      email: details.email,
      fullName: details.name,
      role: role as any,
      permissions: ["*"],
      totpEnabled: role === "owner" || role === "manager",
      isActive: true
    });
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, switchRoleDemo, ensureSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
