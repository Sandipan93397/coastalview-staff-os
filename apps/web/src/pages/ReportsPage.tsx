import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { StatTile } from "../components/ui/Tiles";
import { TaxTreatmentReportPanel } from "../components/reports/TaxTreatmentReportPanel";
import { InvoicePreviewModal } from "../components/ui/InvoicePreviewModal";
import { ExcludeFromReportModal, ExcludeFromReportTarget } from "../components/ExcludeFromReportModal";
import { Lock, Mail, ShieldCheck, KeyRound, Clock, EyeOff, RotateCcw } from "lucide-react";
import {
  DailyCollectionEntryDTO,
  DailyFlashReportDTO,
  GstComplianceReportDTO,
  PosAnalyticsDTO,
  InvoiceDTO,
  ReportsLockStatusDTO,
  formatPaiseToINR,
  formatTableLabel
} from "@coastal-view/shared";

type ReportTab =
  | "daily"
  | "closing"
  | "total_sales"
  | "pnl"
  | "checkout_invoices"
  | "gst"
  | "pos"
  | "hourly"
  | "outstanding"
  | "voids"
  | "register";

const VALID_TABS: ReportTab[] = [
  "daily",
  "closing",
  "total_sales",
  "pnl",
  "checkout_invoices",
  "gst",
  "pos",
  "hourly",
  "outstanding",
  "voids",
  "register"
];

const TAB_CONFIG: { id: ReportTab; label: string; icon: string }[] = [
  { id: "daily", label: "Daily Flash", icon: "☀️" },
  { id: "closing", label: "Daily Closing", icon: "📑" },
  { id: "total_sales", label: "Total Sales", icon: "💰" },
  { id: "pnl", label: "Profit & Loss (P&L)", icon: "💹" },
  { id: "checkout_invoices", label: "Checkout Invoices", icon: "🧾" },
  { id: "gst", label: "GST Return (CA Slabs)", icon: "🏛️" },
  { id: "pos", label: "Restaurant & POS", icon: "🍽️" },
  { id: "hourly", label: "Hourly Stays", icon: "⏱️" },
  { id: "outstanding", label: "Outstanding Folios", icon: "💳" },
  { id: "voids", label: "Voids & Discounts", icon: "🚫" },
  { id: "register", label: "Guest Register & ID Vault", icon: "📋" }
];

