import React, { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AlarmProvider } from "./context/AlarmContext";
import { SearchProvider } from "./context/SearchContext";
import { AppShell } from "./layout/AppShell";
import { DashboardPage } from "./pages/DashboardPage";
import { DesignPreviewPage } from "./pages/DesignPreviewPage";
import { CheckInPage } from "./pages/CheckInPage";
import { CheckedInGuestsPage } from "./pages/CheckedInGuestsPage";
import { LoginPage } from "./pages/LoginPage";
import { ManagerLoginPage } from "./pages/ManagerLoginPage";
import { StaffLoginPage } from "./pages/StaffLoginPage";
import { KitchenLoginPage } from "./pages/KitchenLoginPage";
import { GuestPortalPage } from "./pages/GuestPortalPage";
import { StaffMobilePage } from "./pages/StaffMobilePage";
import { WaiterPage } from "./pages/WaiterPage";
import { CookKDSPage } from "./pages/CookKDSPage";
import { HousekeepingPage } from "./pages/HousekeepingPage";
import { ReportsPage } from "./pages/ReportsPage";
import { StaffManagementPage } from "./pages/StaffManagementPage";
import { AccessDeniedPage } from "./pages/AccessDeniedPage";
import { PreArrivalGuestPage } from "./pages/PreArrivalGuestPage";
import { OnlineBookingsPage } from "./pages/OnlineBookingsPage";
import { OnlineBookingDetailPage } from "./pages/OnlineBookingDetailPage";
import { ReservationsPage } from "./pages/ReservationsPage";
import { CalendarPage } from "./pages/CalendarPage";
import { GuestOrdersPage } from "./pages/GuestOrdersPage";
import { RestaurantPage } from "./pages/RestaurantPage";
import WhatsAppPage from "./pages/WhatsAppPage";
import RoomsPage from "./pages/RoomsPage";
import FloorsPage from "./pages/FloorsPage";
import StaffPage from "./pages/StaffPage";
import ExpensesPage from "./pages/ExpensesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ScanLabPage } from "./pages/ScanLabPage";
import { KitchenDiagnosticsPage } from "./pages/KitchenDiagnosticsPage";
import { VerifyLabPage } from "./pages/VerifyLabPage";
import { AlarmLogPage } from "./pages/AlarmLogPage";
import { RequestExtensionPage } from "./pages/RequestExtensionPage";
import { TeamBoardPage } from "./pages/TeamBoardPage";
import { InventoryPage } from "./pages/InventoryPage";
import { GroupBookingsPage } from "./pages/GroupBookingsPage";
import { GroupBookingDetailPage } from "./pages/GroupBookingDetailPage";
import { PublicRoomingListPage } from "./pages/PublicRoomingListPage";
import { SystemStatusPage } from "./pages/SystemStatusPage";
import { InvoiceGeneratorPage } from "./pages/InvoiceGeneratorPage";
import { VerifyInvoicePage } from "./pages/VerifyInvoicePage";
import { SettingsProvider } from "./context/SettingsContext";
import { RoleName } from "@coastal-view/shared";
import { OnboardingGate } from "./components/auth/OnboardingGate";

const ProtectedLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3ece0] text-[#14307a] font-semibold text-sm">
        Verifying session...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return (
    <OnboardingGate>
      <AppShell>{children}</AppShell>
    </OnboardingGate>
  );
};

const RoleHomeDispatcher: React.FC = () => {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;

  switch (user.role) {
    case "cook":
      return <Navigate to="/kitchen-kds" replace />;
    case "waiter":
      return <Navigate to="/pos" replace />;
    case "housekeeping":
      return <Navigate to="/housekeeping" replace />;
    case "manager":
    case "owner":
    case "reception":
    default:
      return <DashboardPage />;
  }
};

const RequireRole: React.FC<{ allowedRoles: RoleName[]; children: React.ReactNode }> = ({ allowedRoles, children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3ece0] text-[#14307a] font-semibold text-sm">
        Verifying session...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword || user.mustEnroll2FA) {
    return <OnboardingGate>{children}</OnboardingGate>;
  }
  if (!allowedRoles.includes(user.role as RoleName)) {
    return <AccessDeniedPage />;
  }
  return <OnboardingGate>{children}</OnboardingGate>;
};

