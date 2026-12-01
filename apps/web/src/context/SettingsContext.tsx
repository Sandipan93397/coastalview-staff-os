import React, { createContext, useContext, useState, useEffect, useCallback } from "react";

interface SettingsContextType {
  settings: Record<string, any>;
  hotelName: string;
  displayName: string;
  tagline: string;
  address: string;
  phones: string;
  email: string;
  gstin: string;
  checkoutTime: string;
  brandColor: string;
  logoUrl?: string;
  refreshSettings: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextType | undefined>(undefined);

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<Record<string, any>>({
    hotel_name: "Hotel Coastal View Manage by Ani's",
    display_name: "Hotel Coastal View",
    property_tagline: "Coastal Hospitality, Effortless Operations",
    property_address: "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455",
    contact_phone: "78120 27551, +91 96205 36361",
    contact_email: "coastalviewbyanis@gmail.com",
    gstin: "19BDJPD6308M1Z9",
    checkout_time: "9:30 A.M.",
    invoice_brand_color: "#14307a"
  });

  const fetchSettings = useCallback(async () => {
    try {
      // Use public endpoint accessible by all users and guests
      const res = await fetch("/api/v1/settings/public");
      if (res.ok) {
        const data = await res.json();
        if (data.settings) {
          setSettings((prev) => ({ ...prev, ...data.settings }));
        }
      }
    } catch (err) {
      console.warn("Failed to fetch public settings:", err);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const value: SettingsContextType = {
    settings,
    hotelName: settings.hotel_name || "Hotel Coastal View Manage by Ani's",
    displayName: settings.display_name || settings.hotel_name || "Hotel Coastal View",
    tagline: settings.property_tagline || "Coastal Hospitality, Effortless Operations",
    address: settings.property_address || "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455",
    phones: settings.contact_phone || "78120 27551, +91 96205 36361",
    email: settings.contact_email || "coastalviewbyanis@gmail.com",
    gstin: settings.gstin || "19BDJPD6308M1Z9",
    checkoutTime: settings.checkout_time || "9:30 A.M.",
    brandColor: settings.invoice_brand_color || "#14307a",
    logoUrl: settings.logo_url || "/logo.png",
    refreshSettings: fetchSettings
  };

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
};

export const useSettings = () => {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return ctx;
};