function getTodayIso(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getMonthStartIso(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}-01`;
}

function shiftDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getLastMonthRange(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { start: fmt(start), end: fmt(end) };
}

interface ShareBarProps {
  label: string;
  amountPaise: number;
  totalPaise: number;
  colorClass?: string;
}

const ShareBar: React.FC<ShareBarProps> = ({
  label,
  amountPaise,
  totalPaise,
  colorClass = "bg-[#14307a]"
}) => {
  const pct = totalPaise > 0 ? Math.min(100, Math.round((amountPaise / totalPaise) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-[#1b2a22]">{label}</span>
        <span className="font-mono font-bold">
          {formatPaiseToINR(amountPaise)}{" "}
          <span className="text-[10px] font-normal text-[#6b7468]">({pct}%)</span>
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-white/80 overflow-hidden border border-[#e1d8c6]/60">
        <div className={`h-full rounded-full transition-all ${colorClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

interface DateRangeBarProps {
  label?: string;
  startDate: string;
  endDate: string;
  onStartChange: (val: string) => void;
  onEndChange: (val: string) => void;
  onRefresh: () => void;
  includeAllTime?: boolean;
}

const DateRangeBar: React.FC<DateRangeBarProps> = ({
  label = "Period:",
  startDate,
  endDate,
  onStartChange,
  onEndChange,
  onRefresh,
  includeAllTime = false
}) => {
  const today = getTodayIso();
  const applyPreset = (s: string, e: string) => {
    onStartChange(s);
    onEndChange(e);
  };

  return (
    <div className="flex items-center gap-2 flex-wrap print:hidden">
      <span className="text-xs font-bold text-[#14307a]">{label}</span>
      <input
        type="date"
        value={startDate}
        onChange={(e) => onStartChange(e.target.value)}
        className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
      />
      <span className="text-xs text-[#6b7468]">to</span>
      <input
        type="date"
        value={endDate}
        onChange={(e) => onEndChange(e.target.value)}
        className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
      />
      <Button size="sm" variant="muted" onClick={onRefresh}>
        Filter
      </Button>
      <div className="flex items-center gap-1 flex-wrap">
        <button
          type="button"
          onClick={() => applyPreset(today, today)}
          className="px-2 py-1 rounded text-[11px] font-semibold bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] cursor-pointer"
        >
          Today
        </button>
        <button
          type="button"
          onClick={() => applyPreset(shiftDaysIso(-6), today)}
          className="px-2 py-1 rounded text-[11px] font-semibold bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] cursor-pointer"
        >
          7D
        </button>
        <button
          type="button"
          onClick={() => applyPreset(getMonthStartIso(), today)}
          className="px-2 py-1 rounded text-[11px] font-semibold bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] cursor-pointer"
        >
          This Month
        </button>
        <button
          type="button"
          onClick={() => {
            const lm = getLastMonthRange();
            applyPreset(lm.start, lm.end);
          }}
          className="px-2 py-1 rounded text-[11px] font-semibold bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] cursor-pointer"
        >
          Last Month
        </button>
        {includeAllTime && (
          <button
            type="button"
            onClick={() => applyPreset("2020-01-01", today)}
            className="px-2 py-1 rounded text-[11px] font-semibold bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] cursor-pointer"
          >
            All Time
          </button>
        )}
      </div>
    </div>
  );
};

const SettledCollectionsTable: React.FC<{
  entries?: DailyCollectionEntryDTO[];
  totalPaise: number;
  dateLabel: string;
}> = ({ entries = [], totalPaise, dateLabel }) => (
  <div className="bg-white rounded-xl border border-[#e1d8c6] overflow-hidden">
    <div className="bg-[#f3ece0]/70 px-4 py-2.5 border-b border-[#e1d8c6] flex flex-wrap items-center justify-between gap-2">
      <div>
        <b className="text-xs font-bold text-[#14307a] uppercase">
          🧾 Settled Collections Breakdown — {dateLabel} ({entries.length}{" "}
          {entries.length === 1 ? "entry" : "entries"})
        </b>
        <p className="text-[11px] text-[#6b7468]">
          Exact Checkout Invoices, Paid Restaurant/POS Bills, and Booking Advances included in Total Settled Collections with IST timestamps.
        </p>
      </div>
      <span className="text-xs font-extrabold text-[#14307a] font-mono">
        Total: {formatPaiseToINR(totalPaise)}
      </span>
    </div>
    {entries.length === 0 ? (
      <div className="p-4 text-center text-xs text-[#6b7468]">
        No settled invoices, paid POS bills, or booking advances recorded for {dateLabel}.
      </div>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-neutral-50 text-neutral-600 border-b border-[#e1d8c6]">
            <tr>
              <th className="p-2.5">Date &amp; Time (IST)</th>
              <th className="p-2.5">Source / Type</th>
              <th className="p-2.5">Bill / Ref #</th>
              <th className="p-2.5">Guest / Room / Table</th>
              <th className="p-2.5">Mode</th>
              <th className="p-2.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#e1d8c6]/60 bg-white">
            {entries.map((item) => (
              <tr key={`${item.source}_${item.id}`} className="hover:bg-[#f3ece0]/30">
                <td className="p-2.5 text-neutral-700 whitespace-nowrap font-medium">
                  {item.recordedAt
                    ? new Date(item.recordedAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                        hour12: true
                      })
                    : dateLabel}
                </td>
                <td className="p-2.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      item.source === "invoice"
                        ? "bg-blue-100 text-blue-800"
                        : item.source === "pos_order"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {item.sourceLabel}
                  </span>
                </td>
                <td className="p-2.5 font-mono font-bold text-[#14307a]">{item.reference}</td>
                <td className="p-2.5 text-neutral-800">{item.party || "—"}</td>
                <td className="p-2.5">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[10px] uppercase">
                    {item.paymentMode}
                  </span>
                </td>
                <td className="p-2.5 text-right font-mono font-bold text-emerald-800">
                  {formatPaiseToINR(item.amountPaise)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-[#f3ece0]/60 border-t border-[#e1d8c6] font-bold text-[#14307a]">
              <td colSpan={5} className="p-2.5 text-right">
                Total Settled Collections:
              </td>
              <td className="p-2.5 text-right font-mono">{formatPaiseToINR(totalPaise)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    )}
  </div>
);

export const ReportsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isOwner = String(user?.role || "").toLowerCase() === "owner";
  const isOwnerOrManager = ["owner", "manager"].includes(String(user?.role || "").toLowerCase());
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get("tab") as ReportTab | null;
  const activeTab: ReportTab = paramTab && VALID_TABS.includes(paramTab) ? paramTab : "daily";

  const setActiveTab = (tab: ReportTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  // Date filters (dynamic defaults for current month)
  const todayStr = getTodayIso();
  const [flashDate, setFlashDate] = useState<string>(todayStr);
  const [startDate, setStartDate] = useState<string>(getMonthStartIso());
  const [endDate, setEndDate] = useState<string>(todayStr);

  // Data states
  const [flashReport, setFlashReport] = useState<(DailyFlashReportDTO & {
    hourlyStaysNow?: number;
    hourlyRevenueTodayPaise?: number;
    hourlyRoomHoursToday?: number;
  }) | null>(null);
  const [gstReport, setGstReport] = useState<GstComplianceReportDTO | null>(null);
  const [posReport, setPosReport] = useState<PosAnalyticsDTO | null>(null);
  const [guestRegister, setGuestRegister] = useState<any[]>([]);
  const [outstandingReport, setOutstandingReport] = useState<any | null>(null);
  const [voidsReport, setVoidsReport] = useState<any | null>(null);
  const [closingReport, setClosingReport] = useState<any | null>(null);
  const [hourlyReport, setHourlyReport] = useState<any>(null);
  const [totalSalesReport, setTotalSalesReport] = useState<any | null>(null);
  const [pnlMonth, setPnlMonth] = useState<string>(() => getTodayIso().slice(0, 7));
  const [pnlReport, setPnlReport] = useState<any | null>(null);
  const [checkoutInvoicesReport, setCheckoutInvoicesReport] = useState<any | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceDTO | null>(null);
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [deleteCheckoutTarget, setDeleteCheckoutTarget] = useState<any | null>(null);
  const [deleteCheckoutMode, setDeleteCheckoutMode] = useState<"delete_booking" | "revert_booking">("delete_booking");
  const [deleteCheckoutReason, setDeleteCheckoutReason] = useState("Mistaken checkout entry");
  const [deleteCheckoutBusy, setDeleteCheckoutBusy] = useState(false);
  const [deleteCheckoutErr, setDeleteCheckoutErr] = useState<string | null>(null);
  const [deleteCheckoutBanner, setDeleteCheckoutBanner] = useState<string | null>(null);
  const [excludeReportTarget, setExcludeReportTarget] = useState<ExcludeFromReportTarget | null>(null);

  // Local search filters
  const [registerSearch, setRegisterSearch] = useState<string>("");
  const [gstSearch, setGstSearch] = useState<string>("");
  const [outstandingSearch, setOutstandingSearch] = useState<string>("");
  const [checkoutInvoiceSearch, setCheckoutInvoiceSearch] = useState<string>("");

  const [selectedVaultModal, setSelectedVaultModal] = useState<{
    guestName: string;
    roomNumber: string;
    idType: string;
    idNumberMasked: string;
    rawPath?: string | null;
    croppedPath?: string | null;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Reports Lock (Owner Gmail OTP Gate)
  const [lockStatus, setLockStatus] = useState<ReportsLockStatusDTO | null>(null);
  const [lockLoading, setLockLoading] = useState<boolean>(true);
  const [otpSending, setOtpSending] = useState<boolean>(false);
  const [otpVerifying, setOtpVerifying] = useState<boolean>(false);
  const [lockBusy, setLockBusy] = useState<boolean>(false);
  const [otpCode, setOtpCode] = useState<string>("");
  const [otpFeedback, setOtpFeedback] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const clearCachedReports = () => {
    setFlashReport(null);
    setGstReport(null);
    setPosReport(null);
    setGuestRegister([]);
    setOutstandingReport(null);
    setVoidsReport(null);
    setClosingReport(null);
    setHourlyReport(null);
    setTotalSalesReport(null);
    setPnlReport(null);
    setCheckoutInvoicesReport(null);
    setPreviewInvoice(null);
    setSelectedVaultModal(null);
    setErrorMsg(null);
  };

  const fetchLockStatus = async () => {
    setLockLoading(true);
    try {
      const res = await fetch("/api/v1/reports/lock-status");
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setLockStatus(data);
        if (data.locked) {
          clearCachedReports();
        }
      } else {
        setLockStatus({
          enabled: true,
          locked: true,
          unlockedUntil: null,
          channel: "gmail",
          maskedDestination: "Owner Gmail",
          hasActiveChallenge: false,
          challengeExpiresAt: null,
          resendAvailableAt: null
        });
        setOtpError(data?.error || "Unable to verify Reports security lock status.");
      }
    } catch {
      setLockStatus({
        enabled: true,
        locked: true,
        unlockedUntil: null,
        channel: "gmail",
        maskedDestination: "Owner Gmail",
        hasActiveChallenge: false,
        challengeExpiresAt: null,
        resendAvailableAt: null
      });
      setOtpError("Network error while checking Reports security lock.");
    } finally {
      setLockLoading(false);
    }
  };

  const handleSessionLocked = (nextStatus?: ReportsLockStatusDTO) => {
    clearCachedReports();
    setOtpCode("");
    if (nextStatus) {
      setLockStatus(nextStatus);
    } else {
      void fetchLockStatus();
    }
  };

  useEffect(() => {
    void fetchLockStatus();
  }, []);

  useEffect(() => {
    const needsTicker =
      Boolean(lockStatus?.hasActiveChallenge) ||
      Boolean(lockStatus && !lockStatus.locked && lockStatus.unlockedUntil);
    if (!needsTicker) return;
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockStatus?.hasActiveChallenge, lockStatus?.locked, lockStatus?.unlockedUntil]);

  useEffect(() => {
    if (
      lockStatus &&
      !lockStatus.locked &&
      lockStatus.unlockedUntil &&
      nowTick >= new Date(lockStatus.unlockedUntil).getTime()
    ) {
      handleSessionLocked({
        ...lockStatus,
        locked: true,
        unlockedUntil: null
      });
      setOtpFeedback(null);
      setOtpError("Your Reports unlock session expired. Request a new OTP to continue.");
      void fetchLockStatus();
    }
  }, [nowTick, lockStatus]);

  const handleRequestOtp = async () => {
    setOtpSending(true);
    setOtpError(null);
    setOtpFeedback(null);
    try {
      const res = await fetch("/api/v1/reports/unlock/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOtpError(data?.error || "Failed to send OTP to Owner Gmail.");
        if (res.status === 429) {
          void fetchLockStatus();
        }
        return;
      }
      if (data.alreadyUnlocked && data.lockStatus) {
        setLockStatus(data.lockStatus);
        return;
      }
      setOtpFeedback(data.message || `One-time password sent to ${data.maskedDestination || "Owner Gmail"}.`);
      setLockStatus((prev) => ({
        enabled: prev?.enabled ?? true,
        locked: true,
        unlockedUntil: null,
        channel: "gmail",
        maskedDestination: data.maskedDestination || prev?.maskedDestination || "Owner Gmail",
        hasActiveChallenge: true,
        challengeExpiresAt: data.expiresAt || prev?.challengeExpiresAt || null,
        resendAvailableAt: data.resendAvailableAt || prev?.resendAvailableAt || null
      }));
    } catch {
      setOtpError("Network error while requesting OTP.");
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = otpCode.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleaned)) {
      setOtpError("Enter the 6-digit OTP sent to the Owner's Gmail.");
      return;
    }
    setOtpVerifying(true);
    setOtpError(null);
    try {
      const res = await fetch("/api/v1/reports/unlock/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: cleaned })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.lockStatus) {
        setOtpError(data?.error || "Invalid or expired OTP.");
        return;
      }
      setOtpCode("");
      setOtpFeedback(null);
      setLockStatus(data.lockStatus);
    } catch {
      setOtpError("Network error while verifying OTP.");
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleLockNow = async () => {
    setLockBusy(true);
    try {
      const res = await fetch("/api/v1/reports/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json().catch(() => null);
      setOtpFeedback(null);
      setOtpError(null);
      handleSessionLocked(data?.locked !== undefined ? data : undefined);
    } catch {
      handleSessionLocked();
    } finally {
      setLockBusy(false);
    }
  };

  const fetchJson = async (url: string, label: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(url);
      if (res.status === 423) {
        const lockBody = await res.json().catch(() => ({}));
        setOtpError(lockBody?.error || "Reports section locked. Verify with Owner Gmail OTP.");
        handleSessionLocked(lockBody?.lockStatus);
        return null;
      }
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Failed to load ${label} (HTTP ${res.status})`);
      }
      return await res.json();
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to load ${label}`);
      return null;
    } finally {
      setLoading(false);
    }
  };

  const fetchFlashReport = async () => {
    const data = await fetchJson(`/api/v1/reports/daily-flash?date=${flashDate}`, "Daily Flash Report");
    if (data) setFlashReport(data.report);
  };

  const fetchGstReport = async () => {
    const data = await fetchJson(
      `/api/v1/reports/gst-compliance?startDate=${startDate}&endDate=${endDate}`,
      "GST Compliance Report"
    );
    if (data) setGstReport(data.report);
  };

  const fetchPosReport = async () => {
    const data = await fetchJson(
      `/api/v1/reports/pos-analytics?startDate=${startDate}&endDate=${endDate}`,
      "POS Analytics"
    );
    if (data) setPosReport(data.report || data.analytics);
  };

  const fetchGuestRegister = async () => {
    let url = `/api/v1/reports/guest-register?startDate=${startDate}&endDate=${endDate}`;
    if (registerSearch.trim()) {
      url += `&search=${encodeURIComponent(registerSearch.trim())}`;
    }
    const data = await fetchJson(url, "Guest Register");
    if (data) setGuestRegister(data.register || []);
  };

  const fetchOutstandingFolios = async () => {
    const data = await fetchJson("/api/v1/reports/outstanding-folios", "Outstanding Folios");
    if (data) setOutstandingReport(data.report);
  };

  const fetchVoidsDiscounts = async () => {
    const data = await fetchJson(
      `/api/v1/reports/voids-discounts?startDate=${startDate}&endDate=${endDate}`,
      "Voids & Discounts"
    );
    if (data) setVoidsReport(data.report);
  };

  const fetchDailyClosing = async () => {
    const data = await fetchJson(`/api/v1/reports/daily-closing?date=${flashDate}`, "Daily Closing Report");
    if (data) setClosingReport(data.report);
  };

  const fetchHourlyReport = async () => {
    const data = await fetchJson(
      `/api/v1/reports/hourly-stays?fromDate=${startDate}&toDate=${endDate}`,
      "Hourly Stay Report"
    );
    if (data) setHourlyReport(data);
  };

  const fetchTotalSalesReport = async () => {
    const data = await fetchJson(
      `/api/v1/reports/total-sales?startDate=${startDate}&endDate=${endDate}`,
      "Total Sales Report"
    );
    if (data) setTotalSalesReport(data.report);
  };

  const fetchPnlReport = async () => {
    const data = await fetchJson(
      `/api/v1/reports/pnl?month=${encodeURIComponent(pnlMonth)}`,
      "Monthly Profit & Loss Statement"
    );
    if (data) setPnlReport(data.pnl);
  };

  const fetchCheckoutInvoices = async () => {
    const data = await fetchJson(
      `/api/v1/reports/checkout-invoices?startDate=${startDate}&endDate=${endDate}`,
      "Checkout Invoices"
    );
    if (data) setCheckoutInvoicesReport(data.report);
  };

  const openCheckoutInvoicePreview = async (invoiceId: string) => {
    setLoadingPreviewId(invoiceId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/checkout/invoice/${encodeURIComponent(invoiceId)}`);
      const data = await res.json();
      if (!res.ok || !data.invoice) {
        throw new Error(data.error || "Failed to load checkout invoice details");
      }
      setPreviewInvoice(data.invoice);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to load invoice preview");
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const refreshActiveTab = () => {
    if (activeTab === "daily") fetchFlashReport();
    else if (activeTab === "closing") fetchDailyClosing();
    else if (activeTab === "total_sales") fetchTotalSalesReport();
    else if (activeTab === "pnl") fetchPnlReport();
    else if (activeTab === "checkout_invoices") fetchCheckoutInvoices();
    else if (activeTab === "gst") fetchGstReport();
    else if (activeTab === "pos") fetchPosReport();
    else if (activeTab === "register") fetchGuestRegister();
    else if (activeTab === "outstanding") fetchOutstandingFolios();
    else if (activeTab === "voids") fetchVoidsDiscounts();
    else if (activeTab === "hourly") fetchHourlyReport();
  };

  useEffect(() => {
    if (lockLoading || lockStatus?.locked !== false) return;
    refreshActiveTab();
  }, [lockLoading, lockStatus?.locked, activeTab, flashDate, startDate, endDate, registerSearch, pnlMonth]);

  const filteredCheckoutInvoices = useMemo(() => {
    if (!checkoutInvoicesReport?.invoices) return [];
    const q = checkoutInvoiceSearch.trim().toLowerCase();
    if (!q) return checkoutInvoicesReport.invoices;
    return checkoutInvoicesReport.invoices.filter((inv: any) =>
      [
        inv.invoiceNumber,
        inv.guestName,
        inv.customerMobile,
        inv.customerGstin || "",
        inv.roomNumber || "",
        inv.totalRooms || "",
        inv.paymentMode || ""
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [checkoutInvoicesReport, checkoutInvoiceSearch]);

  const filteredGstInvoices = useMemo(() => {
    if (!gstReport?.invoices) return [];
    const q = gstSearch.trim().toLowerCase();
    if (!q) return gstReport.invoices;
    return gstReport.invoices.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.guestName.toLowerCase().includes(q) ||
        (inv.customerGstin || "").toLowerCase().includes(q) ||
        String(inv.roomNumber || "").toLowerCase().includes(q)
    );
  }, [gstReport, gstSearch]);

  const filteredOutstandingFolios = useMemo(() => {
    if (!outstandingReport?.folios) return [];
    const q = outstandingSearch.trim().toLowerCase();
    if (!q) return outstandingReport.folios;
    return outstandingReport.folios.filter(
      (f: any) =>
        String(f.roomNumber || "").toLowerCase().includes(q) ||
        String(f.guestName || "").toLowerCase().includes(q) ||
        String(f.mobile || "").includes(q)
    );
  }, [outstandingReport, outstandingSearch]);

  const maxPosItemRevenue = useMemo(() => {
    if (!posReport?.topSellingItems?.length) return 0;
    return Math.max(...posReport.topSellingItems.map((i) => i.revenuePaise));
  }, [posReport]);

  return (
    <div className="space-y-6">
      {/* Print-only Executive Header */}
      <div className="hidden print:block border-b-2 border-[#14307a] pb-3 mb-4">
        <h1 className="text-xl font-black text-[#14307a]">
          Hotel Coastal View Manage by Ani's — Executive Report
        </h1>
        <p className="text-xs text-[#6b7468]">
          GSTIN: 19BDJPD6308M1Z9 · Mandarmani, WB · Section:{" "}
          {TAB_CONFIG.find((t) => t.id === activeTab)?.label} · Generated: {todayStr}
        </p>
      </div>

      {/* Top Header & Navigation */}
      <div className="flex justify-between items-start flex-wrap gap-3 print:hidden">
        <div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate("/")}
              className="text-xs text-[#14307a] hover:underline cursor-pointer font-bold"
            >
              ← Back to Dashboard
            </button>
            <span className="text-neutral-400">/</span>
            <span className="text-xs font-semibold text-[#6b7468]">Financial &amp; Operational Reports</span>
          </div>
          <h1 className="text-2xl font-black text-[#14307a] mt-1">
            📊 Executive Reports &amp; Tax Analytics
          </h1>
          <p className="text-xs text-[#6b7468]">
            Hotel Coastal View Manage by Ani's · GSTIN: 19BDJPD6308M1Z9 · Mandarmani, WB
          </p>
        </div>

        {/* Reports Lock Status Pill & Tab Bar (only shown once unlocked) */}
        {!lockLoading && lockStatus && !lockStatus.locked && (
          <div className="flex flex-col items-end gap-2 max-w-full">
            {lockStatus.enabled ? (
              <div className="flex items-center flex-wrap gap-2 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-xl text-[11px] font-bold text-emerald-900">
                <ShieldCheck size={14} className="text-emerald-700" />
                <span>
                  Unlocked
                  {lockStatus.unlockedUntil
                    ? ` · ${(() => {
                        const remSec = Math.max(
                          0,
                          Math.ceil((new Date(lockStatus.unlockedUntil).getTime() - nowTick) / 1000)
                        );
                        const mins = Math.floor(remSec / 60);
                        const secs = remSec % 60;
                        return `${mins}m ${String(secs).padStart(2, "0")}s remaining`;
                      })()}`
                    : " (Owner bypass)"}
                </span>
                <button
                  type="button"
                  onClick={handleLockNow}
                  disabled={lockBusy}
                  className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                >
                  <Lock size={11} />
                  {lockBusy ? "Locking..." : "Lock Now"}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 px-3 py-1 rounded-xl text-[11px] font-semibold text-amber-900">
                <span>Reports Lock Off</span>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => navigate("/settings?tab=reports_security")}
                    className="underline font-bold text-[#14307a] cursor-pointer"
                  >
                    Configure
                  </button>
                )}
              </div>
            )}

            {/* Responsive Tab Bar */}
            <div className="flex items-center flex-wrap gap-1.5 bg-[#f3ece0] p-1.5 rounded-xl border border-[#e1d8c6] max-w-full">
              {loading && (
                <span className="text-[11px] text-[#14307a] font-semibold px-2 animate-pulse">
                  Refreshing...
                </span>
              )}
              {TAB_CONFIG.map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    activeTab === tab.id
                      ? "bg-[#14307a] text-white shadow-xs"
                      : "text-[#14307a] hover:bg-white/70"
                  }`}
                >
                  {tab.icon} {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {lockLoading ? (
        <Card className="p-8 text-center border-[#e1d8c6]">
          <div className="flex flex-col items-center gap-2 text-sm text-[#14307a] font-semibold">
            <Clock size={22} className="animate-spin text-[#14307a]" />
            <span>Checking Reports security lock status...</span>
          </div>
        </Card>
      ) : lockStatus?.locked ? (
        <Card className="max-w-xl mx-auto p-6 border-2 border-[#14307a]/20 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-xl bg-[#14307a] text-white shrink-0">
              <Lock size={22} />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-black text-[#14307a]">
                Reports Section Locked
              </h2>
              <p className="text-xs text-[#6b7468] leading-relaxed">
                Financial analytics, GST returns, guest registers, and invoices are protected. Request a 6-digit One-Time Password (OTP) sent to the Owner&apos;s Gmail to unlock Reports for this session.
              </p>
            </div>
          </div>

          <div className="bg-[#f3ece0]/70 border border-[#e1d8c6] rounded-xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-xs">
              <Mail size={15} className="text-[#14307a]" />
              <span className="font-semibold text-[#6b7468]">Owner Gmail:</span>
              <span className="font-black text-[#14307a] font-mono">
                {lockStatus.maskedDestination}
              </span>
            </div>
            {isOwner && (
              <button
                type="button"
                onClick={() => navigate("/settings?tab=reports_security")}
                className="text-[11px] font-bold text-[#14307a] hover:underline cursor-pointer"
              >
                Manage Lock Settings →
              </button>
            )}
          </div>

          {lockStatus.maskedDestination === "Not configured" && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 px-3.5 py-2.5 rounded-xl text-xs">
              Owner Gmail address is not configured yet. Ask the Owner to set the verified Gmail in Settings → Reports Lock &amp; OTP.
            </div>
          )}

          {otpError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 rounded-xl text-xs font-medium">
              {otpError}
            </div>
          )}

          {otpFeedback && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-3.5 py-2.5 rounded-xl text-xs font-medium">
              {otpFeedback}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            {(() => {
              const resendAtMs = lockStatus.resendAvailableAt
                ? new Date(lockStatus.resendAvailableAt).getTime()
                : 0;
              const waitSec = resendAtMs > nowTick ? Math.ceil((resendAtMs - nowTick) / 1000) : 0;
              return (
                <Button
                  type="button"
                  onClick={handleRequestOtp}
                  disabled={
                    otpSending ||
                    waitSec > 0 ||
                    lockStatus.maskedDestination === "Not configured"
                  }
                >
                  <Mail size={14} className="mr-1.5" />
                  {otpSending
                    ? "Sending OTP..."
                    : waitSec > 0
                    ? `Resend OTP in ${waitSec}s`
                    : lockStatus.hasActiveChallenge
                    ? "Resend OTP to Owner Gmail"
                    : "Send OTP to Owner Gmail"}
                </Button>
              );
            })()}

            {lockStatus.hasActiveChallenge && lockStatus.challengeExpiresAt && (
              <span className="text-[11px] font-semibold text-[#6b7468]">
                {(() => {
                  const expSec = Math.max(
                    0,
                    Math.ceil((new Date(lockStatus.challengeExpiresAt).getTime() - nowTick) / 1000)
                  );
                  if (expSec <= 0) return "Current OTP expired — request a new one.";
                  const m = Math.floor(expSec / 60);
                  const s = expSec % 60;
                  return `OTP expires in ${m}m ${String(s).padStart(2, "0")}s`;
                })()}
              </span>
            )}
          </div>

          <form onSubmit={handleVerifyOtp} className="space-y-3 pt-2 border-t border-[#e1d8c6]">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-[#14307a] flex items-center gap-1.5">
                <KeyRound size={13} />
                Enter 6-Digit Owner Gmail OTP
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                    if (otpError) setOtpError(null);
                  }}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#d6cbb6] bg-white text-center font-mono text-lg tracking-[0.35em] font-black text-[#14307a] focus:outline-none focus:ring-2 focus:ring-[#14307a]"
                />
                <Button
                  type="submit"
                  disabled={otpVerifying || otpCode.length !== 6}
                >
                  {otpVerifying ? "Verifying..." : "Unlock Reports"}
                </Button>
              </div>
            </label>
            <p className="text-[11px] text-[#6b7468]">
              Unlocks only your current browser session and automatically re-locks when the timer expires, when you click &quot;Lock Now&quot;, or when you sign out.
            </p>
          </form>
        </Card>
      ) : (
        <>
      {/* Error Alert Banner */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl flex items-center justify-between gap-3 text-xs print:hidden">
          <span>
            <b>Unable to load report:</b> {errorMsg}
          </span>
          <Button size="sm" variant="secondary" onClick={refreshActiveTab}>
            Retry
          </Button>
        </div>
      )}

      {/* TAB 1: DAILY MANAGER FLASH REPORT */}
      {activeTab === "daily" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4 print:hidden">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-[#14307a]">Select Report Date:</span>
                <input
                  type="date"
                  value={flashDate}
                  onChange={(e) => setFlashDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-3 py-1 text-xs font-semibold"
                />
                <button
                  type="button"
                  onClick={() => setFlashDate(todayStr)}
                  className="px-2 py-1 rounded text-[11px] font-semibold bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] cursor-pointer"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setFlashDate(shiftDaysIso(-1))}
                  className="px-2 py-1 rounded text-[11px] font-semibold bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] cursor-pointer"
                >
                  Yesterday
                </button>
                <Button size="sm" variant="muted" onClick={fetchFlashReport}>
                  🔄 Refresh
                </Button>
              </div>
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                🖨️ Print Flash Report
              </Button>
            </div>

            {flashReport ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile
                    label="Occupancy Rate"
                    value={`${flashReport.occupancyPercent}%`}
                    subtext={`${flashReport.occupiedRooms} / ${flashReport.totalRooms} rooms`}
                  />
                  <StatTile
                    label="Average Daily Rate (ADR)"
                    value={formatPaiseToINR(flashReport.adrPaise)}
                    subtext="Per occupied room"
                  />
                  <StatTile
                    label="RevPAR"
                    value={formatPaiseToINR(flashReport.revparPaise)}
                    subtext="Revenue per available room"
                  />
                  <StatTile
                    label="Total Day Revenue"
                    value={formatPaiseToINR(flashReport.revenue.totalRevenuePaise)}
                    subtext={`Collected: ${formatPaiseToINR(flashReport.collections.totalCollectionsPaise)} · Pending: ${formatPaiseToINR(
                      Math.max(0, flashReport.revenue.totalRevenuePaise - flashReport.collections.totalCollectionsPaise)
                    )}`}
                    highlight
                  />
                </div>

                {/* Room Status Strip */}
                <div className="bg-white p-3 rounded-xl border border-[#e1d8c6] space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-[#14307a]">Room Inventory Snapshot</span>
                    <span className="text-[#6b7468]">
                      Available: <b>{flashReport.availableRooms}</b> · Occupied:{" "}
                      <b>{flashReport.occupiedRooms}</b> · Dirty: <b>{flashReport.dirtyRooms}</b> ·
                      Maint/Blocked: <b>{flashReport.maintenanceRooms}</b>
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-neutral-100 overflow-hidden flex">
                    {flashReport.totalRooms > 0 && (
                      <>
                        <div
                          className="bg-[#14307a]"
                          style={{ width: `${(flashReport.occupiedRooms / flashReport.totalRooms) * 100}%` }}
                          title={`Occupied: ${flashReport.occupiedRooms}`}
                        />
                        <div
                          className="bg-emerald-500"
                          style={{ width: `${(flashReport.availableRooms / flashReport.totalRooms) * 100}%` }}
                          title={`Available: ${flashReport.availableRooms}`}
                        />
                        <div
                          className="bg-amber-400"
                          style={{ width: `${(flashReport.dirtyRooms / flashReport.totalRooms) * 100}%` }}
                          title={`Dirty: ${flashReport.dirtyRooms}`}
                        />
                        <div
                          className="bg-rose-400"
                          style={{ width: `${(flashReport.maintenanceRooms / flashReport.totalRooms) * 100}%` }}
                          title={`Maintenance/Blocked: ${flashReport.maintenanceRooms}`}
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* 2-column detail grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-[#f3ece0] p-4 rounded-xl border border-[#e1d8c6] space-y-3">
                    <b className="text-sm font-bold text-[#14307a] block border-b border-[#e1d8c6] pb-1.5">
                      💵 Revenue Stream Breakdown (Paise Accurate)
                    </b>
                    <ShareBar
                      label={`Room Accommodation (${flashReport.totalRooms} Rooms)`}
                      amountPaise={flashReport.revenue.roomAccommodationPaise}
                      totalPaise={flashReport.revenue.totalRevenuePaise}
                      colorClass="bg-[#14307a]"
                    />
                    <ShareBar
                      label="Restaurant & Food Service"
                      amountPaise={flashReport.revenue.restaurantFoodPaise}
                      totalPaise={flashReport.revenue.totalRevenuePaise}
                      colorClass="bg-emerald-600"
                    />
                    <ShareBar
                      label="Extra Services (Bed, Driver Room, Misc)"
                      amountPaise={flashReport.revenue.extraChargesPaise}
                      totalPaise={flashReport.revenue.totalRevenuePaise}
                      colorClass="bg-amber-500"
                    />
                    <div className="flex justify-between text-xs font-bold text-[#14307a] pt-2 border-t border-[#e1d8c6]">
                      <span>Total Generated Revenue:</span>
                      <span className="font-mono text-sm">
                        {formatPaiseToINR(flashReport.revenue.totalRevenuePaise)}
                      </span>
                    </div>
                  </div>

                  <div className="bg-[#f3ece0] p-4 rounded-xl border border-[#e1d8c6] space-y-3">
                    <b className="text-sm font-bold text-[#14307a] block border-b border-[#e1d8c6] pb-1.5">
                      🏦 Realized Collections by Mode
                    </b>
                    <ShareBar
                      label="Cash In Hand"
                      amountPaise={flashReport.collections.cashPaise}
                      totalPaise={flashReport.collections.totalCollectionsPaise}
                      colorClass="bg-emerald-600"
                    />
                    <ShareBar
                      label="UPI / QR Digital"
                      amountPaise={flashReport.collections.upiPaise}
                      totalPaise={flashReport.collections.totalCollectionsPaise}
                      colorClass="bg-[#14307a]"
                    />
                    <ShareBar
                      label="Card POS Terminal"
                      amountPaise={flashReport.collections.cardPaise}
                      totalPaise={flashReport.collections.totalCollectionsPaise}
                      colorClass="bg-indigo-500"
                    />
                    <div className="flex justify-between text-xs font-bold text-[#14307a] pt-2 border-t border-[#e1d8c6]">
                      <span>Total Settled Collections:</span>
                      <span className="font-mono text-sm">
                        {formatPaiseToINR(flashReport.collections.totalCollectionsPaise)}
                      </span>
                    </div>
                  </div>
                </div>

                <SettledCollectionsTable
                  entries={flashReport.collectionEntries}
                  totalPaise={flashReport.collections.totalCollectionsPaise}
                  dateLabel={flashReport.date}
                />

                {/* Operations & Hourly Stays Footnote */}
                <div className="bg-white p-3 rounded-xl border border-[#e1d8c6] text-xs grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-center text-[#6b7468]">
                  <div><b>Active Stays:</b> {flashReport.staysCount.activeStays}</div>
                  <div><b>Check-ins:</b> {flashReport.staysCount.checkinsToday}</div>
                  <div><b>Check-outs:</b> {flashReport.staysCount.checkoutsToday}</div>
                  <div><b>Rooms to Clean:</b> {flashReport.dirtyRooms}</div>
                  <div><b>Hourly Active:</b> {flashReport.hourlyStaysNow ?? 0}</div>
                  <div>
                    <b>Hourly Rev:</b>{" "}
                    {formatPaiseToINR(flashReport.hourlyRevenueTodayPaise || 0)}
                    {flashReport.hourlyRoomHoursToday ? ` (${flashReport.hourlyRoomHoursToday}h)` : ""}
                  </div>
                </div>
              </div>
            ) : (
              !loading && <p className="text-xs text-[#6b7468] py-4 text-center">No daily flash data loaded.</p>
            )}
          </Card>
        </div>
      )}

      {/* TAB: COMBINED TOTAL SALES */}
      {activeTab === "total_sales" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4 print:hidden">
              <DateRangeBar
                label="Sales Period:"
                startDate={startDate}
                endDate={endDate}
                onStartChange={setStartDate}
                onEndChange={setEndDate}
                onRefresh={fetchTotalSalesReport}
                includeAllTime
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/total-sales/export-csv?startDate=${startDate}&endDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📥 Export Total Sales CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print Total Sales
                </Button>
              </div>
            </div>

            {totalSalesReport ? (
              <div className="space-y-4">
                {totalSalesReport.excludedSummary && totalSalesReport.excludedSummary.count > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{totalSalesReport.excludedSummary.count}</strong> checked-out bill(s) totaling{" "}
                      <strong>{formatPaiseToINR(totalSalesReport.excludedSummary.totalPaise)}</strong> are currently
                      excluded from Total Sales &amp; financial reports.
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab("checkout_invoices")}
                      className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold"
                    >
                      Review in Checkout Invoices
                    </button>
                  </div>
                )}
                {/* Grand Total Hero Banner */}
                <div className="p-4 rounded-xl border border-[#14307a]/20 bg-gradient-to-r from-[#14307a] to-[#1e40af] text-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                      Combined Total Sales (Incl. GST — Hotel Invoices + Direct POS + Open Room Service)
                    </div>
                    <div className="text-3xl font-black mt-1">
                      {formatPaiseToINR(totalSalesReport.combined.grandTotalSalesPaise)}
                    </div>
                    <div className="text-xs text-blue-100 mt-1">
                      Before GST (Taxable):{" "}
                      <strong>{formatPaiseToINR(totalSalesReport.combined.totalTaxableRevenuePaise)}</strong>
                      {" + "}
                      Total GST (Invoices + POS):{" "}
                      <strong>{formatPaiseToINR(totalSalesReport.combined.totalGstCollectedPaise)}</strong>
                      {" = "}
                      <strong>{formatPaiseToINR(totalSalesReport.combined.grandTotalSalesPaise)}</strong>
                    </div>
                  </div>
                  <div className="text-left sm:text-right text-xs text-blue-100 space-y-0.5">
                    <div>
                      Invoices: <strong>{totalSalesReport.hotelInvoices.count}</strong>
                    </div>
                    <div>
                      Direct POS Orders: <strong>{totalSalesReport.directPos.count}</strong>
                    </div>
                    <div>
                      Open Room Service: <strong>{totalSalesReport.roomService.openUnbilledCount}</strong>
                    </div>
                  </div>
                </div>

                {/* 4 Breakdown Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-blue-50 p-4 rounded-xl border border-blue-200">
                    <b className="text-xs uppercase text-blue-900 block mb-1">
                      Hotel Check-Out Invoices ({totalSalesReport.hotelInvoices.count})
                    </b>
                    <div className="text-2xl font-black text-[#14307a]">
                      {formatPaiseToINR(totalSalesReport.hotelInvoices.grandTotalPaise)}
                    </div>
                    <div className="text-[11px] text-blue-800 mt-1">
                      Rooms: {formatPaiseToINR(totalSalesReport.hotelInvoices.accommodationTaxablePaise)} · Billed Food:{" "}
                      {formatPaiseToINR(totalSalesReport.hotelInvoices.billedFoodTaxablePaise)} · GST:{" "}
                      {formatPaiseToINR(totalSalesReport.hotelInvoices.totalGstPaise)}
                    </div>
                  </div>

                  <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200">
                    <b className="text-xs uppercase text-emerald-900 block mb-1">
                      Direct Dine-In &amp; Takeaway POS ({totalSalesReport.directPos.count})
                    </b>
                    <div className="text-2xl font-black text-emerald-800">
                      {formatPaiseToINR(totalSalesReport.directPos.revenuePaise)}
                    </div>
                    <div className="text-[11px] text-emerald-800 mt-1">
                      Before GST: {formatPaiseToINR(totalSalesReport.directPos.taxablePaise || 0)} · GST:{" "}
                      {formatPaiseToINR(totalSalesReport.directPos.gstPaise || 0)}
                    </div>
                  </div>

                  <div className="bg-amber-50 p-4 rounded-xl border border-amber-200">
                    <b className="text-xs uppercase text-amber-900 block mb-1">
                      Open Room Service ({totalSalesReport.roomService.openUnbilledCount})
                    </b>
                    <div className="text-2xl font-black text-amber-900">
                      {formatPaiseToINR(totalSalesReport.roomService.openUnbilledPaise)}
                    </div>
                    <div className="text-[11px] text-amber-800 mt-1">
                      In-room orders not yet checked out (avoids double-counting invoiced room food)
                    </div>
                  </div>

                  <div className="bg-purple-50 p-4 rounded-xl border border-purple-200">
                    <b className="text-xs uppercase text-purple-900 block mb-1">
                      All F&amp;B Orders Total ({totalSalesReport.directPos.count + totalSalesReport.roomService.totalCount})
                    </b>
                    <div className="text-2xl font-black text-purple-900">
                      {formatPaiseToINR(totalSalesReport.combined.totalFoodAndBeveragePaise)}
                    </div>
                    <div className="text-[11px] text-purple-800 mt-1">
                      Direct POS + all Room Service orders combined
                    </div>
                  </div>
                </div>

                {/* Revenue Share Bars */}
                <div className="p-4 rounded-xl border border-[#e1d8c6] bg-[#faf8f4] space-y-2.5">
                  <div className="text-xs font-bold uppercase text-[#14307a]">Revenue Mix</div>
                  <ShareBar
                    label={`Hotel Check-Out Invoices (${totalSalesReport.hotelInvoices.count})`}
                    amountPaise={totalSalesReport.hotelInvoices.grandTotalPaise}
                    totalPaise={totalSalesReport.combined.grandTotalSalesPaise}
                    colorClass="bg-[#14307a]"
                  />
                  <ShareBar
                    label={`Direct Dine-In & Takeaway POS (${totalSalesReport.directPos.count})`}
                    amountPaise={totalSalesReport.directPos.revenuePaise}
                    totalPaise={totalSalesReport.combined.grandTotalSalesPaise}
                    colorClass="bg-[#2fa36b]"
                  />
                  {totalSalesReport.roomService.openUnbilledPaise > 0 && (
                    <ShareBar
                      label={`Open Unbilled Room Service (${totalSalesReport.roomService.openUnbilledCount})`}
                      amountPaise={totalSalesReport.roomService.openUnbilledPaise}
                      totalPaise={totalSalesReport.combined.grandTotalSalesPaise}
                      colorClass="bg-amber-600"
                    />
                  )}
                </div>

                {/* Day-by-Day Combined Sales Table */}
                <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
                  <b className="text-xs uppercase text-[#14307a] p-3 block bg-[#f3ece0] border-b border-[#e1d8c6]">
                    📅 Day-by-Day Combined Sales Breakdown
                  </b>
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                      <tr>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5 text-center">Invoices</th>
                        <th className="p-2.5 text-right">Hotel Invoices</th>
                        <th className="p-2.5 text-center">POS Orders</th>
                        <th className="p-2.5 text-right">Direct POS Sales</th>
                        <th className="p-2.5 text-right">Open Room Service</th>
                        <th className="p-2.5 text-right font-bold text-[#14307a]">Daily Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {totalSalesReport.dailyBreakdown.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-6 text-center text-[#6b7468]">
                            No sales recorded for {startDate} to {endDate}.
                          </td>
                        </tr>
                      ) : (
                        totalSalesReport.dailyBreakdown.map((row: any) => (
                          <tr key={row.date} className="hover:bg-neutral-50">
                            <td className="p-2.5 font-mono font-semibold text-neutral-800">{row.date}</td>
                            <td className="p-2.5 text-center">{row.hotelInvoicesCount}</td>
                            <td className="p-2.5 text-right font-mono">{formatPaiseToINR(row.hotelInvoicesPaise)}</td>
                            <td className="p-2.5 text-center">{row.directPosCount}</td>
                            <td className="p-2.5 text-right font-mono text-emerald-800">
                              {formatPaiseToINR(row.directPosPaise)}
                            </td>
                            <td className="p-2.5 text-right font-mono text-amber-800">
                              {formatPaiseToINR(row.openRoomServicePaise)}
                            </td>
                            <td className="p-2.5 text-right font-mono font-black text-[#14307a]">
                              {formatPaiseToINR(row.totalSalesPaise)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              !loading && <p className="text-xs text-[#6b7468] py-4 text-center">No sales data loaded.</p>
            )}
          </Card>
        </div>
      )}

      {/* TAB: MONTHLY PROFIT & LOSS STATEMENT (MOVED FROM EXPENSES BEHIND OTP LOCK) */}
      {activeTab === "pnl" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4 print:hidden">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-[#14307a]">Statement Month:</span>
                <input
                  type="month"
                  value={pnlMonth}
                  onChange={(e) => setPnlMonth(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#d6cbb6] bg-white text-xs font-bold text-[#14307a]"
                />
                <Button size="sm" variant="secondary" onClick={fetchPnlReport}>
                  Refresh
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/pnl/export-csv?month=${encodeURIComponent(pnlMonth)}`,
                      "_blank"
                    )
                  }
                >
                  📥 Export P&amp;L / GST CSV
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#14307a] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/pnl/export-pdf?month=${encodeURIComponent(pnlMonth)}`,
                      "_blank"
                    )
                  }
                >
                  📄 Export P&amp;L / GST PDF
                </Button>
              </div>
            </div>

            {pnlReport ? (
              <div className="space-y-5">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile
                    label="Monthly Revenue (Excl. GST)"
                    value={formatPaiseToINR(pnlReport.revenue.totalRevenuePaise)}
                    subtext={`${pnlReport.revenue.invoicesCount} invoices`}
                  />
                  <StatTile
                    label="Total Operating Expenses"
                    value={formatPaiseToINR(pnlReport.expenses.totalExpensesPaise)}
                    subtext={`${pnlReport.expenses.count} expense entries`}
                  />
                  <StatTile
                    label="Net Profit / Loss"
                    value={formatPaiseToINR(pnlReport.netProfitPaise)}
                    subtext={pnlReport.netProfitPaise >= 0 ? "Net surplus" : "Net deficit"}
                    highlight
                  />
                  <StatTile
                    label="Net GST Payable"
                    value={formatPaiseToINR(pnlReport.gstSummary.netGstPayablePaise)}
                    subtext={`Output ${formatPaiseToINR(pnlReport.gstSummary.outputGstPaise)} − ITC ${formatPaiseToINR(pnlReport.gstSummary.inputGstPaise)}`}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="border border-[#e1d8c6] rounded-xl p-4 space-y-2.5 bg-white">
                    <b className="text-[#14307a] uppercase tracking-wider block">
                      Revenue by Category ({pnlReport.revenue.invoicesCount} invoices
                      {pnlReport.revenue.directPosOrdersCount
                        ? ` + ${pnlReport.revenue.directPosOrdersCount} POS orders`
                        : ""}
                      )
                    </b>
                    <div className="flex justify-between">
                      <span>Accommodation (Taxable):</span>
                      <b className="font-mono">{formatPaiseToINR(pnlReport.revenue.accommodationPaise)}</b>
                    </div>
                    <div className="flex justify-between">
                      <span>Restaurant &amp; F&amp;B (Taxable — Invoices + Direct POS):</span>
                      <b className="font-mono">{formatPaiseToINR(pnlReport.revenue.restaurantPaise)}</b>
                    </div>
                    <div className="flex justify-between">
                      <span>Other / Extras:</span>
                      <b className="font-mono">{formatPaiseToINR(pnlReport.revenue.extrasPaise)}</b>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[#e1d8c6] font-bold text-sm">
                      <span>Total Revenue (Before GST):</span>
                      <span className="font-mono text-[#14307a]">
                        {formatPaiseToINR(pnlReport.revenue.totalRevenuePaise)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-[#6b7468]">
                      <span>+ Output GST (Invoices + POS):</span>
                      <span className="font-mono">{formatPaiseToINR(pnlReport.gstSummary.outputGstPaise)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-emerald-800 bg-emerald-50 px-2.5 py-1.5 rounded">
                      <span>Gross Total Collected (With GST):</span>
                      <span className="font-mono">
                        {formatPaiseToINR(
                          pnlReport.revenue.totalRevenuePaise + pnlReport.gstSummary.outputGstPaise
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="border border-[#e1d8c6] rounded-xl p-4 space-y-2.5 bg-white">
                    <b className="text-[#14307a] uppercase tracking-wider block">
                      GST Summary (Output vs Input ITC)
                    </b>
                    <div className="flex justify-between">
                      <span>Output GST (Invoices + Direct POS):</span>
                      <b className="font-mono">{formatPaiseToINR(pnlReport.gstSummary.outputGstPaise)}</b>
                    </div>
                    <div className="flex justify-between text-emerald-700">
                      <span>Less: Input Tax Credit (Paid on Expenses):</span>
                      <b className="font-mono">-{formatPaiseToINR(pnlReport.gstSummary.inputGstPaise)}</b>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[#e1d8c6] font-bold text-sm">
                      <span>Net GST Payable:</span>
                      <span className="font-mono text-amber-700">
                        {formatPaiseToINR(pnlReport.gstSummary.netGstPayablePaise)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="border border-[#e1d8c6] rounded-xl overflow-hidden">
                  <div className="bg-[#f3ece0] px-4 py-2.5 border-b border-[#e1d8c6] text-xs font-bold text-[#14307a]">
                    Expenses by Category ({pnlReport.expenses.count} entries) — {pnlReport.month}
                  </div>
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#14307a] text-white">
                      <tr>
                        <th className="py-2 px-4">Category</th>
                        <th className="py-2 px-4 text-center">Entries</th>
                        <th className="py-2 px-4 text-right">Input GST</th>
                        <th className="py-2 px-4 text-right">Total Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {pnlReport.expenses.byCategory.map((c: any) => (
                        <tr key={c.categoryId}>
                          <td className="py-2.5 px-4 font-semibold">{c.categoryName}</td>
                          <td className="py-2.5 px-4 text-center font-mono">{c.count}</td>
                          <td className="py-2.5 px-4 text-right font-mono text-emerald-700">
                            {formatPaiseToINR(c.gstPaise)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-rose-700">
                            {formatPaiseToINR(c.amountPaise)}
                          </td>
                        </tr>
                      ))}
                      {pnlReport.expenses.byCategory.length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-[#6b7468]">
                            No expenses recorded for {pnlReport.month}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              !loading && <p className="text-xs text-[#6b7468] py-4 text-center">No P&amp;L data loaded.</p>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: GST & TAX COMPLIANCE REPORT */}
      {activeTab === "gst" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4 print:hidden">
              <DateRangeBar
                label="Tax Period:"
                startDate={startDate}
                endDate={endDate}
                onStartChange={setStartDate}
                onEndChange={setEndDate}
                onRefresh={fetchGstReport}
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/gst-compliance/export-csv?startDate=${startDate}&endDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📥 Export GSTR-1 CSV
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#14307a] hover:bg-[#0f245c] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/gst-compliance/export-pdf?startDate=${startDate}&endDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📄 Export Accountant PDF
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print Tax Summary
                </Button>
              </div>
            </div>

            {gstReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="bg-[#eff6ff] p-3.5 rounded-xl border border-blue-200">
                    <b className="text-xs uppercase text-blue-900 block mb-1">Accommodation (&lt;= ₹7,000: 5% | &gt; ₹7,000: 18% GST)</b>
                    <div className="text-lg font-bold font-mono text-blue-950">
                      {formatPaiseToINR(gstReport.totals.accommodationTaxablePaise)}
                    </div>
                    <div className="text-[11px] text-blue-700 mt-1">
                      GST: {formatPaiseToINR(gstReport.totals.accommodationGstPaise)} (CGST + SGST)
                    </div>
                  </div>

                  <div className="bg-[#f0fdf4] p-3.5 rounded-xl border border-emerald-200">
                    <b className="text-xs uppercase text-emerald-900 block mb-1">Restaurant Food (5% GST)</b>
                    <div className="text-lg font-bold font-mono text-emerald-950">
                      {formatPaiseToINR(gstReport.totals.foodTaxablePaise)}
                    </div>
                    <div className="text-[11px] text-emerald-700 mt-1">
                      GST: {formatPaiseToINR(gstReport.totals.foodGstPaise)} (CGST 2.5% + SGST 2.5%)
                    </div>
                  </div>

                  <div className="bg-[#fdf2f8] p-3.5 rounded-xl border border-pink-200">
                    <b className="text-xs uppercase text-pink-900 block mb-1">Total Tax Liability &amp; Invoiced</b>
                    <div className="text-lg font-bold font-mono text-pink-950">
                      {formatPaiseToINR(gstReport.totals.grandTotalPaise)}
                    </div>
                    <div className="text-[11px] text-pink-700 mt-1">
                      Total Tax: {formatPaiseToINR(gstReport.totals.totalGstPaise)} across {gstReport.invoicesCount} invoices
                    </div>
                  </div>
                </div>

                {/* Search Invoices */}
                <div className="flex items-center justify-between flex-wrap gap-2 print:hidden">
                  <input
                    type="text"
                    placeholder="Filter invoices by invoice #, guest name, GSTIN, or room..."
                    value={gstSearch}
                    onChange={(e) => setGstSearch(e.target.value)}
                    className="w-full max-w-md bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg px-3 py-1.5 text-xs focus:outline-hidden focus:bg-white"
                  />
                  <span className="text-[11px] text-[#6b7468]">
                    Showing <b>{filteredGstInvoices.length}</b> of {gstReport.invoices.length} invoices
                  </span>
                </div>

                {/* Invoices Table */}
                <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#14307a] text-white">
                      <tr>
                        <th className="p-2.5">Invoice #</th>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Guest / Company</th>
                        <th className="p-2.5">Room</th>
                        <th className="p-2.5 text-right">Room Taxable</th>
                        <th className="p-2.5 text-right">Food (5%)</th>
                        <th className="p-2.5 text-right">CGST</th>
                        <th className="p-2.5 text-right">SGST</th>
                        <th className="p-2.5 text-right">Grand Total</th>
                        <th className="p-2.5 text-center">Mode</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {filteredGstInvoices.map((inv) => (
                        <tr key={inv.invoiceId} className="hover:bg-amber-50/40">
                          <td className="p-2.5 font-mono font-bold text-[#14307a]">{inv.invoiceNumber}</td>
                          <td className="p-2.5 text-neutral-600">{inv.invoiceDate}</td>
                          <td className="p-2.5">
                            <div className="font-medium">{inv.guestName}</div>
                            {inv.customerGstin && (
                              <div className="text-[10px] font-mono text-blue-700">GSTIN: {inv.customerGstin}</div>
                            )}
                          </td>
                          <td className="p-2.5 text-neutral-600">{inv.roomNumber}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(inv.accommodationTaxablePaise)}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(inv.foodTaxablePaise)}</td>
                          <td className="p-2.5 text-right font-mono text-neutral-600">{formatPaiseToINR(inv.cgstPaise)}</td>
                          <td className="p-2.5 text-right font-mono text-neutral-600">{formatPaiseToINR(inv.sgstPaise)}</td>
                          <td className="p-2.5 text-right font-mono font-bold text-[#14307a]">
                            {formatPaiseToINR(inv.totalInvoicePaise)}
                          </td>
                          <td className="p-2.5 text-center">
                            <span className="text-[10px] bg-neutral-100 uppercase px-1.5 py-0.5 rounded font-bold">
                              {inv.settlementMode || "Cash"}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {filteredGstInvoices.length === 0 && (
                        <tr>
                          <td colSpan={10} className="p-6 text-center text-neutral-500">
                            No tax invoices found matching the criteria.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {gstReport.invoices.length > 0 && (
                      <tfoot className="bg-[#f3ece0] font-bold text-[#14307a] border-t-2 border-[#e1d8c6]">
                        <tr>
                          <td colSpan={4} className="p-2.5">PERIOD TOTALS ({gstReport.invoicesCount} invoices)</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(gstReport.totals.accommodationTaxablePaise)}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(gstReport.totals.foodTaxablePaise)}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(gstReport.totals.cgstPaise)}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(gstReport.totals.sgstPaise)}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(gstReport.totals.grandTotalPaise)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            )}
          </Card>
          <TaxTreatmentReportPanel
            fromDate={startDate}
            toDate={endDate}
            onLocked={() => handleSessionLocked()}
          />
        </div>
      )}

      {/* TAB 3: RESTAURANT & POS ANALYTICS */}
      {activeTab === "pos" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4 print:hidden">
              <DateRangeBar
                startDate={startDate}
                endDate={endDate}
                onStartChange={setStartDate}
                onEndChange={setEndDate}
                onRefresh={fetchPosReport}
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/pos-analytics/export-csv?startDate=${startDate}&endDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📥 Export POS CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print POS Report
                </Button>
              </div>
            </div>

            {posReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <StatTile
                    label="Total F&B Orders"
                    value={posReport.totalOrdersCount}
                    subtext="Kitchen tickets generated"
                  />
                  <StatTile
                    label="Room Service Sales"
                    value={formatPaiseToINR(posReport.roomServiceRevenuePaise)}
                    subtext={`${posReport.roomServiceCount} in-room orders`}
                  />
                  <StatTile
                    label="Direct Dine-In Sales"
                    value={formatPaiseToINR(posReport.directDineInRevenuePaise)}
                    subtext={
                      (posReport.openTableOrdersCount ?? 0) > 0
                        ? `${posReport.directDineInCount} settled · +${posReport.openTableOrdersCount} open (${formatPaiseToINR(posReport.openTableOrdersPaise || 0)})`
                        : `${posReport.directDineInCount} settled bills (table/takeaway)`
                    }
                  />
                  <StatTile
                    label="Billed Room / Group Food"
                    value={formatPaiseToINR((posReport as any).billedInvoiceFoodGrossPaise || 0)}
                    subtext={`Taxable: ${formatPaiseToINR((posReport as any).billedInvoiceFoodTaxablePaise || 0)} + GST: ${formatPaiseToINR((posReport as any).billedInvoiceFoodGstPaise || 0)}`}
                  />
                  <StatTile
                    label="Total Restaurant Sales"
                    value={formatPaiseToINR(posReport.totalRevenuePaise)}
                    subtext={`Taxable: ${formatPaiseToINR((posReport as any).totalTaxableRevenuePaise || 0)} + GST: ${formatPaiseToINR((posReport as any).totalGstPaise || 0)}`}
                    highlight
                  />
                </div>

                {(posReport.openTableOrders?.length ?? 0) > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-amber-300 bg-amber-50/40">
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-100/80 px-3 py-2 border-b border-amber-200">
                      <div>
                        <b className="text-xs uppercase text-amber-900">
                          ⏳ Open / Unsettled Direct Orders ({posReport.openTableOrdersCount}) — Total: {formatPaiseToINR(posReport.openTableOrdersPaise || 0)}
                        </b>
                        <p className="text-[11px] text-amber-800">
                          These orders are not settled yet, so they are excluded from Direct Dine-In Sales &amp; Settlement Bills History until settled.
                        </p>
                      </div>
                    </div>
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-amber-50 text-amber-900 border-b border-amber-200">
                        <tr>
                          <th className="p-2.5">Order / KOT #</th>
                          <th className="p-2.5">Table / Channel</th>
                          <th className="p-2.5">Date &amp; Time</th>
                          <th className="p-2.5">Items</th>
                          <th className="p-2.5">Status</th>
                          <th className="p-2.5 text-right">Amount</th>
                          <th className="p-2.5 text-center print:hidden">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-200/70 bg-white">
                        {posReport.openTableOrders!.map((ord) => (
                          <tr key={ord.id} className="hover:bg-amber-50/40">
                            <td className="p-2.5 font-mono font-bold text-[#14307a]">{ord.orderNumber}</td>
                            <td className="p-2.5 font-semibold">
                              {ord.tableNumber ? formatTableLabel(ord.tableNumber) : ord.targetType}
                            </td>
                            <td className="p-2.5 text-neutral-600 whitespace-nowrap">
                              {new Date(ord.createdAt).toLocaleString("en-IN", {
                                timeZone: "Asia/Kolkata",
                                day: "2-digit",
                                month: "short",
                                hour: "2-digit",
                                minute: "2-digit"
                              })}
                            </td>
                            <td className="p-2.5 text-neutral-700 max-w-xs truncate" title={ord.itemsSummary}>
                              {ord.itemsSummary}
                            </td>
                            <td className="p-2.5">
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                {ord.status} · {ord.paymentStatus}
                              </span>
                            </td>
                            <td className="p-2.5 text-right font-mono font-bold text-amber-900">
                              {formatPaiseToINR(ord.totalPaise)}
                            </td>
                            <td className="p-2.5 text-center whitespace-nowrap print:hidden">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!window.confirm(`Settle ${ord.orderNumber} (${formatPaiseToINR(ord.totalPaise)}) as Cash?`)) return;
                                    const res = await fetch(`/api/v1/orders/${ord.id}/settle`, {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ paymentMode: "cash" })
                                    });
                                    if (res.ok) fetchPosReport();
                                  }}
                                  className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Settle Cash
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!window.confirm(`Settle ${ord.orderNumber} (${formatPaiseToINR(ord.totalPaise)}) as UPI?`)) return;
                                    const res = await fetch(`/api/v1/orders/${ord.id}/settle`, {
                                      method: "POST",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ paymentMode: "upi" })
                                    });
                                    if (res.ok) fetchPosReport();
                                  }}
                                  className="px-2 py-1 rounded bg-[#14307a] hover:bg-[#0f245c] text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Settle UPI
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!window.confirm(`Cancel open order ${ord.orderNumber} (${formatPaiseToINR(ord.totalPaise)})?`)) return;
                                    const res = await fetch(`/api/v1/orders/${ord.id}/status`, {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({ status: "cancelled" })
                                    });
                                    if (res.ok) fetchPosReport();
                                  }}
                                  className="px-2 py-1 rounded bg-rose-100 hover:bg-rose-200 text-rose-800 text-[10px] font-bold cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="overflow-x-auto rounded-xl border border-[#e1d8c6] mt-4">
                  <b className="text-xs uppercase text-[#14307a] p-3 block bg-[#f3ece0] border-b border-[#e1d8c6]">
                    🍳 Top Selling Menu Items &amp; Dishes
                  </b>
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                      <tr>
                        <th className="p-2.5">Item Name</th>
                        <th className="p-2.5">Category</th>
                        <th className="p-2.5 text-center">Qty Sold</th>
                        <th className="p-2.5 text-right">Revenue</th>
                        <th className="p-2.5 w-32 hidden sm:table-cell">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {posReport.topSellingItems.map((item, idx) => {
                        const widthPct =
                          maxPosItemRevenue > 0
                            ? Math.round((item.revenuePaise / maxPosItemRevenue) * 100)
                            : 0;
                        return (
                          <tr key={idx} className="hover:bg-neutral-50">
                            <td className="p-2.5 font-semibold text-neutral-900">{item.name}</td>
                            <td className="p-2.5 text-neutral-500">{item.categoryName}</td>
                            <td className="p-2.5 text-center font-bold text-[#14307a]">{item.quantitySold}</td>
                            <td className="p-2.5 text-right font-mono font-bold text-emerald-800">
                              {formatPaiseToINR(item.revenuePaise)}
                            </td>
                            <td className="p-2.5 hidden sm:table-cell">
                              <div className="h-2 w-full bg-neutral-100 rounded-full overflow-hidden">
                                <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${widthPct}%` }} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {posReport.topSellingItems.length === 0 && (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-neutral-500">
                            No menu orders recorded in this date range.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 4: GUEST REGISTER & ID VAULT ARCHIVE */}
      {activeTab === "register" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4 print:hidden">
              <DateRangeBar
                label="Stay Period:"
                startDate={startDate}
                endDate={endDate}
                onStartChange={setStartDate}
                onEndChange={setEndDate}
                onRefresh={fetchGuestRegister}
                includeAllTime
              />

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() => {
                    let url = `/api/v1/reports/guest-register/export-csv?startDate=${startDate}&endDate=${endDate}`;
                    if (registerSearch.trim()) {
                      url += `&search=${encodeURIComponent(registerSearch.trim())}`;
                    }
                    window.open(url, "_blank");
                  }}
                >
                  📥 Export Police Register (CSV)
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print Register
                </Button>
              </div>
            </div>

            {/* Search Input */}
            <div className="mb-4 flex items-center justify-between flex-wrap gap-2 print:hidden">
              <div className="relative max-w-md w-full">
                <input
                  type="text"
                  placeholder="Search previous data: guest name, mobile, room #, or ID..."
                  value={registerSearch}
                  onChange={(e) => setRegisterSearch(e.target.value)}
                  className="w-full bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg px-3 py-1.5 text-xs text-[#1b2a22] focus:outline-hidden focus:bg-white"
                />
                {registerSearch && (
                  <button
                    onClick={() => setRegisterSearch("")}
                    className="absolute right-2.5 top-1.5 text-gray-400 hover:text-gray-700 text-xs font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
              <span className="text-[11px] text-[#6b7468]">
                Showing <b>{guestRegister.length}</b> stays
              </span>
            </div>

            {/* Summary Statistics Tiles */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
              <StatTile label="Historical Stays" value={guestRegister.length} subtext="Records matching filter" />
              <StatTile
                label="Total Guests"
                value={guestRegister.reduce((acc, s) => acc + (s.occupantsCount || 0), 0)}
                subtext="Lead & accompanying occupants"
              />
              <StatTile
                label="Minor Guests"
                value={guestRegister.reduce(
                  (acc, s) => acc + (s.occupants?.filter((o: any) => o.isUnder18)?.length || 0),
                  0
                )}
                subtext="Under 18 with guardian verification"
              />
              <StatTile
                label="ID Vault Scans"
                value={guestRegister.reduce(
                  (acc, s) =>
                    acc +
                    (s.occupants?.filter((o: any) => o.idPhotoCroppedUrl || o.idType !== "N/A")?.length || 0),
                  0
                )}
                subtext="Encrypted government IDs stored"
                highlight
              />
            </div>

            {/* Guest Ledger Table */}
            <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#14307a] text-white">
                  <tr>
                    <th className="p-2.5">Room &amp; Stay ID</th>
                    <th className="p-2.5">Dates (Check-In / Out)</th>
                    <th className="p-2.5">Lead Guest</th>
                    <th className="p-2.5">All Occupants &amp; Demographic Details</th>
                    <th className="p-2.5">ID Document &amp; Number</th>
                    <th className="p-2.5 text-center print:hidden">ID Vault Photos</th>
                    <th className="p-2.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 bg-white">
                  {guestRegister.map((stay) => (
                    <tr key={stay.stayId} className="hover:bg-amber-50/30 transition-colors">
                      <td className="p-2.5 align-top">
                        <div className="font-bold text-[#14307a] text-sm">Room {stay.roomNumber}</div>
                        <div className="font-mono text-[10px] text-neutral-500">{stay.stayId}</div>
                      </td>
                      <td className="p-2.5 align-top">
                        <div className="font-semibold text-neutral-800">In: {stay.checkInDate}</div>
                        <div className="text-neutral-500">Out: {stay.checkOutDate}</div>
                      </td>
                      <td className="p-2.5 align-top">
                        <div className="font-bold text-neutral-900">{stay.leadGuestName}</div>
                        <div className="text-[11px] text-neutral-600 font-mono">📞 {stay.leadGuestMobile}</div>
                      </td>
                      <td className="p-2.5 align-top">
                        <div className="space-y-1.5">
                          {stay.occupants?.map((occ: any, oIdx: number) => (
                            <div key={oIdx} className="bg-neutral-50 p-1.5 rounded border border-neutral-200">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-[#14307a]">{occ.name}</span>
                                <span
                                  className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full ${
                                    occ.role === "Lead"
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-neutral-200 text-neutral-700"
                                  }`}
                                >
                                  {occ.role}
                                </span>
                                {occ.isUnder18 && (
                                  <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1 rounded">
                                    Minor (&lt;18)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-neutral-600 mt-0.5">
                                {occ.age
                                  ? `Age: ${occ.age} yrs`
                                  : occ.dob
                                    ? `DOB: ${occ.dob}`
                                    : "Age not specified"}{" "}
                                · {occ.gender} · {occ.nationality}
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="p-2.5 align-top">
                        <div className="space-y-1.5">
                          {stay.occupants?.map((occ: any, oIdx: number) => (
                            <div key={oIdx} className="text-[11px]">
                              <span className="font-semibold text-[#14307a]">
                                {occ.idType || "Government ID"}
                              </span>
                              <div className="font-mono text-neutral-800 font-bold tracking-wider">
                                {occ.idNumberFull || occ.idNumberMasked}
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="p-2.5 align-top text-center print:hidden">
                        <div className="space-y-1">
                          {stay.occupants?.map((occ: any, oIdx: number) => {
                            const hasPhoto = occ.idPhotoCroppedUrl || occ.idPhotoOriginalUrl;
                            if (!hasPhoto) {
                              return (
                                <div key={oIdx} className="text-[10px] text-neutral-400 italic">
                                  No ID file
                                </div>
                              );
                            }
                            return (
                              <button
                                key={oIdx}
                                onClick={() =>
                                  setSelectedVaultModal({
                                    guestName: occ.name,
                                    roomNumber: stay.roomNumber,
                                    idType: occ.idType || "ID Document",
                                    idNumberMasked: occ.idNumberFull || occ.idNumberMasked || "••••••••",
                                    rawPath: occ.idPhotoOriginalUrl,
                                    croppedPath: occ.idPhotoCroppedUrl
                                  })
                                }
                                className="inline-flex items-center gap-1 bg-[#14307a]/10 hover:bg-[#14307a]/20 text-[#14307a] px-2 py-1 rounded text-[11px] font-bold cursor-pointer transition-colors"
                                title="Inspect vaulted ID document"
                              >
                                🔒 View ID
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="p-2.5 align-top text-center">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            stay.status === "active"
                              ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                              : "bg-neutral-100 text-neutral-700 border border-neutral-300"
                          }`}
                        >
                          {stay.status === "active" ? "● Active Stay" : "Completed"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {guestRegister.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-neutral-500">
                        {loading
                          ? "Loading historical guest records..."
                          : "No guest stay records found matching the filter criteria."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* ID VAULT INSPECTION MODAL */}
      {selectedVaultModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 print:hidden">
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-neutral-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-[#14307a] text-white px-5 py-3.5 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-sm md:text-base flex items-center gap-2">
                  <span>🔒 Private ID Vault Record</span>
                  <span className="text-[11px] bg-blue-900/60 text-blue-200 px-2 py-0.5 rounded">
                    Room {selectedVaultModal.roomNumber}
                  </span>
                </h3>
                <p className="text-[11px] text-blue-200 mt-0.5">
                  Guest: {selectedVaultModal.guestName} · {selectedVaultModal.idType}:{" "}
                  {selectedVaultModal.idNumberMasked}
                </p>
              </div>
              <button
                onClick={() => setSelectedVaultModal(null)}
                className="text-white/80 hover:text-white text-lg font-bold p-1 cursor-pointer"
                title="Close preview"
              >
                ✕
              </button>
            </div>

            <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-[11px] text-amber-800 flex items-center justify-between">
              <span>
                ⚠️ <b>Confidential Hospitality Document:</b> Access is restricted to Owner/Management and audit
                logged under DPDP Act 2023.
              </span>
              <span className="font-mono text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                AUDIT LOGGED
              </span>
            </div>

            <div className="p-4 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 bg-[#f3ece0]/40 p-3 rounded-xl border border-[#e1d8c6]">
                  <b className="text-xs font-bold text-[#14307a] block">
                    ✨ Straightened &amp; Perspective-Cropped ID
                  </b>
                  <div className="aspect-video bg-neutral-900 rounded-lg overflow-hidden flex items-center justify-center border border-neutral-700">
                    {selectedVaultModal.croppedPath ? (
                      <img
                        src={
                          selectedVaultModal.croppedPath.startsWith("data:")
                            ? selectedVaultModal.croppedPath
                            : `/api/v1/reports/vault-image?fileKey=${encodeURIComponent(selectedVaultModal.croppedPath)}`
                        }
                        alt="Cropped ID Card"
                        className="max-h-full max-w-full object-contain"
                        onError={(e: any) => {
                          e.target.onerror = null;
                          e.target.src = "/api/v1/online-bookings/documents/preview-mock";
                        }}
                      />
                    ) : (
                      <div className="text-neutral-500 text-xs">No cropped image available</div>
                    )}
                  </div>
                  <p className="text-[10px] text-neutral-500">
                    Processed by OCR engine with 4-corner perspective rectification
                  </p>
                </div>

                <div className="space-y-1.5 bg-[#f3ece0]/40 p-3 rounded-xl border border-[#e1d8c6]">
                  <b className="text-xs font-bold text-[#14307a] block">📷 Original Camera Capture</b>
                  <div className="aspect-video bg-neutral-900 rounded-lg overflow-hidden flex items-center justify-center border border-neutral-700">
                    {selectedVaultModal.rawPath ? (
                      <img
                        src={
                          selectedVaultModal.rawPath.startsWith("data:")
                            ? selectedVaultModal.rawPath
                            : `/api/v1/reports/vault-image?fileKey=${encodeURIComponent(selectedVaultModal.rawPath)}`
                        }
                        alt="Original Raw Capture"
                        className="max-h-full max-w-full object-contain"
                        onError={(e: any) => {
                          e.target.onerror = null;
                          e.target.src = "/api/v1/online-bookings/documents/preview-mock";
                        }}
                      />
                    ) : (
                      <div className="text-neutral-500 text-xs">No raw capture available</div>
                    )}
                  </div>
                  <p className="text-[10px] text-neutral-500">
                    Full uncropped capture preserved in private storage vault
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-neutral-50 px-4 py-3 border-t border-neutral-200 flex justify-end">
              <Button size="sm" variant="secondary" onClick={() => setSelectedVaultModal(null)}>
                Close Preview
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: OUTSTANDING FOLIOS */}
      {activeTab === "outstanding" && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#14307a]">Active In-House Outstanding Folios</h2>
                <p className="text-xs text-[#6b7468]">
                  Unbilled room nights, restaurant charges, and extras minus advances
                </p>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <Button size="sm" variant="muted" onClick={fetchOutstandingFolios}>
                  🔄 Refresh
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() => window.open("/api/v1/reports/outstanding-folios/export-csv", "_blank")}
                >
                  📥 Export CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print
                </Button>
              </div>
            </div>

            {outstandingReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile label="Active Folios" value={outstandingReport.count} />
                  <StatTile label="Gross Accrued" value={formatPaiseToINR(outstandingReport.totalGrossPaise)} />
                  <StatTile
                    label="Advances Held"
                    value={formatPaiseToINR(outstandingReport.totalAdvancePaise)}
                  />
                  <StatTile
                    label="Net Outstanding"
                    value={formatPaiseToINR(outstandingReport.totalOutstandingPaise)}
                    highlight
                  />
                </div>

                <div className="print:hidden">
                  <input
                    type="text"
                    placeholder="Filter folios by room #, guest name, or mobile..."
                    value={outstandingSearch}
                    onChange={(e) => setOutstandingSearch(e.target.value)}
                    className="w-full max-w-sm bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg px-3 py-1.5 text-xs focus:outline-hidden focus:bg-white"
                  />
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#14307a] text-white">
                      <tr>
                        <th className="p-2.5">Room</th>
                        <th className="p-2.5">Guest</th>
                        <th className="p-2.5 text-center">Nights</th>
                        <th className="p-2.5 text-right">Room</th>
                        <th className="p-2.5 text-right">F&amp;B / Extras</th>
                        <th className="p-2.5 text-right">Advance</th>
                        <th className="p-2.5 text-right">Net Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eee5d3] bg-white">
                      {filteredOutstandingFolios.map((f: any) => (
                        <tr key={f.stayId} className="hover:bg-[#fcfaf5]">
                          <td className="p-2.5 font-bold text-[#14307a]">Room {f.roomNumber}</td>
                          <td className="p-2.5">
                            <div className="font-semibold">{f.guestName}</div>
                            <div className="text-[10px] text-[#6b7468]">
                              {f.checkInDate} → {f.checkOutDate}
                              {f.mobile ? ` · ${f.mobile}` : ""}
                            </div>
                          </td>
                          <td className="p-2.5 text-center">{f.nightsElapsed}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(f.roomChargesPaise)}</td>
                          <td className="p-2.5 text-right font-mono">
                            {formatPaiseToINR(f.restaurantChargesPaise + f.extraChargesPaise)}
                          </td>
                          <td className="p-2.5 text-right font-mono text-emerald-700">
                            -{formatPaiseToINR(f.advancePaidPaise)}
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-[#14307a]">
                            {formatPaiseToINR(f.netOutstandingPaise)}
                          </td>
                        </tr>
                      ))}
                      {filteredOutstandingFolios.length === 0 && (
                        <tr>
                          <td colSpan={7} className="p-6 text-center text-[#6b7468]">
                            No active outstanding folios matching filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    {outstandingReport.folios.length > 0 && (
                      <tfoot className="bg-[#f3ece0] font-bold text-[#14307a] border-t-2 border-[#e1d8c6]">
                        <tr>
                          <td colSpan={5} className="p-2.5">TOTAL OUTSTANDING ({outstandingReport.count} folios)</td>
                          <td className="p-2.5 text-right font-mono text-emerald-700">
                            -{formatPaiseToINR(outstandingReport.totalAdvancePaise)}
                          </td>
                          <td className="p-2.5 text-right font-mono">
                            {formatPaiseToINR(outstandingReport.totalOutstandingPaise)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 6: VOIDS & DISCOUNTS */}
      {activeTab === "voids" && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 print:hidden">
              <DateRangeBar
                startDate={startDate}
                endDate={endDate}
                onStartChange={setStartDate}
                onEndChange={setEndDate}
                onRefresh={fetchVoidsDiscounts}
              />
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/voids-discounts/export-csv?startDate=${startDate}&endDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📥 Export CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print
                </Button>
              </div>
            </div>

            {voidsReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile label="Voided Orders" value={voidsReport.voidCount} />
                  <StatTile label="Voided Value" value={formatPaiseToINR(voidsReport.totalVoidedPaise)} />
                  <StatTile label="Discounted Bills" value={voidsReport.discountCount} />
                  <StatTile label="Discounts Given" value={formatPaiseToINR(voidsReport.totalDiscountedPaise)} />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-[#e1d8c6] rounded-xl overflow-hidden">
                    <div className="bg-[#14307a] text-white px-3 py-2 text-xs font-bold">
                      Cancelled / Voided Orders
                    </div>
                    <div className="divide-y divide-[#eee5d3] text-xs bg-white">
                      {voidsReport.voids.map((v: any) => (
                        <div key={v.id} className="p-2.5 flex justify-between items-center gap-2">
                          <div>
                            <div className="font-bold">
                              #{v.orderNumber} · {v.target}
                            </div>
                            <div className="text-[10px] text-[#6b7468]">
                              {v.reason} • By {v.authorizedBy}
                              {v.createdAt ? ` · ${String(v.createdAt).slice(0, 10)}` : ""}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-rose-700">
                            {formatPaiseToINR(v.amountPaise)}
                          </span>
                        </div>
                      ))}
                      {voidsReport.voids.length === 0 && (
                        <div className="p-4 text-center text-[#6b7468]">No voided orders in range.</div>
                      )}
                    </div>
                  </div>

                  <div className="border border-[#e1d8c6] rounded-xl overflow-hidden">
                    <div className="bg-[#14307a] text-white px-3 py-2 text-xs font-bold">Invoice Discounts</div>
                    <div className="divide-y divide-[#eee5d3] text-xs bg-white">
                      {voidsReport.discounts.map((d: any) => (
                        <div key={d.id} className="p-2.5 flex justify-between items-center gap-2">
                          <div>
                            <div className="font-bold">
                              {d.invoiceNumber} · {d.guestName}
                            </div>
                            <div className="text-[10px] text-[#6b7468]">
                              {d.reason} • By {d.authorizedBy}
                              {d.createdAt ? ` · ${String(d.createdAt).slice(0, 10)}` : ""}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-amber-700">
                            {formatPaiseToINR(d.discountPaise)}
                          </span>
                        </div>
                      ))}
                      {voidsReport.discounts.length === 0 && (
                        <div className="p-4 text-center text-[#6b7468]">No discounts in range.</div>
                      )}
                    </div>
                  </div>
                </div>

                {closingReport?.flash && (
                  <SettledCollectionsTable
                    entries={closingReport.flash.collectionEntries}
                    totalPaise={closingReport.flash.collections.totalCollectionsPaise}
                    dateLabel={closingReport.date || flashDate}
                  />
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 7: DAILY CLOSING REPORT */}
      {activeTab === "closing" && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-[#e1d8c6] print:hidden">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#6b7468]">Closing Date:</span>
                <input
                  type="date"
                  value={flashDate}
                  onChange={(e) => setFlashDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-2.5 py-1 text-xs font-semibold"
                />
                <Button size="sm" variant="muted" onClick={fetchDailyClosing}>
                  🔄 Refresh
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#14307a] text-white"
                  onClick={() => window.open(`/api/v1/reports/daily-closing/export-pdf?date=${flashDate}`, "_blank")}
                >
                  📄 Download Closing PDF
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print Closing
                </Button>
              </div>
            </div>

            {closingReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile
                    label="Occupancy"
                    value={`${closingReport.flash.occupancyPercent}%`}
                    subtext={`${closingReport.flash.occupiedRooms}/${closingReport.flash.totalRooms} rooms`}
                  />
                  <StatTile label="ADR" value={formatPaiseToINR(closingReport.flash.adrPaise)} />
                  <StatTile label="RevPAR" value={formatPaiseToINR(closingReport.flash.revparPaise)} />
                  <StatTile
                    label="Total Revenue"
                    value={formatPaiseToINR(closingReport.flash.revenue.totalRevenuePaise)}
                    highlight
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="border border-[#e1d8c6] rounded-xl p-3 space-y-2 bg-white">
                    <b className="text-[#14307a] uppercase block">Collections by Payment Mode</b>
                    <div className="flex justify-between">
                      <span>Cash:</span>
                      <b className="font-mono">{formatPaiseToINR(closingReport.flash.collections.cashPaise)}</b>
                    </div>
                    <div className="flex justify-between">
                      <span>UPI:</span>
                      <b className="font-mono">{formatPaiseToINR(closingReport.flash.collections.upiPaise)}</b>
                    </div>
                    <div className="flex justify-between">
                      <span>Card POS:</span>
                      <b className="font-mono">{formatPaiseToINR(closingReport.flash.collections.cardPaise)}</b>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-[#e1d8c6] font-bold text-[#14307a]">
                      <span>Total Collected:</span>
                      <span className="font-mono">
                        {formatPaiseToINR(closingReport.flash.collections.totalCollectionsPaise)}
                      </span>
                    </div>
                  </div>

                  <div className="border border-[#e1d8c6] rounded-xl p-3 space-y-2 bg-white">
                    <b className="text-[#14307a] uppercase block">Control, Restaurant &amp; GST Summary</b>
                    {closingReport.gstByRate.map((g: any, i: number) => (
                      <div key={i} className="flex justify-between">
                        <span>{g.label}:</span>
                        <b className="font-mono">{formatPaiseToINR(g.totalTaxPaise)}</b>
                      </div>
                    ))}
                    <div className="flex justify-between">
                      <span>Invoices Issued ({closingReport.invoicesCount ?? 0}):</span>
                      <b className="font-mono">
                        {formatPaiseToINR(closingReport.gstTotals?.grandTotalPaise || 0)}
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span>Restaurant Sales ({closingReport.restaurant?.totalOrders || 0} orders):</span>
                      <b className="font-mono text-emerald-700">
                        {formatPaiseToINR(closingReport.restaurant?.totalRevenuePaise || 0)}
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span>Outstanding Folios ({closingReport.outstandingSummary.activeFoliosCount}):</span>
                      <b className="font-mono text-amber-700">
                        {formatPaiseToINR(closingReport.outstandingSummary.totalOutstandingPaise)}
                      </b>
                    </div>
                    <div className="flex justify-between">
                      <span>
                        Voids ({closingReport.voidsAndDiscounts.voidCount}) &amp; Discounts (
                        {closingReport.voidsAndDiscounts.discountCount}):
                      </span>
                      <b className="font-mono text-rose-700">
                        {formatPaiseToINR(
                          closingReport.voidsAndDiscounts.totalVoidedPaise +
                            closingReport.voidsAndDiscounts.totalDiscountedPaise
                        )}
                      </b>
                    </div>
                  </div>
                </div>

                {closingReport?.flash && (
                  <SettledCollectionsTable
                    entries={closingReport.flash.collectionEntries}
                    totalPaise={closingReport.flash.collections.totalCollectionsPaise}
                    dateLabel={closingReport.date || flashDate}
                  />
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 8: HOURLY STAYS (DAY-USE) REPORT */}
      {activeTab === "hourly" && (
        <div className="space-y-4">
          <Card className="p-4 bg-white border border-[#e1d8c6] rounded-xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#14307a]">⏱️ Hourly Stay (Day-Use) Report</h2>
                <p className="text-xs text-[#6b7468]">
                  Day-use bookings, hours sold, extensions, conversions, and reconciliation
                </p>
              </div>
              <div className="flex gap-2 print:hidden">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/hourly-stays/export-csv?fromDate=${startDate}&toDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📥 Export CSV
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#14307a] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/hourly-stays/export-pdf?fromDate=${startDate}&toDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📄 Export PDF
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print
                </Button>
              </div>
            </div>

            <DateRangeBar
              startDate={startDate}
              endDate={endDate}
              onStartChange={setStartDate}
              onEndChange={setEndDate}
              onRefresh={fetchHourlyReport}
            />

            {hourlyReport ? (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile label="Hourly Stays" value={hourlyReport.totalHourlyStays} />
                  <StatTile label="Hours Sold" value={`${hourlyReport.totalHoursSold}h`} />
                  <StatTile
                    label="Total Revenue"
                    value={formatPaiseToINR(hourlyReport.totalRevenuePaise)}
                    highlight
                  />
                  <StatTile
                    label="Avg Price / Hour"
                    value={formatPaiseToINR(hourlyReport.averagePricePerHourPaise)}
                  />
                </div>

                <div className="bg-[#f9f7f2] p-3 rounded-xl border border-[#e1d8c6] flex flex-wrap gap-4 text-xs text-[#6b7468]">
                  <span>Extensions: <b>{hourlyReport.extensionsCount}</b></span>
                  <span>Overdue: <b>{hourlyReport.overdueCount}</b></span>
                  <span>Converted to Overnight: <b>{hourlyReport.conversionsToOvernightCount}</b></span>
                  <span>Reconciled Invoices: <b>{formatPaiseToINR(hourlyReport.reconciledInvoiceTotalPaise)}</b></span>
                  <span>Reconciled Payments: <b>{formatPaiseToINR(hourlyReport.reconciledPaymentTotalPaise)}</b></span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
                    <div className="bg-[#14307a] text-white px-3 py-2 text-xs font-bold">Breakdown by Day</div>
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                        <tr>
                          <th className="p-2">Date</th>
                          <th className="p-2 text-center">Stays</th>
                          <th className="p-2 text-center">Hours</th>
                          <th className="p-2 text-right">Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 bg-white">
                        {(hourlyReport.byDay || []).map((d: any) => (
                          <tr key={d.date}>
                            <td className="p-2 font-mono">{d.date}</td>
                            <td className="p-2 text-center font-bold">{d.stays}</td>
                            <td className="p-2 text-center">{d.hoursSold}h</td>
                            <td className="p-2 text-right font-mono font-bold text-[#14307a]">
                              {formatPaiseToINR(d.revenuePaise)}
                            </td>
                          </tr>
                        ))}
                        {(!hourlyReport.byDay || hourlyReport.byDay.length === 0) && (
                          <tr>
                            <td colSpan={4} className="p-4 text-center text-[#6b7468]">
                              No hourly stays in selected range.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                    <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
                      <div className="bg-[#14307a] text-white px-3 py-2 text-xs font-bold">Breakdown by Room</div>
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                          <tr>
                            <th className="p-2">Room</th>
                            <th className="p-2 text-center">Stays</th>
                            <th className="p-2 text-center">Hours</th>
                            <th className="p-2 text-right">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-200 bg-white">
                          {(hourlyReport.byRoom || []).map((r: any) => (
                            <tr key={r.roomNumber}>
                              <td className="p-2 font-bold text-[#14307a]">Room {r.roomNumber}</td>
                              <td className="p-2 text-center font-bold">{r.stays}</td>
                              <td className="p-2 text-center">{r.hoursSold}h</td>
                              <td className="p-2 text-right font-mono font-bold text-[#14307a]">
                                {formatPaiseToINR(r.revenuePaise)}
                              </td>
                            </tr>
                          ))}
                          {(!hourlyReport.byRoom || hourlyReport.byRoom.length === 0) && (
                            <tr>
                              <td colSpan={4} className="p-4 text-center text-[#6b7468]">
                                No room breakdown in selected range.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#6b7468]">Loading hourly stay report...</p>
              )}
            </Card>
          </div>
        )}

      {/* TAB 9: CHECKOUT INVOICES ARCHIVE */}
      {activeTab === "checkout_invoices" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4 print:hidden">
              <div>
                <h2 className="text-base font-bold text-[#14307a]">🧾 Guest Checkout Invoices</h2>
                <p className="text-xs text-[#6b7468]">
                  Automatically saved GST &amp; stay invoices whenever a guest or group checks out.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={() =>
                    window.open(
                      `/api/v1/reports/checkout-invoices/export-csv?startDate=${startDate}&endDate=${endDate}`,
                      "_blank"
                    )
                  }
                >
                  📥 Export Invoices CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print List
                </Button>
              </div>
            </div>

            <div className="mb-4 print:hidden">
              <DateRangeBar
                startDate={startDate}
                endDate={endDate}
                onStartChange={setStartDate}
                onEndChange={setEndDate}
                onRefresh={fetchCheckoutInvoices}
                includeAllTime
              />
            </div>

            {checkoutInvoicesReport ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile
                    label="Saved Checkout Invoices"
                    value={checkoutInvoicesReport.totalCount}
                    subtext="Auto-saved on guest check-out"
                  />
                  <StatTile
                    label="Total Invoice Value (Gross)"
                    value={formatPaiseToINR(checkoutInvoicesReport.grossInvoiceTotalPaise ?? checkoutInvoicesReport.totalAmountPaise)}
                    subtext="Subtotal + GST (matches GST Return)"
                    highlight
                  />
                  <StatTile
                    label="Total GST Collected"
                    value={formatPaiseToINR(checkoutInvoicesReport.totalTaxPaise)}
                    subtext="CGST + SGST"
                  />
                  <StatTile
                    label="Balance Collected at Checkout"
                    value={formatPaiseToINR(checkoutInvoicesReport.totalAmountPaise)}
                    subtext={`Advance Paid: ${formatPaiseToINR(checkoutInvoicesReport.totalAdvancePaise || 0)} · UPI: ${formatPaiseToINR(checkoutInvoicesReport.upiPaise)} · Cash: ${formatPaiseToINR(checkoutInvoicesReport.cashPaise)}${(checkoutInvoicesReport.cardPaise || 0) > 0 ? ` · Card: ${formatPaiseToINR(checkoutInvoicesReport.cardPaise)}` : ""}`}
                  />
                </div>

                {checkoutInvoicesReport.excludedCount > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{checkoutInvoicesReport.excludedCount}</strong> checked-out bill(s) (
                      <strong>{formatPaiseToINR(checkoutInvoicesReport.excludedTotalPaise || 0)}</strong>) are excluded
                      from summary totals, Total Sales, GST Return, P&amp;L, and CSV exports.
                    </span>
                  </div>
                )}

                {/* Search bar */}
                {deleteCheckoutBanner && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                    {deleteCheckoutBanner}
                  </div>
                )}
                <div className="flex items-center justify-between flex-wrap gap-2 print:hidden">
                  <input
                    type="text"
                    placeholder="Filter by invoice #, guest name, mobile, GSTIN, or room..."
                    value={checkoutInvoiceSearch}
                    onChange={(e) => setCheckoutInvoiceSearch(e.target.value)}
                    className="w-full max-w-md bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg px-3 py-1.5 text-xs focus:outline-hidden focus:bg-white"
                  />
                  <span className="text-[11px] text-[#6b7468]">
                    Showing <b>{filteredCheckoutInvoices.length}</b> of {checkoutInvoicesReport.invoices.length} saved invoices
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#14307a] text-white">
                      <tr>
                        <th className="p-2.5">Invoice #</th>
                        <th className="p-2.5">Checkout Date</th>
                        <th className="p-2.5">Guest / Company</th>
                        <th className="p-2.5">Room / Stay</th>
                        <th className="p-2.5">Check-In → Out</th>
                        <th className="p-2.5 text-right">Subtotal</th>
                        <th className="p-2.5 text-right">GST</th>
                        <th className="p-2.5 text-right">Invoice Total</th>
                        <th className="p-2.5 text-right">Checkout Receipt</th>
                        <th className="p-2.5 text-center">Payment</th>
                        <th className="p-2.5 text-center print:hidden">Invoice</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {filteredCheckoutInvoices.map((inv: any) => (
                        <tr
                          key={inv.id}
                          className={inv.excludedFromReport ? "bg-amber-50/70 opacity-80" : "hover:bg-amber-50/40"}
                        >
                          <td className="p-2.5 font-mono font-bold text-[#14307a]">
                            <div>{inv.invoiceNumber}</div>
                            <div className="text-[10px] font-sans font-semibold uppercase text-[#6b7468]">
                              {inv.checkoutType === "group" ? "Group Checkout" : inv.stayType === "hourly" ? "Hourly Stay" : "Room Checkout"}
                            </div>
                            {inv.excludedFromReport && (
                              <div className="mt-1 font-sans">
                                <span className="inline-block px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[9px] font-bold uppercase">
                                  Excluded from Sales
                                </span>
                                {inv.excludeReportReason && (
                                  <div className="text-[10px] font-normal text-amber-900 max-w-[180px]" title={inv.excludeReportReason}>
                                    {inv.excludeReportReason}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-2.5 text-neutral-700 whitespace-nowrap">
                            <div>{inv.invoiceDate}</div>
                            {inv.settledByName && (
                              <div className="text-[10px] text-[#6b7468]">By: {inv.settledByName}</div>
                            )}
                          </td>
                          <td className="p-2.5">
                            <div className="font-semibold text-neutral-900">{inv.guestName}</div>
                            {inv.customerMobile && (
                              <div className="text-[10px] text-[#6b7468]">{inv.customerMobile}</div>
                            )}
                            {inv.customerGstin && (
                              <div className="text-[10px] font-mono text-blue-700">GSTIN: {inv.customerGstin}</div>
                            )}
                          </td>
                          <td className="p-2.5 text-neutral-700">
                            <div className="font-bold text-[#14307a]">
                              {inv.roomNumber ? `Room ${inv.roomNumber}` : inv.totalRooms}
                            </div>
                            <div className="text-[10px] text-[#6b7468]">{inv.totalRooms}</div>
                          </td>
                          <td className="p-2.5 text-[11px] text-neutral-600 whitespace-nowrap">
                            <div>{inv.checkInDate} → {inv.checkOutDate}</div>
                            <div className="text-[10px] text-[#6b7468]">
                              {inv.nights > 0 ? `${inv.nights} Night(s)` : "Day-Use"}
                            </div>
                          </td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(inv.subtotalPaise)}</td>
                          <td className="p-2.5 text-right font-mono text-neutral-600">{formatPaiseToINR(inv.totalTaxPaise)}</td>
                          <td className={`p-2.5 text-right font-mono font-bold ${inv.excludedFromReport ? "line-through text-gray-400" : "text-[#14307a]"}`}>
                            {formatPaiseToINR(inv.grossTotalPaise ?? (inv.subtotalPaise + inv.totalTaxPaise))}
                          </td>
                          <td className={`p-2.5 text-right font-mono font-bold ${inv.excludedFromReport ? "line-through text-gray-400" : "text-emerald-700"}`}>
                            {formatPaiseToINR(inv.totalReceiptPaise)}
                            {inv.advancePaise > 0 && (
                              <div className="text-[10px] font-normal text-[#6b7468]">
                                Adv: -{formatPaiseToINR(inv.advancePaise)}
                              </div>
                            )}
                          </td>
                          <td className="p-2.5 text-center">
                            <span className={`text-[10px] uppercase px-1.5 py-0.5 rounded font-bold ${
                              inv.paymentStatus === "UNPAID"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                            }`}>
                              {inv.paymentMode}
                            </span>
                          </td>
                          <td className="p-2.5 text-center whitespace-nowrap print:hidden">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                disabled={loadingPreviewId === inv.invoiceId}
                                onClick={() => openCheckoutInvoicePreview(inv.invoiceId)}
                                className="px-2 py-1 rounded bg-[#14307a] hover:bg-[#0f245c] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {loadingPreviewId === inv.invoiceId ? "Opening..." : "View / Print"}
                              </button>
                              <a
                                href={`/api/v1/printing/pdf/${encodeURIComponent(inv.invoiceId)}?format=a4`}
                                target="_blank"
                                rel="noreferrer"
                                className="px-2 py-1 rounded bg-[#f3ece0] hover:bg-[#e7decb] text-[#14307a] text-[11px] font-semibold"
                              >
                                PDF
                              </a>
                              {isOwnerOrManager && (
                                inv.excludedFromReport ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExcludeReportTarget({
                                        mode: "restore",
                                        targetKind: "invoice",
                                        targetId: inv.invoiceId,
                                        partyName: inv.guestName,
                                        referenceLabel: inv.invoiceNumber,
                                        amountPaise: inv.grossTotalPaise ?? (inv.subtotalPaise + inv.totalTaxPaise),
                                        existingReason: inv.excludeReportReason
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                                    title="Restore this checkout bill back into Total Sales & financial reports"
                                  >
                                    <RotateCcw className="w-3 h-3" /> Restore
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExcludeReportTarget({
                                        mode: "exclude",
                                        targetKind: "invoice",
                                        targetId: inv.invoiceId,
                                        partyName: inv.guestName,
                                        referenceLabel: inv.invoiceNumber,
                                        amountPaise: inv.grossTotalPaise ?? (inv.subtotalPaise + inv.totalTaxPaise)
                                      })
                                    }
                                    className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                                    title="Exclude this checkout bill from Total Sales & reports"
                                  >
                                    <EyeOff className="w-3 h-3" /> Exclude
                                  </button>
                                )
                              )}
                              {isOwner && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteCheckoutMode("delete_booking");
                                    setDeleteCheckoutReason("Mistaken checkout entry");
                                    setDeleteCheckoutErr(null);
                                    setDeleteCheckoutTarget(inv);
                                  }}
                                  className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-700 text-[11px] font-semibold cursor-pointer"
                                  title="Owner only: remove mistaken checkout invoice and adjust sales reports"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredCheckoutInvoices.length === 0 && (
                        <tr>
                          <td colSpan={11} className="p-6 text-center text-neutral-500">
                            No checkout invoices saved in this period. Invoices appear here automatically whenever a guest checks out.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#6b7468]">Loading checkout invoices...</p>
            )}
          </Card>
        </div>
      )}

      <InvoicePreviewModal
        isOpen={Boolean(previewInvoice)}
        onClose={() => setPreviewInvoice(null)}
        invoice={previewInvoice}
      />

      <ExcludeFromReportModal
        target={excludeReportTarget}
        onClose={() => setExcludeReportTarget(null)}
        onCompleted={async (data) => {
          setDeleteCheckoutBanner(data.message || "Updated Checkout Invoices & Total Sales reports.");
          await fetchCheckoutInvoices();
        }}
      />

      <Dialog
        isOpen={Boolean(deleteCheckoutTarget)}
        onClose={() => !deleteCheckoutBusy && setDeleteCheckoutTarget(null)}
        title={`🗑️ Delete Mistaken Checkout (${deleteCheckoutTarget?.invoiceNumber || ""})`}
      >
        {deleteCheckoutTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setDeleteCheckoutBusy(true);
              setDeleteCheckoutErr(null);
              try {
                const res = await fetch(
                  `/api/v1/reports/checkout-invoices/${encodeURIComponent(deleteCheckoutTarget.invoiceId)}`,
                  {
                    method: "DELETE",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      mode: deleteCheckoutMode,
                      reason: deleteCheckoutReason.trim() || "Mistaken checkout entry"
                    })
                  }
                );
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                  setDeleteCheckoutErr(data.error || "Failed to delete mistaken checkout invoice.");
                  return;
                }
                const removedNum = deleteCheckoutTarget.invoiceNumber;
                setDeleteCheckoutTarget(null);
                setDeleteCheckoutBanner(
                  `Deleted mistaken checkout ${removedNum} and adjusted Checkout Invoices, Total Sales, GST Return, and Daily Flash/Closing reports.`
                );
                await fetchCheckoutInvoices();
              } catch (err: any) {
                setDeleteCheckoutErr(err?.message || "Failed to delete mistaken checkout invoice.");
              } finally {
                setDeleteCheckoutBusy(false);
              }
            }}
            className="space-y-4 text-xs"
          >
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1">
              <div className="font-bold">
                {deleteCheckoutTarget.guestName} · {deleteCheckoutTarget.roomNumber ? `Room ${deleteCheckoutTarget.roomNumber}` : deleteCheckoutTarget.totalRooms}
              </div>
              <div>
                Invoice Date: <strong>{deleteCheckoutTarget.invoiceDate}</strong> · Stay:{" "}
                <strong>{deleteCheckoutTarget.checkInDate} → {deleteCheckoutTarget.checkOutDate}</strong>
              </div>
              <div>
                Invoice Total: <strong>{formatPaiseToINR(deleteCheckoutTarget.grossTotalPaise ?? (deleteCheckoutTarget.subtotalPaise + deleteCheckoutTarget.totalTaxPaise))}</strong> · Receipt:{" "}
                <strong>{formatPaiseToINR(deleteCheckoutTarget.totalReceiptPaise)}</strong>
                {deleteCheckoutTarget.advancePaise > 0 ? ` · Advance: ${formatPaiseToINR(deleteCheckoutTarget.advancePaise)}` : ""}
              </div>
            </div>

            {deleteCheckoutErr && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-semibold">
                {deleteCheckoutErr}
              </div>
            )}

            <div className="space-y-2">
              <label className="font-bold text-gray-700 block">Action on Linked Reservation / Group Booking</label>
              <label className="flex items-start gap-2 p-2.5 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer">
                <input
                  type="radio"
                  name="deleteCheckoutMode"
                  checked={deleteCheckoutMode === "delete_booking"}
                  onChange={() => setDeleteCheckoutMode("delete_booking")}
                />
                <span>
                  <strong className="block text-gray-900">Delete checkout, settlement &amp; booking completely</strong>
                  <span className="text-[11px] text-gray-600">
                    Removes the invoice, checkout receipt, any advance payment, and the booking itself so nothing remains in Sales or Collections reports.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 p-2.5 rounded-xl border border-gray-200 bg-gray-50 cursor-pointer">
                <input
                  type="radio"
                  name="deleteCheckoutMode"
                  checked={deleteCheckoutMode === "revert_booking"}
                  onChange={() => setDeleteCheckoutMode("revert_booking")}
                />
                <span>
                  <strong className="block text-gray-900">Remove checkout invoice &amp; receipt only, keep booking Confirmed</strong>
                  <span className="text-[11px] text-gray-600">
                    Removes the mistaken checkout invoice and checkout settlement from Sales reports, and restores the future reservation back to Confirmed.
                  </span>
                </span>
              </label>
            </div>

            <div>
              <label className="font-bold text-gray-700 block mb-1">Reason for Audit Log *</label>
              <input
                type="text"
                required
                value={deleteCheckoutReason}
                onChange={(e) => setDeleteCheckoutReason(e.target.value)}
                className="w-full p-2.5 border border-gray-300 rounded-xl"
                placeholder="e.g. Checked out future booking by mistake"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="muted"
                onClick={() => setDeleteCheckoutTarget(null)}
                disabled={deleteCheckoutBusy}
              >
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={deleteCheckoutBusy}>
                {deleteCheckoutBusy ? "Deleting & Adjusting..." : "Confirm Delete Mistaken Checkout"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
        </>
      )}
    </div>
  );
};
