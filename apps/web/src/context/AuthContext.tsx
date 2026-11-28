import React, { createContext, useContext, useState } from "react";
import { AuthUser } from "@coastal-view/shared";

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (user: AuthUser) => void;
  logout: () => Promise<void>;
  switchRoleDemo: (role: string) => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: false,
  login: () => {},
  logout: async () => {},
  switchRoleDemo: () => {}
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>({
    id: "usr_manager",
    email: "manager@coastalview.local",
    fullName: "Pooja Sharma",
    role: "manager",
    permissions: ["*"],
    totpEnabled: true,
    isActive: true
  });
  const [loading] = useState(false);

  const login = (newUser: AuthUser) => {
    setUser(newUser);
  };

  const logout = async () => {
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Ignored
    }
    setUser(null);
  };

  const switchRoleDemo = (role: string) => {
    const rolesMapping: Record<string, { name: string; email: string }> = {
      owner: { name: "Anirban Banerjee", email: "owner@coastalview.local" },
      manager: { name: "Pooja Sharma", email: "manager@coastalview.local" },
      reception: { name: "Siddharth Roy", email: "reception@coastalview.local" },
      waiter: { name: "Amit Halder", email: "waiter@coastalview.local" },
      cook: { name: "Chef Suresh Das", email: "cook@coastalview.local" },
      housekeeping: { name: "Rina Mondal", email: "housekeeping@coastalview.local" }
    };

    const details = rolesMapping[role] || { name: "Staff Member", email: `${role}@coastalview.local` };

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
    <AuthContext.Provider value={{ user, loading, login, logout, switchRoleDemo }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