export const App: React.FC = () => {
  // Data-epoch cache & local state invalidation after test-data reset
  useEffect(() => {
    const checkEpoch = async () => {
      try {
        const res = await fetch("/api/v1/app/version", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const serverEpoch = String(data?.dataEpoch ?? "");
        if (!serverEpoch) return;
        const prevEpoch = localStorage.getItem("coastal_data_epoch");
        if (prevEpoch && prevEpoch !== serverEpoch) {
          localStorage.clear();
          sessionStorage.clear();
          if ("caches" in window) {
            const keys = await caches.keys();
            await Promise.all(keys.map(k => caches.delete(k)));
          }
          localStorage.setItem("coastal_data_epoch", serverEpoch);
          window.location.reload();
          return;
        }
        if (!prevEpoch) {
          localStorage.setItem("coastal_data_epoch", serverEpoch);
        }

        // Auto-reload stale browser/PWA tabs when a newer web bundle has been deployed
        const currentScript = (
          document.querySelector('script[type="module"][src*="/assets/index-"]') as HTMLScriptElement | null
        )?.getAttribute("src");
        if (currentScript) {
          const htmlRes = await fetch("/", { cache: "no-store" });
          if (htmlRes.ok) {
            const htmlText = await htmlRes.text();
            const match = htmlText.match(/\/assets\/index-[^"'\s>]+\.js/);
            const liveScript = match?.[0];
            if (liveScript && liveScript !== currentScript) {
              const lastReload = Number(sessionStorage.getItem("coastal_last_bundle_reload") || "0");
              if (Date.now() - lastReload > 15000) {
                sessionStorage.setItem("coastal_last_bundle_reload", String(Date.now()));
                if ("caches" in window) {
                  const keys = await caches.keys();
                  await Promise.all(keys.map(k => caches.delete(k)));
                }
                window.location.reload();
                return;
              }
            }
          }
        }
      } catch {}
    };
    checkEpoch();
    window.addEventListener("coastal:app-resume", checkEpoch);
    return () => window.removeEventListener("coastal:app-resume", checkEpoch);
  }, []);

  return (
    <AuthProvider>
      <AlarmProvider>
        <SearchProvider>
          <SettingsProvider>
            <BrowserRouter>
              <Routes>
              {/* Public Portal Logins */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/manager" element={<ManagerLoginPage />} />
              <Route path="/staff" element={<StaffLoginPage />} />
              <Route path="/kitchen" element={<KitchenLoginPage />} />
              <Route path="/order" element={<GuestPortalPage />} />
              <Route path="/guest" element={<Navigate to="/order" replace />} />
              <Route path="/pre-arrival/:token" element={<PreArrivalGuestPage />} />
              <Route path="/request-extension/:token" element={<RequestExtensionPage />} />
              <Route path="/verify-invoice/*" element={<VerifyInvoicePage />} />
              <Route path="/dev/scan-lab" element={<ScanLabPage />} />

              {/* Protected Role Routes */}
              <Route
                path="/"
                element={
                  <ProtectedLayout>
                    <RoleHomeDispatcher />
                  </ProtectedLayout>
                }
              />
              <Route
                path="/team"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager"]}>
                      <TeamBoardPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/checkin"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <CheckInPage stayType="overnight" />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/hourly-checkin"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <CheckInPage stayType="hourly" />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/checked-in-guests"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <CheckedInGuestsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/reservations"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <ReservationsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/calendar"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <CalendarPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/guest-orders"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <GuestOrdersPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/online-bookings"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <OnlineBookingsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/online-bookings/review/:id"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <OnlineBookingDetailPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/group-bookings"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <GroupBookingsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/group-bookings/:id"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <GroupBookingDetailPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route path="/group-rooming/:token" element={<PublicRoomingListPage />} />
              <Route path="/status" element={<SystemStatusPage />} />
              <Route
                path="/invoice-generator"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <InvoiceGeneratorPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager"]}>
                      <ReportsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/inventory"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "cook"]}>
                      <InventoryPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/restaurant"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception", "cook", "waiter"]}>
                      <RestaurantPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/whatsapp"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <WhatsAppPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/rooms"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <RoomsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/floors"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <FloorsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/staff"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager"]}>
                      <StaffPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/expenses"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager"]}>
                      <ExpensesPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager", "reception"]}>
                      <SettingsPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/settings/users"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager"]}>
                      <StaffManagementPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/kitchen-kds"
                element={
                  <RequireRole allowedRoles={["cook", "manager", "owner"]}>
                    <CookKDSPage />
                  </RequireRole>
                }
              />
              <Route
                path="/pos"
                element={
                  <RequireRole allowedRoles={["waiter", "manager", "owner"]}>
                    <WaiterPage />
                  </RequireRole>
                }
              />
              <Route
                path="/housekeeping"
                element={
                  <RequireRole allowedRoles={["housekeeping", "manager", "owner"]}>
                    <HousekeepingPage />
                  </RequireRole>
                }
              />
              <Route
                path="/staff-app"
                element={
                  <ProtectedLayout>
                    <StaffMobilePage />
                  </ProtectedLayout>
                }
              />
              <Route
                path="/design-preview"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager"]}>
                      <DesignPreviewPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              <Route
                path="/alarm-log"
                element={
                  <ProtectedLayout>
                    <RequireRole allowedRoles={["owner", "manager"]}>
                      <AlarmLogPage />
                    </RequireRole>
                  </ProtectedLayout>
                }
              />
              {((import.meta as any).env?.DEV || (import.meta as any).env?.VITE_ENABLE_DEV_DIAGNOSTICS === "true") && (
                <>
                  <Route
                    path="/dev/kitchen-diagnostics"
                    element={
                      <ProtectedLayout>
                        <RequireRole allowedRoles={["owner", "manager"]}>
                          <KitchenDiagnosticsPage />
                        </RequireRole>
                      </ProtectedLayout>
                    }
                  />
                  <Route
                    path="/dev/verify-lab"
                    element={
                      <ProtectedLayout>
                        <RequireRole allowedRoles={["owner", "manager"]}>
                          <VerifyLabPage />
                        </RequireRole>
                      </ProtectedLayout>
                    }
                  />
                </>
              )}

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </SettingsProvider>
      </SearchProvider>
    </AlarmProvider>
  </AuthProvider>
  );
};

export default App;
