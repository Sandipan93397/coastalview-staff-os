import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { AlarmProvider } from "./context/AlarmContext";
import { AppShell } from "./layout/AppShell";
import { DashboardPage } from "./pages/DashboardPage";
import { DesignPreviewPage } from "./pages/DesignPreviewPage";
import { CheckInPage } from "./pages/CheckInPage";
import { LoginPage } from "./pages/LoginPage";
import { GuestPortalPage } from "./pages/GuestPortalPage";
import { StaffMobilePage } from "./pages/StaffMobilePage";
import { ReportsPage } from "./pages/ReportsPage";

const ProtectedLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <AppShell>{children}</AppShell>;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <AlarmProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/guest" element={<GuestPortalPage />} />
            <Route path="/staff" element={<StaffMobilePage />} />
            <Route
              path="/"
              element={
                <ProtectedLayout>
                  <DashboardPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/checkin"
              element={
                <ProtectedLayout>
                  <CheckInPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/reports"
              element={
                <ProtectedLayout>
                  <ReportsPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/design-preview"
              element={
                <ProtectedLayout>
                  <DesignPreviewPage />
                </ProtectedLayout>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AlarmProvider>
    </AuthProvider>
  );
};
export default App;
