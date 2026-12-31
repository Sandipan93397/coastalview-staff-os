import React, { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { useAuth } from "../context/AuthContext";
import { useAlarm } from "../context/AlarmContext";
import { RestaurantMenuSettings } from "../components/settings/RestaurantMenuSettings";
import { CheckoutRemindersSettingsTab } from "../components/settings/CheckoutRemindersSettingsTab";
import { RoutingSettingsTab } from "../components/settings/RoutingSettingsTab";
import { TaxTreatmentWizardTab } from "../components/settings/TaxTreatmentWizardTab";
import { dispatchClickToWhatsApp } from "../lib/whatsapp";
import {
  GstTaxCategory,
  AccommodationSlabRule,
  ReportsLockSettingsDTO,
  DEFAULT_GOOGLE_REVIEW_URL
} from "@coastal-view/shared";
import {
  Building,
  FileSpreadsheet,
  Printer,
  Bed,
  UtensilsCrossed,
  Layers,
  CreditCard,
  CalendarCheck,
  Smartphone,
  Scale,
  Bell,
  Users,
  Cable,
  Database,
  History,
  Search,
  Save,
  RotateCcw,
  ShieldCheck,
  AlertTriangle,
  Lock,
  Download,
  CheckCircle,
  Clock
} from "lucide-react";

export const SettingsPage: React.FC = () => {
  const { user } = useAuth();
  const { triggerTestAlarm } = useAlarm();

  const isOwner = user?.role === "owner";
  const isManager = user?.role === "manager";
  const isReception = user?.role === "reception";

  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<string>("hotel_profile");
  const [hourlySettings, setHourlySettings] = useState<any>(null);
  const [hourlySaving, setHourlySaving] = useState(false);

  // Owner-only Reports Lock & Gmail OTP Settings
  const [reportsLockSettings, setReportsLockSettings] = useState<ReportsLockSettingsDTO | null>(null);
  const [reportsLockLoading, setReportsLockLoading] = useState(false);
  const [reportsLockSaving, setReportsLockSaving] = useState(false);
  const [reportsLockPassword, setReportsLockPassword] = useState("");
  const [reportsLockTotp, setReportsLockTotp] = useState("");
  const [reportsLockMsg, setReportsLockMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!isOwner) {
      setReportsLockSettings(null);
      return;
    }
    setReportsLockLoading(true);
    fetch("/api/v1/reports/lock-settings")
      .then(async (r) => {
        const d = await r.json().catch(() => null);
        if (r.ok && d?.settings) {
          setReportsLockSettings(d.settings);
        }
      })
      .catch(() => {})
      .finally(() => setReportsLockLoading(false));
  }, [isOwner]);

  const handleSaveReportsLockSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportsLockSettings || !isOwner) return;
    setReportsLockMsg(null);
    if (!reportsLockPassword.trim() && !reportsLockTotp.trim()) {
      setReportsLockMsg({
        ok: false,
        text: "Enter your Owner password or 6-digit 2FA TOTP code to confirm this security change."
      });
      return;
    }
    setReportsLockSaving(true);
    try {
      const res = await fetch("/api/v1/reports/lock-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: reportsLockSettings.enabled,
          ownerEmail: reportsLockSettings.ownerEmail,
          unlockDurationMinutes: reportsLockSettings.unlockDurationMinutes,
          requireOtpForOwnerToo: reportsLockSettings.requireOtpForOwnerToo,
          currentPassword: reportsLockPassword.trim() || undefined,
          totpCode: reportsLockTotp.trim() || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.settings) {
        setReportsLockMsg({
          ok: false,
          text: data?.error || "Failed to update Reports Lock settings."
        });
        return;
      }
      setReportsLockSettings(data.settings);
      setReportsLockPassword("");
      setReportsLockTotp("");
      setReportsLockMsg({
        ok: true,
        text: "Reports Security Lock settings updated successfully."
      });
    } catch {
      setReportsLockMsg({
        ok: false,
        text: "Network error while saving Reports Security Lock settings."
      });
    } finally {
      setReportsLockSaving(false);
    }
  };

  useEffect(() => {
    fetch("/api/v1/settings/hourly-stay")
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (d?.settings) setHourlySettings(d.settings);
      })
      .catch(() => {});
  }, []);

  const handleSaveHourlySettings = async () => {
    if (!hourlySettings) return;
    setHourlySaving(true);
    try {
      const res = await fetch("/api/v1/settings/hourly-stay", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(hourlySettings)
      });
      if (res.ok) {
        const d = await res.json();
        setHourlySettings(d.settings);
      }
    } finally {
      setHourlySaving(false);
    }
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Settings state dictionary
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [taxCategories, setTaxCategories] = useState<GstTaxCategory[]>([]);
  const [accommodationSlabs, setAccommodationSlabs] = useState<AccommodationSlabRule[]>([]);
  const [servicesCatalogue, setServicesCatalogue] = useState<any[]>([]);
  const [roomItemCatalogue, setRoomItemCatalogue] = useState<any[]>([]);
  const [newRoomItem, setNewRoomItem] = useState({
    name: "",
    photoUrl: "",
    limitPerRequest: 2,
    isFree: true,
    ratePaise: 0,
    taxCategoryId: "services"
  });
  const [integrationsStatus, setIntegrationsStatus] = useState<any>({});
  const [backupStatus, setBackupStatus] = useState<any>({});
  const [historyList, setHistoryList] = useState<any[]>([]);

  // 2FA Modal for Owner Tax/GST Changes
  const [twoFaModalOpen, setTwoFaModalOpen] = useState(false);
  const [twoFaTotpCode, setTwoFaTotpCode] = useState("");
  const [twoFaReason, setTwoFaReason] = useState("");
  const [pendingTaxSaveAction, setPendingTaxSaveAction] = useState<(() => Promise<void>) | null>(null);

  // Email Testing & Templates State
  const [testEmailAddress, setTestEmailAddress] = useState("");
  const [testEmailLoading, setTestEmailLoading] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [templateLang, setTemplateLang] = useState<"en" | "hi">("en");
  const [templatePreviewMode, setTemplatePreviewMode] = useState<"html" | "text">("html");
  const [testWhatsAppMobile, setTestWhatsAppMobile] = useState("");
  const [testWhatsAppResult, setTestWhatsAppResult] = useState<{ ok: boolean; message: string } | null>(null);

  const handleSendTestEmail = async () => {
    if (!testEmailAddress) return;
    setTestEmailLoading(true);
    setTestEmailResult(null);
    try {
      const res = await fetch("/api/v1/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ to: testEmailAddress })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.details || data.error || "Failed to send test email");
      setTestEmailResult({ ok: true, message: data.message || "Test email dispatched successfully!" });
    } catch (err: any) {
      setTestEmailResult({ ok: false, message: err.message || "Failed to send test email" });
    } finally {
      setTestEmailLoading(false);
    }
  };

  // Load Settings
  const loadData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (isReception) {
        // Reception gets view-only hotel profile
        const res = await fetch("/api/v1/settings/hotel-profile");
        if (res.ok) {
          const data = await res.json();
          setSettings(data.profile);
        } else {
          setErrorMsg("Failed to load hotel profile");
        }
      } else {
        const res = await fetch("/api/v1/settings");
        if (res.ok) {
          const data = await res.json();
          setSettings(data.settings);
          setTaxCategories(data.taxCategories || []);
          setAccommodationSlabs(data.accommodationSlabs || []);
          setServicesCatalogue(data.servicesCatalogue || []);
          setIntegrationsStatus(data.integrationsStatus || {});
          setBackupStatus(data.backupStatus || {});
        } else if (res.status === 403) {
          setErrorMsg("Access denied to settings");
        }

        // Fetch history
        const hRes = await fetch("/api/v1/settings/history");
        if (hRes.ok) {
          const hData = await hRes.json();
          setHistoryList(hData.history || []);
        }

        // Fetch room item catalogue
        const riRes = await fetch("/api/v1/settings/room-items");
        if (riRes.ok) {
          const riData = await riRes.json();
          setRoomItemCatalogue(riData.items || []);
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to load settings");
    } finally {
      setLoading(false);
      setHasUnsavedChanges(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  // Handle Input Changes
  const handleSettingChange = (key: string, val: any) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: val };
      setHasUnsavedChanges(true);
      return next;
    });
  };

  // Warn before leaving if unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  // Save General Settings
  const handleSaveGeneral = async () => {
    setSaving(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/v1/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          settings,
          reason: "Updated via Settings page"
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save settings");
      }
      setSuccessMsg(data.message || "Settings saved successfully.");
      setHasUnsavedChanges(false);
      loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Save Tax & GST (Trigger 2FA modal for Owner & Manager)
  const handleInitiateTaxSave = () => {
    if (!isOwner && !isManager) {
      setErrorMsg("Only the Property Owner or Manager can modify Tax & GSTIN settings.");
      return;
    }
    setPendingTaxSaveAction(() => async () => {
      const res = await fetch("/api/v1/settings/tax", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          totpCode: twoFaTotpCode,
          reason: twoFaReason,
          registrationType: settings.gst_registration_type,
          gstin: settings.gstin,
          gstinRestaurant: settings.gstin_restaurant,
          propertyStateCode: settings.property_state_code,
          igstEnabled: settings.gst_igst_enabled,
          pricingMode: settings.gst_pricing_mode,
          roundingPolicy: settings.gst_rounding_policy,
          invoicePrefix: settings.invoice_prefix,
          compositionDisclaimer: settings.gst_composition_disclaimer
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update tax settings");
      }
      setSuccessMsg("Tax & GSTIN settings updated successfully under 2FA authorization.");
      setHasUnsavedChanges(false);
      loadData();
    });
    setTwoFaModalOpen(true);
  };

  // Confirm 2FA Execution
  const handleConfirm2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFaTotpCode || twoFaTotpCode.trim().length !== 6) {
      setErrorMsg("Please enter a valid 6-digit 2FA TOTP code.");
      return;
    }
    if (!twoFaReason || twoFaReason.trim().length < 5) {
      setErrorMsg("Please provide a written reason (minimum 5 characters) for audit trail.");
      return;
    }
    setSaving(true);
    setTwoFaModalOpen(false);
    try {
      if (pendingTaxSaveAction) {
        await pendingTaxSaveAction();
      }
      setTwoFaTotpCode("");
      setTwoFaReason("");
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Revert a history item
  const handleRevert = async (historyId: string) => {
    if (!window.confirm("Are you sure you want to revert this setting to its previous value?")) {
      return;
    }
    try {
      const res = await fetch(`/api/v1/settings/history/${historyId}/revert`, {
        method: "POST"
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Revert failed");
      }
      setSuccessMsg(`Setting '${data.revertedKey}' reverted successfully.`);
      loadData();
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handleAddRoomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomItem.name.trim()) return;
    try {
      const res = await fetch("/api/v1/settings/room-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newRoomItem.name,
          photoUrl: newRoomItem.photoUrl,
          limitPerRequest: newRoomItem.limitPerRequest,
          isFree: newRoomItem.isFree,
          pricePaise: newRoomItem.ratePaise,
          taxCategory: newRoomItem.taxCategoryId
        })
      });
      if (res.ok) {
        const riRes = await fetch("/api/v1/settings/room-items");
        if (riRes.ok) {
          const d = await riRes.json();
          setRoomItemCatalogue(d.items || []);
        }
        setNewRoomItem({ name: "", photoUrl: "", limitPerRequest: 2, isFree: true, ratePaise: 0, taxCategoryId: "services" });
        setSuccessMsg("Room item added successfully.");
      } else {
        const err = await res.json().catch(() => ({}));
        setErrorMsg(err.error || "Failed to add room item.");
      }
    } catch {
      setErrorMsg("Failed to add room item.");
    }
  };

  const handleToggleRoomItemActive = async (id: string, current: boolean) => {
    try {
      const res = await fetch(`/api/v1/settings/room-items/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !current, active: !current })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setErrorMsg(err.error || "Failed to update room item.");
        return;
      }
      const riRes = await fetch("/api/v1/settings/room-items");
      if (riRes.ok) {
        const d = await riRes.json();
        setRoomItemCatalogue(d.items || []);
      }
    } catch {}
  };

  // 15 Tabs Definition
  const tabs = [
    { id: "hotel_profile", label: "Hotel Profile", icon: Building, badge: "" },
    { id: "tax_gst", label: "Tax & GST", icon: FileSpreadsheet, badge: (isOwner || isManager) ? "2FA" : "Locked" },
    { id: "invoice_print", label: "Invoice & Printing", icon: Printer, badge: "" },
    { id: "rooms_rates", label: "Rooms & Rates", icon: Bed, badge: "" },
    { id: "restaurant", label: "Restaurant & Menu", icon: UtensilsCrossed, badge: isReception ? "View Only" : "" },
    { id: "services_extras", label: "Services & Extras", icon: Layers, badge: "" },
    { id: "payments", label: "Payments", icon: CreditCard, badge: "" },
    { id: "bookings_policies", label: "Bookings & Policies", icon: CalendarCheck, badge: "" },
    { id: "hourly_stay", label: "Hourly Stay", icon: Clock, badge: isReception ? "View Only" : "" },
    { id: "checkout_reminders", label: "Check-out & Reminders", icon: Bell, badge: "New" },
    { id: "guest_portal", label: "Guest Portal", icon: Smartphone, badge: "" },
    { id: "compliance", label: "Compliance", icon: Scale, badge: "Legal" },
    { id: "notifications", label: "Notifications & Alarms", icon: Bell, badge: "" },
    ...(isOwner
      ? [{ id: "reports_security", label: "Reports Lock & OTP", icon: Lock, badge: "Owner" }]
      : []),
    { id: "routing", label: "Routing", icon: Users, badge: "Smart" },
    { id: "staff_roles", label: "Staff & Roles", icon: Users, badge: "Link" },
    { id: "integrations", label: "Integrations", icon: Cable, badge: "Status" },
    { id: "data_backup", label: "Data & Backup", icon: Database, badge: "" },
    { id: "change_history", label: "Change History", icon: History, badge: `${historyList.length}` }
  ];

  const filteredTabs = useMemo(() => {
    if (!searchQuery) return tabs;
    const q = searchQuery.toLowerCase();
    return tabs.filter((t) => t.label.toLowerCase().includes(q));
  }, [searchQuery, tabs]);

  useEffect(() => {
    const requestedTab = searchParams.get("tab");
    if (requestedTab && tabs.some((t) => t.id === requestedTab)) {
      setActiveTab(requestedTab);
    }
  }, [searchParams, isOwner, isManager]);

  if (isReception && activeTab !== "hotel_profile" && activeTab !== "restaurant" && activeTab !== "hourly_stay") {
    setActiveTab("hotel_profile");
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Top Banner Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-[#e1d8c6] shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl md:text-2xl font-bold text-[#14307a]">⚙️ Settings & System Configuration</h1>
            <span className="text-xs bg-[#eff6ff] text-[#1e40af] border border-[#bfdbfe] px-2.5 py-0.5 rounded-full font-semibold">
              {isOwner ? "Owner Access (Full Control & 2FA)" : isManager ? "Manager Access" : "Reception (Profile View-Only)"}
            </span>
          </div>
          <p className="text-xs text-[#6b7468] mt-1">
            Every business detail and tax rate lives here. Changes apply immediately across dashboard header, invoices, receipts, GRC, and reports.
          </p>
        </div>

        {/* Global Save Button */}
        {!isReception && (
          <div className="flex items-center gap-3">
            {hasUnsavedChanges && (
              <span className="text-xs font-semibold text-amber-600 flex items-center gap-1 animate-pulse">
                <AlertTriangle className="w-4 h-4" /> Unsaved Changes
              </span>
            )}
            <Button
              onClick={activeTab === "tax_gst" ? handleInitiateTaxSave : handleSaveGeneral}
              disabled={saving}
              className="bg-[#14307a] hover:bg-[#1e40af] text-white text-xs px-4 py-2 flex items-center gap-2 shadow-sm"
            >
              <Save className="w-4 h-4" />
              {saving ? "Saving..." : activeTab === "tax_gst" ? "Save Tax & GST (2FA)" : "Save Settings"}
            </Button>
          </div>
        )}
      </div>

      {/* Alert Messages */}
      {successMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs rounded-lg flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-700 font-bold">✕</button>
        </div>
      )}
      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-300 text-rose-800 text-xs rounded-lg flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-700 font-bold">✕</button>
        </div>
      )}

      {/* Main Grid: Tabs Sidebar + Content Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left Column: Tab Search & Nav */}
        <div className="lg:col-span-1 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-[#6b7468]" />
            <input
              type="text"
              placeholder="Filter settings tabs..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
            />
          </div>

          <div className="bg-white rounded-xl border border-[#e1d8c6] overflow-hidden shadow-xs divide-y divide-gray-100">
            {filteredTabs.map((t) => {
              const Icon = t.icon;
              const isActive = activeTab === t.id;
              const isDisabled = isReception && t.id !== "hotel_profile" && t.id !== "restaurant";
              return (
                <button
                  key={t.id}
                  disabled={isDisabled}
                  onClick={() => {
                    setActiveTab(t.id);
                    setSuccessMsg(null);
                    setErrorMsg(null);
                  }}
                  className={`w-full text-left px-3.5 py-2.5 text-xs flex items-center justify-between transition-colors ${
                    isActive
                      ? "bg-[#eff6ff] text-[#14307a] font-bold border-l-4 border-[#14307a]"
                      : isDisabled
                      ? "opacity-40 cursor-not-allowed bg-gray-50 text-gray-400"
                      : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-[#14307a]" : "text-gray-500"}`} />
                    <span className="truncate">{t.label}</span>
                  </div>
                  {t.badge && (
                    <span className="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded-sm font-medium shrink-0">
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Column: Active Tab Content */}
        <div className="lg:col-span-3">
          <Card className="p-6 bg-white border border-[#e1d8c6] shadow-sm">
            {/* Section Header */}
            <div className="border-b border-gray-200 pb-3 mb-5 flex justify-between items-center flex-wrap gap-2">
              <div>
                <h2 className="text-base font-bold text-[#14307a] flex items-center gap-2">
                  {tabs.find((t) => t.id === activeTab)?.label}
                </h2>
                <span className="text-[11px] text-[#6b7468]">
                  Last changed by: <span className="font-medium text-gray-800">{user?.fullName || "System Admin"}</span> on {new Date().toLocaleDateString("en-IN")}
                </span>
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-gray-500">Loading settings...</div>
            ) : (
              <>
                {/* 1. HOTEL PROFILE */}
                {activeTab === "hotel_profile" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Legal Hotel Name</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.hotel_name || ""}
                          onChange={(e) => handleSettingChange("hotel_name", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Display Name (Brand)</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.display_name || ""}
                          onChange={(e) => handleSettingChange("display_name", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Property Tagline</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.property_tagline || ""}
                          onChange={(e) => handleSettingChange("property_tagline", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Address Line 1</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.address_line1 || ""}
                          onChange={(e) => handleSettingChange("address_line1", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Address Line 2</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.address_line2 || ""}
                          onChange={(e) => handleSettingChange("address_line2", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">City</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.city || ""}
                          onChange={(e) => handleSettingChange("city", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">State</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.state || ""}
                          onChange={(e) => handleSettingChange("state", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">PIN Code</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.pin || ""}
                          onChange={(e) => handleSettingChange("pin", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Property State Code</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.property_state_code || "19"}
                          onChange={(e) => handleSettingChange("property_state_code", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Primary Phones</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.contact_phone || ""}
                          onChange={(e) => handleSettingChange("contact_phone", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Contact Email</label>
                        <input
                          type="email"
                          disabled={isReception}
                          value={settings.contact_email || ""}
                          onChange={(e) => handleSettingChange("contact_email", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Official Website</label>
                        <input
                          type="url"
                          disabled={isReception}
                          value={settings.website || ""}
                          onChange={(e) => handleSettingChange("website", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">PAN Number</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.pan || ""}
                          onChange={(e) => handleSettingChange("pan", e.target.value.toUpperCase())}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Check-in Time</label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.checkin_time || "11:00 A.M."}
                          onChange={(e) => handleSettingChange("checkin_time", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Check-out Time <span className="text-[#14307a] font-bold">(Prints on Invoices)</span>
                        </label>
                        <input
                          type="text"
                          disabled={isReception}
                          value={settings.checkout_time || "9:30 A.M."}
                          onChange={(e) => handleSettingChange("checkout_time", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md font-bold text-rose-700"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Invoice Footer Note</label>
                      <input
                        type="text"
                        disabled={isReception}
                        value={settings.invoice_footer_note || ""}
                        onChange={(e) => handleSettingChange("invoice_footer_note", e.target.value)}
                        className="w-full text-xs p-2 border rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">Terms and Conditions</label>
                      <textarea
                        rows={3}
                        disabled={isReception}
                        value={settings.terms_and_conditions || ""}
                        onChange={(e) => handleSettingChange("terms_and_conditions", e.target.value)}
                        className="w-full text-xs p-2 border rounded-md"
                      />
                    </div>
                  </div>
                )}

                {/* 2. TAX & GST */}
                {activeTab === "tax_gst" && (
                  <div className="space-y-6">
                    {!(isOwner || isManager) && (
                      <div className="p-3 bg-amber-50 border border-amber-300 text-amber-900 text-xs rounded-lg flex items-center gap-2">
                        <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>Tax & GSTIN settings are strictly locked for non-owners/non-managers. Only the Property Owner or Manager can modify these settings with 2FA authorization.</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">GST Registration Type</label>
                        <select
                          disabled={!(isOwner || isManager)}
                          value={settings.gst_registration_type || "regular"}
                          onChange={(e) => handleSettingChange("gst_registration_type", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md bg-white"
                        >
                          <option value="regular">Regular (Tax Invoice with CGST/SGST/IGST)</option>
                          <option value="composition">Composition (Bill of Supply, No Tax Lines)</option>
                          <option value="unregistered">Unregistered (Bill of Supply, No Tax Lines)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Property GSTIN <span className="text-gray-400 font-normal">(Hotel BU)</span>
                        </label>
                        <input
                          type="text"
                          disabled={!(isOwner || isManager)}
                          value={settings.gstin || ""}
                          onChange={(e) => handleSettingChange("gstin", e.target.value.toUpperCase())}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Restaurant GSTIN <span className="text-gray-400 font-normal">(Optional Separate BU)</span>
                        </label>
                        <input
                          type="text"
                          disabled={!(isOwner || isManager)}
                          value={settings.gstin_restaurant || ""}
                          onChange={(e) => handleSettingChange("gstin_restaurant", e.target.value.toUpperCase())}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">
                          Invoice Number Prefix <span className="text-xs text-rose-600 font-normal">(Max 16 chars total)</span>
                        </label>
                        <input
                          type="text"
                          disabled={!(isOwner || isManager)}
                          value={settings.invoice_prefix || "CV/"}
                          onChange={(e) => handleSettingChange("invoice_prefix", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                        <span className="text-[10px] text-gray-500">Format: {settings.invoice_prefix || "CV/"}26-27/000123</span>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Default Pricing Mode</label>
                        <select
                          disabled={!(isOwner || isManager)}
                          value={settings.gst_pricing_mode || "exclusive"}
                          onChange={(e) => handleSettingChange("gst_pricing_mode", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md bg-white"
                        >
                          <option value="exclusive">Exclusive (Price + GST calculated on top)</option>
                          <option value="inclusive">Inclusive (Price includes GST)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Rounding Policy</label>
                        <select
                          disabled={!(isOwner || isManager)}
                          value={settings.gst_rounding_policy || "invoice"}
                          onChange={(e) => handleSettingChange("gst_rounding_policy", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md bg-white"
                        >
                          <option value="invoice">Invoice Level (Round to nearest integer Rupee)</option>
                          <option value="line">Line-by-Line Rounding</option>
                        </select>
                      </div>
                    </div>

                    {/* Accommodation Slabs Table */}
                    <div className="border border-gray-200 rounded-lg p-4 bg-gray-50/50">
                      <div className="flex justify-between items-center mb-3">
                        <div>
                          <h3 className="text-xs font-bold text-gray-800">Accommodation Slabs (Per Room Per Night)</h3>
                          <p className="text-[11px] text-gray-500">Evaluated on declared room tariff per night, not on the total group booking sum.</p>
                        </div>
                        <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-300 px-2 py-0.5 rounded-md font-semibold">
                          CONFIRM WITH CA
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="bg-gray-100 text-gray-600 border-b">
                              <th className="p-2">From Tariff</th>
                              <th className="p-2">To Tariff</th>
                              <th className="p-2">GST Rate %</th>
                              <th className="p-2">Type</th>
                              <th className="p-2">Notes</th>
                            </tr>
                          </thead>
                          <tbody>
                            {accommodationSlabs.map((s, idx) => (
                              <tr key={s.id || idx} className="border-b bg-white">
                                <td className="p-2 font-mono">₹{(s.from_amount_paise / 100).toLocaleString("en-IN")}</td>
                                <td className="p-2 font-mono">
                                  {s.to_amount_paise !== null && s.to_amount_paise !== undefined
                                    ? `₹${(s.to_amount_paise / 100).toLocaleString("en-IN")}`
                                    : "Above / No Limit"}
                                </td>
                                <td className="p-2 font-bold text-[#14307a]">{s.rate_percent}%</td>
                                <td className="p-2">
                                  {s.is_exempt ? (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-700">Exempt</span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-100 text-blue-800">Taxable</span>
                                  )}
                                </td>
                                <td className="p-2 text-gray-500 italic">{s.notes}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Tax Categories Table */}
                    <div className="border border-gray-200 rounded-lg p-4 bg-gray-50/50">
                      <div className="flex justify-between items-center mb-3">
                        <h3 className="text-xs font-bold text-gray-800">Tax Categories & SAC Codes</h3>
                        <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-300 px-2 py-0.5 rounded-md font-semibold">
                          CONFIRM WITH CA
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="bg-gray-100 text-gray-600 border-b">
                              <th className="p-2">Category</th>
                              <th className="p-2">SAC / HSN Code</th>
                              <th className="p-2">Rate %</th>
                              <th className="p-2">CGST / SGST</th>
                              <th className="p-2">ITC Eligible</th>
                            </tr>
                          </thead>
                          <tbody>
                            {taxCategories.map((c) => (
                              <tr key={c.id} className="border-b bg-white">
                                <td className="p-2 font-medium">{c.name}</td>
                                <td className="p-2 font-mono text-gray-700">{c.sac_code}</td>
                                <td className="p-2 font-bold text-[#14307a]">{c.default_rate_percent}%</td>
                                <td className="p-2 font-mono">{c.cgst_percent}% + {c.sgst_percent}%</td>
                                <td className="p-2">{c.itc_eligible ? "Yes" : "No"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Menu & Item Tax Treatment Classification Wizard + Separate Bill Switch */}
                    <TaxTreatmentWizardTab isOwnerOrManager={isOwner || isManager} />
                  </div>
                )}

                {/* 3. INVOICE AND PRINT SETTINGS */}
                {activeTab === "invoice_print" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Default Print Format</label>
                        <select
                          value={settings.invoice_default_format || "A4"}
                          onChange={(e) => handleSettingChange("invoice_default_format", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md bg-white"
                        >
                          <option value="A4">A4 (Full Page Document)</option>
                          <option value="A5">A5 (Half Page Format)</option>
                          <option value="80mm">80mm (3-inch POS Thermal Slip)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Brand Accent Colour</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={settings.invoice_brand_color || "#14307a"}
                            onChange={(e) => handleSettingChange("invoice_brand_color", e.target.value)}
                            className="w-8 h-8 rounded border p-0 cursor-pointer"
                          />
                          <input
                            type="text"
                            value={settings.invoice_brand_color || "#14307a"}
                            onChange={(e) => handleSettingChange("invoice_brand_color", e.target.value)}
                            className="text-xs p-2 border rounded-md font-mono flex-1"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Document Language</label>
                        <select
                          value={settings.invoice_language || "en"}
                          onChange={(e) => handleSettingChange("invoice_language", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md bg-white"
                        >
                          <option value="en">English</option>
                          <option value="hi">Hindi (हिंदी)</option>
                          <option value="both">Bilingual / Dual (English + Hindi)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Duplicate Copy Wording</label>
                        <input
                          type="text"
                          value={settings.invoice_duplicate_label || "DUPLICATE FOR RECIPIENT"}
                          onChange={(e) => handleSettingChange("invoice_duplicate_label", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                    </div>

                    {/* Column and Field Visibility Switches */}
                    <div className="border border-gray-200 rounded-lg p-4 bg-gray-50/50 space-y-3">
                      <h3 className="text-xs font-bold text-gray-800">Field Visibility on Invoices</h3>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.invoice_show_paise !== false}
                            onChange={(e) => handleSettingChange("invoice_show_paise", e.target.checked)}
                          />
                          <span>Show Paise Column</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.invoice_show_guest_gstin !== false}
                            onChange={(e) => handleSettingChange("invoice_show_guest_gstin", e.target.checked)}
                          />
                          <span>Show Guest GSTIN Row</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.invoice_show_pax !== false}
                            onChange={(e) => handleSettingChange("invoice_show_pax", e.target.checked)}
                          />
                          <span>Show Pax Count</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.invoice_show_bill_section !== false}
                            onChange={(e) => handleSettingChange("invoice_show_bill_section", e.target.checked)}
                          />
                          <span>Show Bill Section Sign</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. ROOMS & RATES */}
                {activeTab === "rooms_rates" && (
                  <div className="space-y-4">
                    <p className="text-xs text-gray-600">
                      Configure room types and physical tariffs. Notice the applicable GST % resolved live beside each tariff:
                    </p>
                    <div className="overflow-x-auto border rounded-lg">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-gray-100 text-gray-700 border-b">
                            <th className="p-2.5">Room Type</th>
                            <th className="p-2.5">Base Tariff / Night</th>
                            <th className="p-2.5">Extra Bed</th>
                            <th className="p-2.5">Tax Category</th>
                            <th className="p-2.5">Applicable GST %</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-b">
                            <td className="p-2.5 font-bold">Sea View Room</td>
                            <td className="p-2.5 font-mono">₹2,500.00</td>
                            <td className="p-2.5 font-mono">₹500.00</td>
                            <td className="p-2.5">Accommodation (SAC 996311)</td>
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">5% GST (2.5% CGST + 2.5% SGST)</span>
                            </td>
                          </tr>
                          <tr className="border-b">
                            <td className="p-2.5 font-bold">Deluxe Room</td>
                            <td className="p-2.5 font-mono">₹2,500.00</td>
                            <td className="p-2.5 font-mono">₹500.00</td>
                            <td className="p-2.5">Accommodation (SAC 996311)</td>
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">5% GST (2.5% CGST + 2.5% SGST)</span>
                            </td>
                          </tr>
                          <tr>
                            <td className="p-2.5 font-bold">Driver Room</td>
                            <td className="p-2.5 font-mono">₹700.00</td>
                            <td className="p-2.5 font-mono">₹0.00</td>
                            <td className="p-2.5">Driver Room (SAC 996311)</td>
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800">5% GST (2.5% CGST + 2.5% SGST)</span>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 5. RESTAURANT & MENU */}
                {activeTab === "restaurant" && (
                  <div className="space-y-6">
                    {/* General Restaurant Billing Settings (Owner/Manager) */}
                    {!isReception && (
                      <div className="bg-gray-50/80 p-4 rounded-xl border border-gray-200">
                        <div className="text-xs font-bold text-gray-700 mb-3 uppercase tracking-wider">
                          Billing & Service Charge Configuration
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div>
                            <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={settings.restaurant_service_charge_enabled || false}
                                onChange={(e) => handleSettingChange("restaurant_service_charge_enabled", e.target.checked)}
                              />
                              <span>Service Charge Enabled</span>
                            </label>
                            <p className="text-[11px] text-gray-500 mt-1">Automatic service charge line added to dining bills.</p>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Service Charge %</label>
                            <input
                              type="number"
                              value={settings.restaurant_service_charge_percent || 0}
                              onChange={(e) => handleSettingChange("restaurant_service_charge_percent", Number(e.target.value))}
                              className="w-full text-xs p-2 border rounded-md"
                            />
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">Tips Handling Mode</label>
                            <select
                              value={settings.restaurant_tips_handling || "separate_cash_pool"}
                              onChange={(e) => handleSettingChange("restaurant_tips_handling", e.target.value)}
                              className="w-full text-xs p-2 border rounded-md bg-white"
                            >
                              <option value="separate_cash_pool">Separate Cash Pool (Staff Distributed)</option>
                              <option value="folio_tip_line">Folio Tip Line</option>
                              <option value="disabled">Disabled</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Food Menu Master Management */}
                    <RestaurantMenuSettings userRole={user?.role} />
                  </div>
                )}

                {/* 6. SERVICES & EXTRAS */}
                {activeTab === "services_extras" && (
                  <div className="space-y-4">
                    <p className="text-xs text-gray-600">
                      Standard services catalogue available for folios and room add-ons:
                    </p>
                    <div className="overflow-x-auto border rounded-lg">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-gray-100 text-gray-700 border-b">
                            <th className="p-2.5">Service Name</th>
                            <th className="p-2.5">Category</th>
                            <th className="p-2.5">Price</th>
                            <th className="p-2.5">SAC Code</th>
                            <th className="p-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {servicesCatalogue.map((srv) => (
                            <tr key={srv.id} className="border-b">
                              <td className="p-2.5 font-bold">{srv.name}</td>
                              <td className="p-2.5 capitalize">{srv.category}</td>
                              <td className="p-2.5 font-mono">₹{(srv.price_paise / 100).toLocaleString("en-IN")}</td>
                              <td className="p-2.5 font-mono text-gray-600">{srv.sac_code || "999799"}</td>
                              <td className="p-2.5">
                                {srv.is_active ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">Active</span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-600">Inactive</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* 7. PAYMENTS */}
                {activeTab === "payments" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Official UPI ID (VPA)</label>
                        <input
                          type="text"
                          value={settings.upi_id || "coastalview@upi"}
                          onChange={(e) => handleSettingChange("upi_id", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Bank Name</label>
                        <input
                          type="text"
                          value={settings.bank_name || ""}
                          onChange={(e) => handleSettingChange("bank_name", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Bank Account Number</label>
                        <input
                          type="text"
                          value={settings.account_number || ""}
                          onChange={(e) => handleSettingChange("account_number", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Bank IFSC Code</label>
                        <input
                          type="text"
                          value={settings.ifsc_code || ""}
                          onChange={(e) => handleSettingChange("ifsc_code", e.target.value.toUpperCase())}
                          className="w-full text-xs p-2 border rounded-md font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Bank Branch</label>
                        <input
                          type="text"
                          value={settings.bank_branch || ""}
                          onChange={(e) => handleSettingChange("bank_branch", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div className="flex flex-col justify-center space-y-2">
                        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.upi_qr_on_receipts !== false}
                            onChange={(e) => handleSettingChange("upi_qr_on_receipts", e.target.checked)}
                          />
                          <span>Print Dynamic UPI QR on Advance Receipts</span>
                        </label>

                        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.ONLINE_PAYMENTS_ENABLED || false}
                            onChange={(e) => handleSettingChange("ONLINE_PAYMENTS_ENABLED", e.target.checked)}
                          />
                          <span>ONLINE_PAYMENTS_ENABLED</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                {/* 8. BOOKINGS & POLICIES */}
                {activeTab === "bookings_policies" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Mandatory Advance %</label>
                        <input
                          type="number"
                          value={settings.advance_percentage || 30}
                          onChange={(e) => handleSettingChange("advance_percentage", Number(e.target.value))}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Booking Hold Time (Minutes)</label>
                        <input
                          type="number"
                          value={settings.booking_hold_minutes || 30}
                          onChange={(e) => handleSettingChange("booking_hold_minutes", Number(e.target.value))}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Cancellation Policy Text</label>
                        <textarea
                          rows={3}
                          value={settings.cancellation_policy || ""}
                          onChange={(e) => handleSettingChange("cancellation_policy", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* 9. GUEST PORTAL */}
                {activeTab === "guest_portal" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.guest_portal_enabled !== false}
                            onChange={(e) => handleSettingChange("guest_portal_enabled", e.target.checked)}
                          />
                          <span>Guest Portal Active</span>
                        </label>
                      </div>

                      <div>
                        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.guest_portal_require_mobile_last4 || false}
                            onChange={(e) => handleSettingChange("guest_portal_require_mobile_last4", e.target.checked)}
                          />
                          <span>Require Last-4 Digits of Mobile</span>
                        </label>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Ordering Hours Start</label>
                        <input
                          type="time"
                          value={settings.guest_portal_ordering_start || "07:00"}
                          onChange={(e) => handleSettingChange("guest_portal_ordering_start", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Ordering Hours End</label>
                        <input
                          type="time"
                          value={settings.guest_portal_ordering_end || "23:00"}
                          onChange={(e) => handleSettingChange("guest_portal_ordering_end", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">High-Value Order Threshold (Paise)</label>
                        <input
                          type="number"
                          value={settings.guest_portal_high_value_paise || 300000}
                          onChange={(e) => handleSettingChange("guest_portal_high_value_paise", Number(e.target.value))}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                        <span className="text-[10px] text-gray-500">Currently: ₹{((settings.guest_portal_high_value_paise || 300000) / 100).toLocaleString("en-IN")}</span>
                      </div>
                    </div>

                    {/* Room Item Catalogue Manager */}
                    <div className="border-t border-gray-200 pt-5 space-y-4">
                      <div>
                        <h3 className="text-sm font-bold text-[#14307a]">Room Items Catalogue</h3>
                        <p className="text-xs text-gray-500">
                          Manage complimentary and charged items available on the guest portal (towels, toiletries, extra pillows, appliances).
                        </p>
                      </div>

                      {/* Add Item Form */}
                      <form onSubmit={handleAddRoomItem} className="bg-gray-50 p-3.5 rounded-xl border border-gray-200 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold text-gray-600 mb-1">Item Name</label>
                            <input
                              type="text"
                              placeholder="e.g. Extra Bath Towel"
                              value={newRoomItem.name}
                              onChange={e => setNewRoomItem(prev => ({ ...prev, name: e.target.value }))}
                              required
                              className="w-full text-xs p-2 bg-white border rounded-md"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-600 mb-1">Limit / Request</label>
                            <input
                              type="number"
                              min={1}
                              max={10}
                              value={newRoomItem.limitPerRequest}
                              onChange={e => setNewRoomItem(prev => ({ ...prev, limitPerRequest: Number(e.target.value) }))}
                              className="w-full text-xs p-2 bg-white border rounded-md"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-gray-600 mb-1">Pricing</label>
                            <select
                              value={newRoomItem.isFree ? "free" : "charged"}
                              onChange={e => setNewRoomItem(prev => ({ ...prev, isFree: e.target.value === "free" }))}
                              className="w-full text-xs p-2 bg-white border rounded-md"
                            >
                              <option value="free">Complimentary</option>
                              <option value="charged">Charged (₹)</option>
                            </select>
                          </div>
                          {!newRoomItem.isFree && (
                            <div>
                              <label className="block text-[11px] font-bold text-gray-600 mb-1">Rate (Paise)</label>
                              <input
                                type="number"
                                placeholder="e.g. 5000 = ₹50"
                                value={newRoomItem.ratePaise}
                                onChange={e => setNewRoomItem(prev => ({ ...prev, ratePaise: Number(e.target.value) }))}
                                className="w-full text-xs p-2 bg-white border rounded-md"
                              />
                            </div>
                          )}
                        </div>
                        <div className="flex justify-end">
                          <Button size="sm" type="submit" className="bg-[#14307a] text-white text-xs px-4 py-1.5 font-bold">
                            + Add Catalogue Item
                          </Button>
                        </div>
                      </form>

                      {/* Items Table */}
                      <div className="overflow-x-auto border border-gray-200 rounded-xl">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead className="bg-gray-100 border-b border-gray-200 text-gray-700">
                            <tr>
                              <th className="p-2.5 font-bold">Item Name</th>
                              <th className="p-2.5 font-bold">Limit</th>
                              <th className="p-2.5 font-bold">Charge</th>
                              <th className="p-2.5 font-bold">Tax Category</th>
                              <th className="p-2.5 font-bold text-center">Status</th>
                              <th className="p-2.5 font-bold text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 bg-white">
                            {roomItemCatalogue.map(it => {
                              const isFree = it.is_free ?? it.isFree;
                              const pricePaise = Number(it.price_paise ?? it.rate_paise ?? it.ratePaise ?? 0);
                              const taxCat = it.tax_category || it.tax_category_id || it.taxCategoryId || "services";
                              const isActive = (it.is_active ?? it.active) !== false;
                              return (
                              <tr key={it.id}>
                                <td className="p-2.5 font-semibold text-gray-900">{it.name}</td>
                                <td className="p-2.5 text-gray-600">Max {it.limit_per_request || it.limitPerRequest || 2}</td>
                                <td className="p-2.5 font-semibold">
                                  {isFree ? (
                                    <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-bold">
                                      Free
                                    </span>
                                  ) : (
                                    <span className="text-[#14307a]">
                                      ₹{(pricePaise / 100).toFixed(2)}
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5 text-gray-600">{taxCat}</td>
                                <td className="p-2.5 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                                      isActive ? "bg-emerald-100 text-emerald-800" : "bg-gray-100 text-gray-500"
                                    }`}
                                  >
                                    {isActive ? "Active" : "Disabled"}
                                  </span>
                                </td>
                                <td className="p-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleRoomItemActive(it.id, isActive)}
                                    className="text-xs font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                                  >
                                    {isActive ? "Disable" : "Enable"}
                                  </button>
                                </td>
                              </tr>
                              );
                            })}
                            {roomItemCatalogue.length === 0 && (
                              <tr>
                                <td colSpan={6} className="p-6 text-center text-gray-400">
                                  No room items in catalogue. Add items above.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* 10. COMPLIANCE & LEGAL */}
                {activeTab === "compliance" && (
                  <div className="space-y-4">
                    <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-900">
                      <b>CONFIRM WITH LAWYER:</b> The rules below reflect legal requirements under the DPDP Act and Foreigners Act.
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.compliance_mandatory_id !== false}
                            onChange={(e) => handleSettingChange("compliance_mandatory_id", e.target.checked)}
                          />
                          <span>Mandatory ID Proof at Check-In (Aadhaar / Passport / Voter ID)</span>
                        </label>
                      </div>

                      <div>
                        <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.compliance_form_c_reminder !== false}
                            onChange={(e) => handleSettingChange("compliance_form_c_reminder", e.target.checked)}
                          />
                          <span>Form C Reminders for International Guests</span>
                        </label>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Minimum Check-in Age (Lead Guest)</label>
                        <input
                          type="number"
                          value={settings.compliance_min_age_checkin || 18}
                          onChange={(e) => handleSettingChange("compliance_min_age_checkin", Number(e.target.value))}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">ID Data Retention Period (Days)</label>
                        <input
                          type="number"
                          value={settings.compliance_data_retention_days || 365}
                          onChange={(e) => handleSettingChange("compliance_data_retention_days", Number(e.target.value))}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* 11. NOTIFICATIONS & ALARMS */}
                {activeTab === "notifications" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Alarm Escalation Threshold (Minutes)</label>
                        <input
                          type="number"
                          value={settings.alarm_escalation_minutes || 10}
                          onChange={(e) => handleSettingChange("alarm_escalation_minutes", Number(e.target.value))}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Audio Sound Tone</label>
                        <select
                          value={settings.alarm_sound_tone || "bell"}
                          onChange={(e) => handleSettingChange("alarm_sound_tone", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md bg-white"
                        >
                          <option value="bell">Soft Bell Chime</option>
                          <option value="chime">Pleasant Hotel Chime</option>
                          <option value="siren">Urgent Beep</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Quiet Hours Start</label>
                        <input
                          type="time"
                          value={settings.quiet_hours_start || "23:00"}
                          onChange={(e) => handleSettingChange("quiet_hours_start", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-700 mb-1">Quiet Hours End</label>
                        <input
                          type="time"
                          value={settings.quiet_hours_end || "06:00"}
                          onChange={(e) => handleSettingChange("quiet_hours_end", e.target.value)}
                          className="w-full text-xs p-2 border rounded-md"
                        />
                      </div>
                    </div>

                    {/* Local-Only Test Alarm (moved from floating Android button) */}
                    <div className="mt-4 p-4 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-bold text-indigo-950">Local Device Test Alarm</h4>
                          <p className="text-xs text-indigo-800">
                            Plays a distinct TEST tone on this device only. Never writes server records, never rings other phones, and never counts in load or reports.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            onClick={() => triggerTestAlarm({ title: "Settings Audio & Alarm Test" })}
                            data-testid="settings-test-alarm-btn"
                          >
                            🔔 Test Alarm (Local Only)
                          </Button>
                          {(window as any).CoastalStaffNative?.triggerAlarmIn10Seconds && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => (window as any).CoastalStaffNative.triggerAlarmIn10Seconds()}
                            >
                              ⏱️ Test Lock-Screen in 10s
                            </Button>
                          )}
                          {(window as any).CoastalStaffNative?.checkForAppUpdate && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => (window as any).CoastalStaffNative.checkForAppUpdate()}
                            >
                              🔄 Check for App Update
                            </Button>
                          )}
                          {(isOwner || isManager) && (
                            <Link
                              to="/alarm-log"
                              className="px-3 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-800 text-xs font-bold hover:bg-indigo-100"
                            >
                              View Alarm Log →
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 11B. REPORTS LOCK & OWNER GMAIL OTP (OWNER ONLY) */}
                {activeTab === "reports_security" && isOwner && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#f3ece0]/70 border border-[#e1d8c6] flex items-start gap-3">
                      <div className="p-2.5 rounded-lg bg-[#14307a] text-white shrink-0">
                        <Lock size={18} />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-sm font-black text-[#14307a]">
                          Reports Section Lock &amp; Owner Gmail OTP
                        </h4>
                        <p className="text-xs text-[#6b7468]">
                          When enabled, nobody (including staff, or even Owner if required below) can view or export any financial report, GST return, guest register, or invoice backup until they verify a 6-digit One-Time Password sent to your Owner Gmail.
                        </p>
                      </div>
                    </div>

                    {reportsLockLoading || !reportsLockSettings ? (
                      <div className="p-4 text-xs text-[#6b7468]">Loading Reports Security Lock configuration...</div>
                    ) : (
                      <form onSubmit={handleSaveReportsLockSettings} className="space-y-4">
                        {reportsLockMsg && (
                          <div
                            className={`px-3.5 py-2.5 rounded-xl text-xs font-medium border ${
                              reportsLockMsg.ok
                                ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                                : "bg-rose-50 border-rose-200 text-rose-800"
                            }`}
                          >
                            {reportsLockMsg.text}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-[#e1d8c6] bg-white cursor-pointer">
                            <input
                              type="checkbox"
                              checked={reportsLockSettings.enabled}
                              onChange={(e) =>
                                setReportsLockSettings((prev) =>
                                  prev ? { ...prev, enabled: e.target.checked } : prev
                                )
                              }
                              className="mt-0.5 rounded border-gray-300 text-[#14307a]"
                            />
                            <div>
                              <div className="text-xs font-bold text-[#14307a]">
                                Lock Reports Section with OTP
                              </div>
                              <div className="text-[11px] text-[#6b7468]">
                                Blocks all `/reports` tabs and report exports until OTP verification succeeds.
                              </div>
                            </div>
                          </label>

                          <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-[#e1d8c6] bg-white cursor-pointer">
                            <input
                              type="checkbox"
                              checked={reportsLockSettings.requireOtpForOwnerToo}
                              onChange={(e) =>
                                setReportsLockSettings((prev) =>
                                  prev ? { ...prev, requireOtpForOwnerToo: e.target.checked } : prev
                                )
                              }
                              className="mt-0.5 rounded border-gray-300 text-[#14307a]"
                            />
                            <div>
                              <div className="text-xs font-bold text-[#14307a]">
                                Require OTP for Owner Sessions Too
                              </div>
                              <div className="text-[11px] text-[#6b7468]">
                                Recommended: protects financial data even if the Owner leaves a signed-in terminal unattended.
                              </div>
                            </div>
                          </label>

                          <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                              Owner Gmail Address (OTP Recipient)
                            </label>
                            <input
                              type="email"
                              required
                              value={reportsLockSettings.ownerEmail}
                              onChange={(e) =>
                                setReportsLockSettings((prev) =>
                                  prev ? { ...prev, ownerEmail: e.target.value } : prev
                                )
                              }
                              placeholder="owner@gmail.com"
                              className="w-full text-xs p-2 border rounded-md"
                            />
                            <p className="text-[11px] text-gray-500 mt-1">
                              Every 6-digit Reports OTP is emailed only to this Owner address.
                            </p>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-gray-700 mb-1">
                              Session Unlock Duration (Minutes)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={480}
                              value={reportsLockSettings.unlockDurationMinutes}
                              onChange={(e) =>
                                setReportsLockSettings((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        unlockDurationMinutes: Math.max(
                                          1,
                                          Math.min(480, Number(e.target.value) || 15)
                                        )
                                      }
                                    : prev
                                )
                              }
                              className="w-full text-xs p-2 border rounded-md"
                            />
                            <p className="text-[11px] text-gray-500 mt-1">
                              Reports automatically re-lock after this many minutes (1 to 480 min).
                            </p>
                          </div>
                        </div>

                        <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                            <ShieldCheck size={15} className="text-amber-700" />
                            <span>Owner Authorization Required to Save Changes</span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                                Owner Password
                              </label>
                              <input
                                type="password"
                                autoComplete="current-password"
                                placeholder="Enter current Owner password"
                                value={reportsLockPassword}
                                onChange={(e) => setReportsLockPassword(e.target.value)}
                                className="w-full text-xs p-2 border rounded-md bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                                Or 6-Digit 2FA TOTP Code (if 2FA enabled)
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                placeholder="Optional 6-digit 2FA code"
                                value={reportsLockTotp}
                                onChange={(e) =>
                                  setReportsLockTotp(e.target.value.replace(/\D/g, "").slice(0, 6))
                                }
                                className="w-full text-xs p-2 border rounded-md bg-white font-mono"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end">
                            <Button type="submit" disabled={reportsLockSaving}>
                              <Save size={14} className="mr-1.5" />
                              {reportsLockSaving ? "Saving..." : "Save Reports Lock Settings"}
                            </Button>
                          </div>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* 11.4 HOURLY STAY */}
                {activeTab === "hourly_stay" && hourlySettings && (
                  <div className="space-y-4 text-xs" data-testid="hourly-stay-settings-panel">
                    <div className="flex items-center justify-between border-b pb-3">
                      <div>
                        <h3 className="text-sm font-bold text-[#14307a]">Hourly Stay (Day-Use) Configuration</h3>
                        <p className="text-gray-600">Owner &amp; Manager edit; Reception view-only.</p>
                      </div>
                      {!isReception && (
                        <Button size="sm" onClick={handleSaveHourlySettings} disabled={hourlySaving}>
                          {hourlySaving ? "Saving..." : "Save Hourly Settings"}
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <label className="flex items-center gap-2 p-2.5 bg-[#f9f7f2] rounded-lg border border-[#e1d8c6] font-semibold">
                        <input
                          type="checkbox"
                          disabled={isReception}
                          checked={!!hourlySettings.enabled}
                          onChange={(e) => setHourlySettings({ ...hourlySettings, enabled: e.target.checked })}
                        />
                        <span>Enable Hourly Stay Section</span>
                      </label>
                      <label className="flex items-center gap-2 p-2.5 bg-[#f9f7f2] rounded-lg border border-[#e1d8c6] font-semibold">
                        <input
                          type="checkbox"
                          disabled={isReception}
                          checked={!!hourlySettings.freeStayRequiresManager}
                          onChange={(e) => setHourlySettings({ ...hourlySettings, freeStayRequiresManager: e.target.checked })}
                        />
                        <span>Free / ₹0 Stay Requires Manager + Reason</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <label className="font-semibold block mb-1">Min Hours</label>
                        <input type="number" disabled={isReception} value={hourlySettings.minHours} onChange={e => setHourlySettings({ ...hourlySettings, minHours: Number(e.target.value) })} className="w-full px-2 py-1.5 border rounded" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">Max Hours</label>
                        <input type="number" disabled={isReception} value={hourlySettings.maxHours} onChange={e => setHourlySettings({ ...hourlySettings, maxHours: Number(e.target.value) })} className="w-full px-2 py-1.5 border rounded" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">Cleaning Buffer (mins)</label>
                        <input type="number" disabled={isReception} value={hourlySettings.cleaningBufferMinutes} onChange={e => setHourlySettings({ ...hourlySettings, cleaningBufferMinutes: Number(e.target.value) })} className="w-full px-2 py-1.5 border rounded" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">Overtime Grace (mins)</label>
                        <input type="number" disabled={isReception} value={hourlySettings.overtimeGraceMinutes} onChange={e => setHourlySettings({ ...hourlySettings, overtimeGraceMinutes: Number(e.target.value) })} className="w-full px-2 py-1.5 border rounded" />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="font-semibold block mb-1">Min Price Warning (₹)</label>
                        <input type="number" disabled={isReception} value={Math.round((hourlySettings.minPricePaise || 0) / 100)} onChange={e => setHourlySettings({ ...hourlySettings, minPricePaise: Number(e.target.value) * 100 })} className="w-full px-2 py-1.5 border rounded" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">Max Price Warning (₹)</label>
                        <input type="number" disabled={isReception} value={Math.round((hourlySettings.maxPricePaise || 0) / 100)} onChange={e => setHourlySettings({ ...hourlySettings, maxPricePaise: Number(e.target.value) * 100 })} className="w-full px-2 py-1.5 border rounded" />
                      </div>
                      <div>
                        <label className="font-semibold block mb-1">SAC Code (CONFIRM WITH CA)</label>
                        <input type="text" disabled={isReception} value={hourlySettings.sacCode} onChange={e => setHourlySettings({ ...hourlySettings, sacCode: e.target.value })} className="w-full px-2 py-1.5 border rounded font-mono" />
                      </div>
                    </div>

                    <div className="bg-[#f9f7f2] p-3 rounded-lg border border-[#e1d8c6]">
                      <div className="font-bold text-[#14307a] mb-2">Suggested Prices Preview (Guidance Only)</div>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                        {(hourlySettings.suggestedPrices || []).map((sp: any, idx: number) => (
                          <div key={sp.hours} className="bg-white p-2 rounded border flex items-center justify-between gap-2">
                            <span className="font-bold">{sp.hours}h:</span>
                            <input
                              type="number"
                              disabled={isReception}
                              value={Math.round(sp.pricePaise / 100)}
                              onChange={(e) => {
                                const next = [...hourlySettings.suggestedPrices];
                                next[idx] = { ...sp, pricePaise: Number(e.target.value) * 100 };
                                setHourlySettings({ ...hourlySettings, suggestedPrices: next });
                              }}
                              className="w-20 px-1.5 py-0.5 border rounded text-right font-mono"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
                      <b>Compliance Note:</b> {hourlySettings.complianceNote}
                    </div>
                  </div>
                )}

                {/* 11.5 CHECK-OUT & REMINDERS */}
                {activeTab === "checkout_reminders" && (
                  <CheckoutRemindersSettingsTab />
                )}

                {/* 11.6 SMART ROUTING */}
                {activeTab === "routing" && (
                  <RoutingSettingsTab />
                )}

                {/* 12. STAFF & ROLES */}
                {activeTab === "staff_roles" && (
                  <div className="space-y-4 text-center py-6">
                    <Users className="w-12 h-12 mx-auto text-[#14307a]" />
                    <h3 className="text-base font-bold text-gray-800">User & Frontline Staff Management</h3>
                    <p className="text-xs text-gray-600 max-w-md mx-auto">
                      Manage property staff, assign roles (Owner, Manager, Reception, Cook, Waiter, Housekeeping), configure shared tablet PINs, and manage shift statuses.
                    </p>
                    <Link to="/settings/users">
                      <Button className="bg-[#14307a] text-white text-xs px-4 py-2 mt-2">
                        Open User & Staff Management Screen →
                      </Button>
                    </Link>
                  </div>
                )}

                {/* 13. INTEGRATIONS */}
                {activeTab === "integrations" && (
                  <div className="space-y-4">
                    <p className="text-xs text-gray-600">
                      External services integration status. Credentials and keys are configured via server environment (.env) and are <b>never exposed or stored in the database</b>.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 border rounded-lg col-span-1 md:col-span-2 space-y-3 bg-emerald-50/30">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                          <div>
                            <h4 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                              WhatsApp Messaging Service
                              {integrationsStatus.whatsappDetails?.cloudApiConfigured ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                  Connected (Cloud API)
                                </span>
                              ) : integrationsStatus.whatsappConfigured ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                                  Connected (Free 1-Click WhatsApp Web)
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-600">
                                  Disabled
                                </span>
                              )}
                            </h4>
                            <p className="text-xs text-gray-600">
                              Free ₹0/month dispatch via WhatsApp Web / Business App (no Meta App required) with consent &amp; audit logging
                            </p>
                          </div>
                          <Link
                            to="/whatsapp"
                            className="px-3 py-1.5 rounded bg-[#25D366] hover:bg-[#1fb857] text-white text-xs font-bold transition-colors"
                          >
                            Open WhatsApp Console
                          </Link>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-white p-3 rounded border border-gray-200">
                          <div>
                            <label className="text-[11px] text-gray-500 block mb-1">WhatsApp Dispatch Mode</label>
                            <select
                              disabled={isReception}
                              value={settings.whatsapp_provider_mode || "click_to_chat"}
                              onChange={(e) => {
                                const val = e.target.value;
                                handleSettingChange("whatsapp_provider_mode", val);
                                handleSettingChange("whatsapp_click_to_chat_enabled", val !== "disabled");
                              }}
                              className="w-full px-2.5 py-1.5 border border-gray-300 rounded text-xs bg-white font-semibold"
                            >
                              <option value="click_to_chat">1-Click WhatsApp Web &amp; App (Free, No Meta App)</option>
                              <option value="meta_cloud">Meta Cloud Graph API (Requires .env)</option>
                              <option value="disabled">Disabled</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] text-gray-500 block mb-1">Hotel WhatsApp Number</label>
                            <input
                              type="tel"
                              disabled={isReception}
                              value={settings.whatsapp_business_number ?? settings.contact_phone ?? ""}
                              onChange={(e) => handleSettingChange("whatsapp_business_number", e.target.value)}
                              placeholder="e.g. 7812027551"
                              className="w-full px-2.5 py-1.5 border border-gray-300 rounded text-xs"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] text-gray-500 block mb-1">Default Message Language</label>
                            <select
                              disabled={isReception}
                              value={settings.whatsapp_default_language || "en"}
                              onChange={(e) => handleSettingChange("whatsapp_default_language", e.target.value)}
                              className="w-full px-2.5 py-1.5 border border-gray-300 rounded text-xs bg-white"
                            >
                              <option value="en">English</option>
                              <option value="hi">हिन्दी (Hindi)</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] text-gray-500 block mb-1">Google Review / Feedback Link</label>
                            <input
                              type="url"
                              disabled={isReception}
                              value={settings.google_review_url ?? DEFAULT_GOOGLE_REVIEW_URL}
                              onChange={(e) => handleSettingChange("google_review_url", e.target.value)}
                              placeholder={DEFAULT_GOOGLE_REVIEW_URL}
                              className="w-full px-2.5 py-1.5 border border-gray-300 rounded text-xs font-mono"
                            />
                          </div>
                        </div>

                        <div className="bg-white p-3 rounded border border-gray-200 space-y-2">
                          <h5 className="text-xs font-bold text-gray-800">Test 1-Click WhatsApp Send</h5>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="tel"
                              value={testWhatsAppMobile}
                              onChange={(e) => setTestWhatsAppMobile(e.target.value)}
                              placeholder="Enter mobile number (e.g. 9876543210)"
                              className="text-xs px-3 py-1.5 border border-gray-300 rounded flex-1 min-w-[220px]"
                            />
                            <button
                              type="button"
                              disabled={!testWhatsAppMobile}
                              onClick={async () => {
                                setTestWhatsAppResult(null);
                                const res = await dispatchClickToWhatsApp({
                                  recipientMobile: testWhatsAppMobile,
                                  recipientName: "Test Contact",
                                  templateKey: "custom",
                                  language: settings.whatsapp_default_language === "hi" ? "hi" : "en",
                                  messageText: `✅ *WhatsApp Connected!*\n🙏 Namaste from *${settings.hotel_name || "Hotel Coastal View"}* 🏨✨\nYour 1-Click WhatsApp messaging is active and ready!`
                                });
                                if (res.blockedByConsent) {
                                  setTestWhatsAppResult({ ok: false, message: res.error || "Recipient opted out." });
                                } else {
                                  setTestWhatsAppResult({
                                    ok: true,
                                    message: "Opened WhatsApp Web/App with test message and saved log."
                                  });
                                }
                              }}
                              className="bg-[#25D366] hover:bg-[#1fb857] text-white text-xs px-4 py-1.5 rounded font-semibold transition-colors disabled:opacity-50"
                            >
                              Send Test WhatsApp
                            </button>
                          </div>
                          {testWhatsAppResult && (
                            <div className={`p-2 rounded text-xs font-medium ${testWhatsAppResult.ok ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}>
                              {testWhatsAppResult.message}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="p-4 border rounded-lg col-span-1 md:col-span-2 space-y-4 bg-gray-50/50">
                        <div className="flex items-center justify-between border-b pb-3">
                          <div>
                            <h4 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                              SMTP Outbound Mail Server
                              {integrationsStatus.emailConfigured ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">Connected</span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-600">Not Configured</span>
                              )}
                            </h4>
                            <p className="text-xs text-gray-500">Checkout invoices, thank-you notes, booking vouchers & shift summaries</p>
                          </div>
                        </div>

                        {/* Connection Details (Read-only from .env, masked) */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs bg-white p-3 rounded border border-gray-200">
                          <div>
                            <span className="text-[11px] text-gray-500 block">SMTP Host & Port</span>
                            <span className="font-semibold text-gray-800">
                              {integrationsStatus.emailDetails?.host || "Not configured"}:{integrationsStatus.emailDetails?.port || 587}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-gray-500 block">Sender / From Address</span>
                            <span className="font-semibold text-gray-800 truncate block">
                              {integrationsStatus.emailDetails?.fromAddress || "Not configured"}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-gray-500 block">Username (Masked)</span>
                            <span className="font-semibold text-gray-800 font-mono">
                              {integrationsStatus.emailDetails?.userMasked || "None"}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-gray-500 block">Password</span>
                            <span className="font-mono text-gray-500 font-bold tracking-widest">••••••••••••</span>
                            <span className="text-[10px] text-gray-400 block">(Managed in server .env)</span>
                          </div>
                          <div>
                            <span className="text-[11px] text-gray-500 block">Reply-To Address</span>
                            <span className="font-semibold text-gray-800">
                              {integrationsStatus.emailDetails?.replyTo || "bookings@hotelcoastalview.online"}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-gray-500 block">Last Successful Send</span>
                            <span className="font-medium text-emerald-700">
                              {integrationsStatus.emailDetails?.lastSuccessAt ? new Date(integrationsStatus.emailDetails.lastSuccessAt).toLocaleString("en-IN") : "Never"}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-gray-500 block">Last Failed Send</span>
                            <span className="font-medium text-rose-700">
                              {integrationsStatus.emailDetails?.lastFailureAt ? new Date(integrationsStatus.emailDetails.lastFailureAt).toLocaleString("en-IN") : "None"}
                            </span>
                          </div>
                        </div>

                        {/* Interactive Send Test Email Section */}
                        <div className="bg-white p-3.5 rounded border border-gray-200 space-y-2">
                          <h5 className="text-xs font-bold text-gray-800">Send Test Email</h5>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="email"
                              value={testEmailAddress}
                              onChange={(e) => setTestEmailAddress(e.target.value)}
                              placeholder="Enter recipient email (e.g. manager@hotelcoastalview.online)"
                              className="text-xs px-3 py-1.5 border border-gray-300 rounded flex-1 min-w-[240px] focus:ring-1 focus:ring-[#004b87]"
                            />
                            <button
                              type="button"
                              disabled={testEmailLoading || !testEmailAddress}
                              onClick={handleSendTestEmail}
                              className="bg-[#004b87] hover:bg-[#003660] text-white text-xs px-4 py-1.5 rounded font-semibold transition-colors disabled:opacity-50"
                            >
                              {testEmailLoading ? "Dispatching..." : "Send Test Email"}
                            </button>
                          </div>
                          {testEmailResult && (
                            <div className={`p-2 rounded text-xs font-medium ${testEmailResult.ok ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}>
                              {testEmailResult.message}
                            </div>
                          )}
                        </div>

                        {/* Email Templates Preview */}
                        <div className="bg-white p-3.5 rounded border border-gray-200 space-y-3">
                          <div className="flex items-center justify-between">
                            <div>
                              <h5 className="text-xs font-bold text-gray-800">Checkout Thank-You & Invoice Email Template</h5>
                              <p className="text-[11px] text-gray-500">Automatically dispatched to lead guest upon checkout and final bill settlement</p>
                            </div>
                            <div className="flex items-center gap-2">
                              {/* Language Selector */}
                              <div className="flex bg-gray-100 p-0.5 rounded border text-[11px] font-semibold">
                                <button
                                  type="button"
                                  onClick={() => setTemplateLang("en")}
                                  className={`px-2.5 py-1 rounded ${templateLang === "en" ? "bg-white text-[#004b87] shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
                                >
                                  English
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setTemplateLang("hi")}
                                  className={`px-2.5 py-1 rounded ${templateLang === "hi" ? "bg-white text-[#004b87] shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
                                >
                                  हिंदी
                                </button>
                              </div>

                              {/* View Mode Toggle */}
                              <div className="flex bg-gray-100 p-0.5 rounded border text-[11px] font-semibold">
                                <button
                                  type="button"
                                  onClick={() => setTemplatePreviewMode("html")}
                                  className={`px-2.5 py-1 rounded ${templatePreviewMode === "html" ? "bg-white text-[#004b87] shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
                                >
                                  Rendered HTML
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setTemplatePreviewMode("text")}
                                  className={`px-2.5 py-1 rounded ${templatePreviewMode === "text" ? "bg-white text-[#004b87] shadow-sm" : "text-gray-600 hover:text-gray-900"}`}
                                >
                                  Plain Text
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Preview Container */}
                          <div className="border border-gray-200 rounded-lg p-4 bg-slate-50 font-sans">
                            <div className="text-xs font-semibold text-gray-500 mb-2">
                              Subject: <span className="text-gray-900 font-bold">
                                {templateLang === "en"
                                  ? "Thank you for staying with us, Rahul Sharma – Invoice CV/2026-27/000001"
                                  : "हमारे साथ ठहरने के लिए धन्यवाद, राहुल शर्मा – इनवॉइस CV/2026-27/000001"}
                              </span>
                            </div>

                            {templatePreviewMode === "html" ? (
                              <div className="max-w-md mx-auto bg-white rounded-lg shadow border border-gray-200 overflow-hidden text-xs">
                                <div className="bg-[#004767] p-4 text-center text-white">
                                  <h3 className="font-bold text-sm">Hotel Coastal View Manage by Ani's</h3>
                                  <div className="h-0.5 w-8 bg-[#E07A5F] mx-auto mt-1"></div>
                                </div>
                                <div className="p-4 space-y-3">
                                  <p className="font-semibold text-gray-800">
                                    {templateLang === "en" ? "Dear Rahul Sharma," : "प्रिय राहुल शर्मा,"}
                                  </p>
                                  <p className="text-gray-600 leading-relaxed">
                                    {templateLang === "en"
                                      ? "Thank you for choosing to stay with us at Hotel Coastal View Manage by Ani's. It was our pleasure hosting you in Mandarmani."
                                      : "Hotel Coastal View Manage by Ani's में ठहरने के लिए आपका धन्यवाद। मंदारमणि में आपकी सेवा करना हमारे लिए गर्व की बात थी।"}
                                  </p>
                                  <div className="bg-slate-50 p-3 rounded border text-[11px] space-y-1">
                                    <div className="flex justify-between">
                                      <span className="text-gray-500">Invoice:</span>
                                      <span className="font-bold text-gray-800">CV/2026-27/000001</span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-gray-500">Stay Duration:</span>
                                      <span>19.12.2026 to 20.12.2026 (1 Night)</span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-gray-500">Total Paid:</span>
                                      <span className="font-bold text-teal-700">₹13,860</span>
                                    </div>
                                  </div>
                                  <div className="bg-emerald-50 border-l-2 border-emerald-500 p-2 text-[11px] text-emerald-800">
                                    📎 Attached: <b>Invoice_CV_2026-27_000001.pdf</b> (A4 GST Tax Invoice)
                                  </div>
                                  <div className="text-center pt-2">
                                    <span className="inline-block bg-[#004767] text-white text-[11px] px-3 py-1.5 rounded font-semibold">
                                      {templateLang === "en" ? "Rate Your Experience" : "समीक्षा साझा करें"}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <pre className="text-xs bg-white p-3 rounded border border-gray-200 text-gray-700 font-mono whitespace-pre-wrap">
                                {templateLang === "en"
                                  ? `Dear Rahul Sharma,\n\nThank you for choosing Hotel Coastal View Manage by Ani's.\n\nINVOICE SUMMARY:\n- Invoice Number: CV/2026-27/000001\n- Stay Dates: 19.12.2026 to 20.12.2026\n- Total Amount Paid: ₹13,860\n\nATTACHMENT:\nYour official A4 GST Tax Invoice is attached to this email as a PDF (Invoice_CV_2026-27_000001.pdf).`
                                  : `प्रिय राहुल शर्मा,\n\nHotel Coastal View Manage by Ani's में ठहरने के लिए आपका बहुत-बहुत धन्यवाद।\n\nइनवॉइस सारांश:\n- इनवॉइस संख्या: CV/2026-27/000001\n- ठहरने की अवधि: 19.12.2026 से 20.12.2026\n- कुल भुगतान: ₹13,860\n\nसंलग्न इनवॉइस:\nआपका आधिकारिक A4 GST टैक्स इनवॉइस संलग्न PDF में उपलब्ध है।`}
                              </pre>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="p-4 border rounded-lg flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-bold text-gray-800">OCR & Document Extraction</h4>
                          <p className="text-[11px] text-gray-500">Aadhaar & passport name/DOB auto-extraction</p>
                        </div>
                        {integrationsStatus.ocrConfigured ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">Operational</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-600">Offline</span>
                        )}
                      </div>

                      <div className="p-4 border rounded-lg flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-bold text-gray-800">Razorpay Payment Gateway</h4>
                          <p className="text-[11px] text-gray-500">Online payment links & QR generation</p>
                        </div>
                        {integrationsStatus.razorpayConfigured ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">Active</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-600">Not Configured</span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* 14. DATA & BACKUP */}
                {activeTab === "data_backup" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="p-4 border rounded-lg">
                        <h4 className="text-xs font-bold text-gray-800 mb-1">Automated Disaster Recovery Backups</h4>
                        <p className="text-[11px] text-gray-500 mb-3">Hourly snapshots and daily database dumps.</p>
                        <div className="space-y-1.5 text-xs">
                          <div>Status: <span className="text-emerald-700 font-bold">Healthy & Active</span></div>
                          <div>Retention: <span className="font-mono">{backupStatus.retentionDays || 30} Days</span></div>
                          <div>Last Snapshot: <span className="font-mono text-gray-700">{new Date(backupStatus.lastBackupTimestamp || Date.now()).toLocaleString("en-IN")}</span></div>
                        </div>
                      </div>

                      <div className="p-4 border rounded-lg flex flex-col justify-between">
                        <div>
                          <h4 className="text-xs font-bold text-gray-800 mb-1">Sanitized Settings Export</h4>
                          <p className="text-[11px] text-gray-500 mb-4">Export all hotel business details, tax slabs, and configurations as JSON. Secrets and private keys are strictly stripped.</p>
                        </div>
                        <a href="/api/v1/settings/export" download>
                          <Button className="bg-[#14307a] text-white text-xs px-3 py-2 flex items-center gap-2">
                            <Download className="w-4 h-4" /> Export Settings JSON
                          </Button>
                        </a>
                      </div>
                    </div>
                  </div>
                )}

                {/* 15. CHANGE HISTORY */}
                {activeTab === "change_history" && (
                  <div className="space-y-4">
                    <p className="text-xs text-gray-600">
                      Audit trail of setting updates, showing who changed what, old and new values, timestamp, and 1-click revert for non-financial parameters:
                    </p>
                    <div className="overflow-x-auto border rounded-lg">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="bg-gray-100 text-gray-700 border-b">
                            <th className="p-2.5">Setting Key</th>
                            <th className="p-2.5">Category</th>
                            <th className="p-2.5">Changed By</th>
                            <th className="p-2.5">Old Value</th>
                            <th className="p-2.5">New Value</th>
                            <th className="p-2.5">Time</th>
                            <th className="p-2.5">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {historyList.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="p-6 text-center text-gray-400">
                                No modifications recorded yet.
                              </td>
                            </tr>
                          ) : (
                            historyList.map((h) => (
                              <tr key={h.id} className="border-b hover:bg-gray-50">
                                <td className="p-2.5 font-mono font-medium">{h.key}</td>
                                <td className="p-2.5 capitalize">{h.category?.replace(/_/g, " ")}</td>
                                <td className="p-2.5 text-gray-800">{h.changed_by_name || "Admin"}</td>
                                <td className="p-2.5 font-mono text-rose-600 truncate max-w-[120px]">{h.old_value}</td>
                                <td className="p-2.5 font-mono text-emerald-600 truncate max-w-[120px]">{h.new_value}</td>
                                <td className="p-2.5 text-gray-500">{new Date(h.created_at).toLocaleString("en-IN")}</td>
                                <td className="p-2.5">
                                  {h.is_revertible ? (
                                    <button
                                      onClick={() => handleRevert(h.id)}
                                      className="text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1"
                                      title="Revert to old value"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" /> Revert
                                    </button>
                                  ) : (
                                    <span className="text-[10px] text-gray-400 italic">2FA Required</span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      </div>

      {/* 2FA Re-Authentication Modal for Owner Tax/GST Changes */}
      {twoFaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full p-6 border border-amber-300">
            <div className="flex items-center gap-2 text-amber-700 font-bold text-base mb-2">
              <ShieldCheck className="w-5 h-5 text-amber-600" />
              <span>Owner 2FA Authorization Required</span>
            </div>
            <p className="text-xs text-gray-600 mb-4">
              You are modifying critical financial, tax, or GSTIN settings. By law, these changes require re-entering your 6-digit TOTP code and providing a written reason for the audit log.
            </p>

            <form onSubmit={handleConfirm2FA} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  6-Digit 2FA TOTP Code <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="e.g. 123456"
                  value={twoFaTotpCode}
                  onChange={(e) => setTwoFaTotpCode(e.target.value.replace(/\D/g, ""))}
                  className="w-full text-center text-lg tracking-widest font-mono p-2.5 border rounded-lg bg-gray-50 border-gray-300 focus:outline-hidden focus:border-[#14307a]"
                  autoFocus
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Written Reason for Change <span className="text-rose-600">* (min 5 chars)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. CA recommended slab adjustment for FY26-27"
                  value={twoFaReason}
                  onChange={(e) => setTwoFaReason(e.target.value)}
                  className="w-full text-xs p-2 border rounded-md"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="pill"
                  onClick={() => {
                    setTwoFaModalOpen(false);
                    setTwoFaTotpCode("");
                    setTwoFaReason("");
                  }}
                  className="text-xs px-3 py-1.5"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={twoFaTotpCode.length !== 6 || twoFaReason.trim().length < 5}
                  className="bg-[#14307a] text-white text-xs px-4 py-1.5"
                >
                  Authorize & Commit Change
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
