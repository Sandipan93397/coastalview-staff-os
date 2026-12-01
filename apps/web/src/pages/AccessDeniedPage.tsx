import React from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { Button } from "../components/ui/Button";

export const AccessDeniedPage: React.FC = () => {
  const { user } = useAuth();

  const getAuthorizedLink = () => {
    switch (user?.role) {
      case "owner":
      case "manager":
      case "reception":
        return "/";
      case "waiter":
        return "/pos";
      case "cook":
        return "/kitchen-kds";
      case "housekeeping":
        return "/housekeeping";
      default:
        return "/";
    }
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border border-[#e1d8c6] rounded-2xl p-6 sm:p-8 text-center shadow-lg">
        <div className="w-16 h-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4">
          <ShieldAlert size={36} />
        </div>
        <h1 className="text-2xl font-bold text-[#14307a] mb-2">Access Denied (403)</h1>
        <p className="text-xs text-[#6b7468] mb-4">
          Your current account role (<b>{user?.role || "Staff"}</b>) does not have permission to view or manage this section.
        </p>
        <div className="pt-2">
          <Link to={getAuthorizedLink()}>
            <Button variant="navy" className="flex items-center gap-2 mx-auto">
              <ArrowLeft size={14} /> Return to Your Authorized Station
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
};
