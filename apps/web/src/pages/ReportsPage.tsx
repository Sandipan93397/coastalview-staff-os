import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { StatTile } from "../components/ui/Tiles";
import {
  DailyFlashReportDTO,
  GstComplianceReportDTO,
  PosAnalyticsDTO,
  formatPaiseToINR
} from "@coastal-view/shared";

export const ReportsPage: React.FC = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"daily" | "gst" | "pos" | "register" | "outstanding" | "voids" | "closing" | "hourly">("daily");
  const [hourlyReport, setHourlyReport] = useState<any>(null);

  // Date filters
  const todayStr = new Date().toISOString().split("T")[0];
  const [flashDate, setFlashDate] = useState<string>(todayStr);
  const [startDate, setStartDate] = useState<string>("2026-11-01");
  const [endDate, setEndDate] = useState<string>("2026-11-30");

  // Data states
  const [flashReport, setFlashReport] = useState<DailyFlashReportDTO | null>(null);
  const [gstReport, setGstReport] = useState<GstComplianceReportDTO | null>(null);
  const [posReport, setPosReport] = useState<PosAnalyticsDTO | null>(null);
  const [guestRegister, setGuestRegister] = useState<any[]>([]);
  const [outstandingReport, setOutstandingReport] = useState<any | null>(null);
  const [voidsReport, setVoidsReport] = useState<any | null>(null);
  const [closingReport, setClosingReport] = useState<any | null>(null);
  const [registerSearch, setRegisterSearch] = useState<string>("");
  const [selectedVaultModal, setSelectedVaultModal] = useState<{
    guestName: string;
    roomNumber: string;
    idType: string;
    idNumberMasked: string;
    rawPath?: string | null;
    croppedPath?: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchFlashReport = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reports/daily-flash?date=${flashDate}`);
      if (res.ok) {
        const data = await res.json();
        setFlashReport(data.report);
      }
    } catch (err) {
      console.error("Error fetching daily flash report:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchGstReport = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reports/gst-compliance?startDate=${startDate}&endDate=${endDate}`);
      if (res.ok) {
        const data = await res.json();
        setGstReport(data.report);
      }
    } catch (err) {
      console.error("Error fetching GST report:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchPosReport = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reports/pos-analytics?startDate=${startDate}&endDate=${endDate}`);
      if (res.ok) {
        const data = await res.json();
        setPosReport(data.report || data.analytics);
      }
    } catch (err) {
      console.error("Error fetching POS analytics:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchGuestRegister = async () => {
    setLoading(true);
    try {
      let url = `/api/v1/reports/guest-register?startDate=${startDate}&endDate=${endDate}`;
      if (registerSearch.trim()) {
        url += `&search=${encodeURIComponent(registerSearch.trim())}`;
      }
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setGuestRegister(data.register || []);
      }
    } catch (err) {
      console.error("Error fetching guest register:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchOutstandingFolios = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/reports/outstanding-folios");
      if (res.ok) {
        const data = await res.json();
        setOutstandingReport(data.report);
      }
    } catch (err) {
      console.error("Error fetching outstanding folios:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchVoidsDiscounts = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reports/voids-discounts?startDate=${startDate}&endDate=${endDate}`);
      if (res.ok) {
        const data = await res.json();
        setVoidsReport(data.report);
      }
    } catch (err) {
      console.error("Error fetching voids & discounts:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchDailyClosing = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reports/daily-closing?date=${flashDate}`);
      if (res.ok) {
        const data = await res.json();
        setClosingReport(data.report);
      }
    } catch (err) {
      console.error("Error fetching daily closing:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === "daily") {
      fetchFlashReport();
    } else if (activeTab === "gst") {
      fetchGstReport();
    } else if (activeTab === "pos") {
      fetchPosReport();
    } else if (activeTab === "register") {
      fetchGuestRegister();
    } else if (activeTab === "outstanding") {
      fetchOutstandingFolios();
    } else if (activeTab === "voids") {
      fetchVoidsDiscounts();
    } else if (activeTab === "closing") {
      fetchDailyClosing();
    } else if (activeTab === "hourly") {
      fetch(`/api/v1/reports/hourly-stays?fromDate=${startDate}&toDate=${endDate}`)
        .then(r => (r.ok ? r.json() : null))
        .then(d => setHourlyReport(d))
        .catch(() => {});
    }
  }, [activeTab, flashDate, startDate, endDate, registerSearch]);

  const handleDownloadCsv = () => {
    window.open(`/api/v1/reports/gst-compliance/export-csv?startDate=${startDate}&endDate=${endDate}`, "_blank");
  };

  const handleDownloadGstPdf = () => {
    window.open(`/api/v1/reports/gst-compliance/export-pdf?startDate=${startDate}&endDate=${endDate}`, "_blank");
  };

  const handleDownloadClosingPdf = () => {
    window.open(`/api/v1/reports/daily-closing/export-pdf?date=${flashDate}`, "_blank");
  };

  const handleDownloadRegisterCsv = () => {
    window.open(`/api/v1/reports/guest-register/export-csv?startDate=${startDate}&endDate=${endDate}`, "_blank");
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Navigation */}
      <div className="flex justify-between items-center flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate("/")}
              className="text-xs text-[#14307a] hover:underline cursor-pointer font-bold"
            >
              ← Back to Dashboard
            </button>
            <span className="text-neutral-400">/</span>
            <span className="text-xs font-semibold text-[#6b7468]">Financial & Operational Reports</span>
          </div>
          <h1 className="text-2xl font-black text-[#14307a] mt-1">
            📊 Executive Reports & Tax Analytics
          </h1>
          <p className="text-xs text-[#6b7468]">
            Hotel Coastal View Manage by Ani's · GSTIN: 19BDJPD6308M1Z9 · Mandarmani, WB
          </p>
        </div>

        {/* Tab Buttons */}
        <div className="flex items-center gap-2 bg-[#f3ece0] p-1.5 rounded-xl border border-[#e1d8c6]">
          {loading && <span className="text-[11px] text-[#14307a] font-semibold px-2 animate-pulse">Refreshing...</span>}
          <button
            onClick={() => setActiveTab("hourly")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "hourly"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#6b7468] hover:text-[#14307a]"
            }`}
          >
            ⏱️ Hourly Stays
          </button>
          <button
            onClick={() => setActiveTab("daily")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "daily"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#14307a] hover:bg-white/60"
            }`}
          >
            ☀️ Daily Flash
          </button>
          <button
            onClick={() => setActiveTab("gst")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "gst"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#14307a] hover:bg-white/60"
            }`}
          >
            🏛️ GST Return (CA Slabs)
          </button>
          <button
            onClick={() => setActiveTab("pos")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "pos"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#14307a] hover:bg-white/60"
            }`}
          >
            🍽️ Restaurant & POS
          </button>
          <button
            onClick={() => setActiveTab("register")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "register"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#14307a] hover:bg-white/60"
            }`}
          >
            📋 Guest Register & ID Vault
          </button>
          <button
            onClick={() => setActiveTab("outstanding")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "outstanding"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#14307a] hover:bg-white/60"
            }`}
          >
            💳 Outstanding Folios
          </button>
          <button
            onClick={() => setActiveTab("voids")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "voids"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#14307a] hover:bg-white/60"
            }`}
          >
            🚫 Voids &amp; Discounts
          </button>
          <button
            onClick={() => setActiveTab("closing")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === "closing"
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-[#14307a] hover:bg-white/60"
            }`}
          >
            📑 Daily Closing
          </button>
        </div>
      </div>

      {/* TAB 1: DAILY MANAGER FLASH REPORT */}
      {activeTab === "daily" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-[#14307a]">Select Report Date:</span>
                <input
                  type="date"
                  value={flashDate}
                  onChange={(e) => setFlashDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-3 py-1 text-xs font-semibold"
                />
                <Button size="sm" variant="muted" onClick={fetchFlashReport}>
                  🔄 Refresh
                </Button>
              </div>
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                🖨️ Print Flash Report
              </Button>
            </div>

            {flashReport && (
              <div className="space-y-4">
                {/* 4 Stat Tiles */}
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
                    highlight
                  />
                </div>

                {/* 2-column detail grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Revenue Breakdown */}
                  <div className="bg-[#f3ece0] p-4 rounded-xl border border-[#e1d8c6] space-y-2.5">
                    <b className="text-sm font-bold text-[#14307a] block border-b border-[#e1d8c6] pb-1.5">
                      💵 Revenue Stream Breakdown (Paise Accurate)
                    </b>
                    <div className="flex justify-between text-xs">
                      <span>Room Accommodation (16 Rooms):</span>
                      <b className="font-mono">{formatPaiseToINR(flashReport.revenue.roomAccommodationPaise)}</b>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span>Restaurant & Food Service:</span>
                      <b className="font-mono">{formatPaiseToINR(flashReport.revenue.restaurantFoodPaise)}</b>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span>Extra Services (Bed, Driver Room):</span>
                      <b className="font-mono">{formatPaiseToINR(flashReport.revenue.extraChargesPaise)}</b>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-[#14307a] pt-2 border-t border-[#e1d8c6]">
                      <span>Total Generated Revenue:</span>
                      <span className="font-mono text-sm">{formatPaiseToINR(flashReport.revenue.totalRevenuePaise)}</span>
                    </div>
                  </div>

                  {/* Collections Breakdown */}
                  <div className="bg-[#f3ece0] p-4 rounded-xl border border-[#e1d8c6] space-y-2.5">
                    <b className="text-sm font-bold text-[#14307a] block border-b border-[#e1d8c6] pb-1.5">
                      🏦 Realized Collections by Mode
                    </b>
                    <div className="flex justify-between text-xs">
                      <span>Cash In Hand:</span>
                      <b className="font-mono">{formatPaiseToINR(flashReport.collections.cashPaise)}</b>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span>UPI / QR Digital:</span>
                      <b className="font-mono">{formatPaiseToINR(flashReport.collections.upiPaise)}</b>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span>Card POS Terminal:</span>
                      <b className="font-mono">{formatPaiseToINR(flashReport.collections.cardPaise)}</b>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-[#14307a] pt-2 border-t border-[#e1d8c6]">
                      <span>Total Settled Collections:</span>
                      <span className="font-mono text-sm">{formatPaiseToINR(flashReport.collections.totalCollectionsPaise)}</span>
                    </div>
                  </div>
                </div>

                {/* Operations Footnote */}
                <div className="bg-white p-3 rounded-xl border border-[#e1d8c6] text-xs flex justify-around text-center text-[#6b7468]">
                  <div><b>Active Stays:</b> {flashReport.staysCount.activeStays}</div>
                  <div><b>Check-ins Today:</b> {flashReport.staysCount.checkinsToday}</div>
                  <div><b>Check-outs Today:</b> {flashReport.staysCount.checkoutsToday}</div>
                  <div><b>Rooms to Clean:</b> {flashReport.dirtyRooms}</div>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: GST & TAX COMPLIANCE REPORT */}
      {activeTab === "gst" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-[#14307a]">Tax Period:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
                />
                <span className="text-xs text-[#6b7468]">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
                />
                <Button size="sm" variant="muted" onClick={fetchGstReport}>
                  Filter
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" className="bg-[#2fa36b] hover:bg-[#258255] text-white" onClick={handleDownloadCsv}>
                  📥 Export GSTR-1 CSV
                </Button>
                <Button size="sm" variant="primary" className="bg-[#14307a] hover:bg-[#0f245c] text-white" onClick={handleDownloadGstPdf}>
                  📄 Export Accountant PDF
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print Tax Summary
                </Button>
              </div>
            </div>

            {gstReport && (
              <div className="space-y-4">
                {/* CA Slabs Summary Card */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="bg-[#eff6ff] p-3.5 rounded-xl border border-blue-200">
                    <b className="text-xs uppercase text-blue-900 block mb-1">Accommodation (12% GST)</b>
                    <div className="text-lg font-bold font-mono text-blue-950">
                      {formatPaiseToINR(gstReport.totals.accommodationTaxablePaise)}
                    </div>
                    <div className="text-[11px] text-blue-700 mt-1">
                      GST: {formatPaiseToINR(gstReport.totals.accommodationGstPaise)} (CGST 6% + SGST 6%)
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
                    <b className="text-xs uppercase text-pink-900 block mb-1">Total Tax Liability & Invoiced</b>
                    <div className="text-lg font-bold font-mono text-pink-950">
                      {formatPaiseToINR(gstReport.totals.grandTotalPaise)}
                    </div>
                    <div className="text-[11px] text-pink-700 mt-1">
                      Total Tax: {formatPaiseToINR(gstReport.totals.totalGstPaise)} across {gstReport.invoicesCount} invoices
                    </div>
                  </div>
                </div>

                {/* Invoices Table */}
                <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#14307a] text-white">
                      <tr>
                        <th className="p-2.5">Invoice #</th>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Guest Name</th>
                        <th className="p-2.5">Room</th>
                        <th className="p-2.5 text-right">Room (12%)</th>
                        <th className="p-2.5 text-right">Food (5%)</th>
                        <th className="p-2.5 text-right">CGST</th>
                        <th className="p-2.5 text-right">SGST</th>
                        <th className="p-2.5 text-right">Grand Total</th>
                        <th className="p-2.5 text-center">Mode</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {gstReport.invoices.map((inv) => (
                        <tr key={inv.invoiceId} className="hover:bg-amber-50/40">
                          <td className="p-2.5 font-mono font-bold text-[#14307a]">{inv.invoiceNumber}</td>
                          <td className="p-2.5 text-neutral-600">{inv.invoiceDate}</td>
                          <td className="p-2.5 font-medium">{inv.guestName}</td>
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
                      {gstReport.invoices.length === 0 && (
                        <tr>
                          <td colSpan={10} className="p-6 text-center text-neutral-500">
                            No tax invoices found in the selected date range.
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

      {/* TAB 3: RESTAURANT & POS ANALYTICS */}
      {activeTab === "pos" && (
        <div className="space-y-4">
          <Card>
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-[#14307a]">Period:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
                />
                <span className="text-xs text-[#6b7468]">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
                />
                <Button size="sm" variant="muted" onClick={fetchPosReport}>
                  Filter
                </Button>
              </div>
            </div>

            {posReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                    label="Total Restaurant Sales"
                    value={formatPaiseToINR(posReport.totalRevenuePaise)}
                    highlight
                  />
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#e1d8c6] mt-4">
                  <b className="text-xs uppercase text-[#14307a] p-3 block bg-[#f3ece0] border-b border-[#e1d8c6]">
                    🍳 Top Selling Menu Items & Dishes
                  </b>
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-neutral-50 text-neutral-600 border-b border-neutral-200">
                      <tr>
                        <th className="p-2.5">Item Name</th>
                        <th className="p-2.5">Category</th>
                        <th className="p-2.5 text-center">Quantity Sold</th>
                        <th className="p-2.5 text-right">Revenue Contribution</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {posReport.topSellingItems.map((item, idx) => (
                        <tr key={idx} className="hover:bg-neutral-50">
                          <td className="p-2.5 font-semibold text-neutral-900">{item.name}</td>
                          <td className="p-2.5 text-neutral-500">{item.categoryName}</td>
                          <td className="p-2.5 text-center font-bold text-[#14307a]">{item.quantitySold}</td>
                          <td className="p-2.5 text-right font-mono font-bold text-emerald-800">
                            {formatPaiseToINR(item.revenuePaise)}
                          </td>
                        </tr>
                      ))}
                      {posReport.topSellingItems.length === 0 && (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-neutral-500">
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
            <div className="flex justify-between items-center flex-wrap gap-3 mb-4">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-[#14307a]">Stay Period:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
                />
                <span className="text-xs text-[#6b7468]">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold"
                />
                <Button
                  size="sm"
                  variant="muted"
                  onClick={() => {
                    setStartDate("2020-01-01");
                    setEndDate(todayStr);
                  }}
                  title="Show all records from inception"
                >
                  All Time
                </Button>
                <Button size="sm" variant="muted" onClick={fetchGuestRegister}>
                  Filter
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#2fa36b] hover:bg-[#258255] text-white"
                  onClick={handleDownloadRegisterCsv}
                >
                  📥 Export Police Register (CSV)
                </Button>
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  🖨️ Print Register
                </Button>
              </div>
            </div>

            {/* Search Input */}
            <div className="mb-4">
              <div className="relative max-w-md">
                <input
                  type="text"
                  placeholder="Search previous data: guest name, mobile, room #, or masked ID..."
                  value={registerSearch}
                  onChange={(e) => setRegisterSearch(e.target.value)}
                  className="w-full bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg px-3 py-1.5 text-xs text-[#1b2a22] focus:outline-hidden focus:bg-white"
                />
                {registerSearch && (
                  <button
                    onClick={() => setRegisterSearch("")}
                    className="absolute right-2.5 top-1.5 text-gray-400 hover:text-gray-700 text-xs font-bold"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            {/* Summary Statistics Tiles */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
              <StatTile
                label="Historical Stays"
                value={guestRegister.length}
                subtext="Records matching filter"
              />
              <StatTile
                label="Total Guests"
                value={guestRegister.reduce((acc, s) => acc + (s.occupantsCount || 0), 0)}
                subtext="Lead & accompanying occupants"
              />
              <StatTile
                label="Minor Guests"
                value={guestRegister.reduce((acc, s) => acc + (s.occupants?.filter((o: any) => o.isUnder18)?.length || 0), 0)}
                subtext="Under 18 with guardian verification"
              />
              <StatTile
                label="ID Vault Scans"
                value={guestRegister.reduce((acc, s) => acc + (s.occupants?.filter((o: any) => o.idPhotoCroppedUrl || o.idType !== "N/A")?.length || 0), 0)}
                subtext="Encrypted government IDs stored"
                highlight
              />
            </div>

            {/* Guest Ledger Table */}
            <div className="overflow-x-auto rounded-xl border border-[#e1d8c6]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#14307a] text-white">
                  <tr>
                    <th className="p-2.5">Room & Stay ID</th>
                    <th className="p-2.5">Dates (Check-In / Out)</th>
                    <th className="p-2.5">Lead Guest</th>
                    <th className="p-2.5">All Occupants & Demographic Details</th>
                    <th className="p-2.5">ID Document & Number</th>
                    <th className="p-2.5 text-center">ID Vault Photos</th>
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
                                <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full ${
                                  occ.role === "Lead" ? "bg-blue-100 text-blue-800" : "bg-neutral-200 text-neutral-700"
                                }`}>
                                  {occ.role}
                                </span>
                                {occ.isUnder18 && (
                                  <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1 rounded">
                                    Minor (&lt;18)
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-neutral-600 mt-0.5">
                                {occ.age ? `Age: ${occ.age} yrs` : (occ.dob ? `DOB: ${occ.dob}` : "Age not specified")} · {occ.gender} · {occ.nationality}
                              </div>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="p-2.5 align-top">
                        <div className="space-y-1.5">
                          {stay.occupants?.map((occ: any, oIdx: number) => (
                            <div key={oIdx} className="text-[11px]">
                              <span className="font-semibold text-[#14307a]">{occ.idType || "Government ID"}</span>
                              <div className="font-mono text-neutral-800 font-bold tracking-wider">{occ.idNumberFull || occ.idNumberMasked}</div>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="p-2.5 align-top text-center">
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
                                onClick={() => setSelectedVaultModal({
                                  guestName: occ.name,
                                  roomNumber: stay.roomNumber,
                                  idType: occ.idType || "ID Document",
                                  idNumberMasked: occ.idNumberFull || occ.idNumberMasked || "••••••••",
                                  rawPath: occ.idPhotoOriginalUrl,
                                  croppedPath: occ.idPhotoCroppedUrl
                                })}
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
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          stay.status === "active"
                            ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                            : "bg-neutral-100 text-neutral-700 border border-neutral-300"
                        }`}>
                          {stay.status === "active" ? "● Active Stay" : "Completed"}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {guestRegister.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-neutral-500">
                        {loading ? "Loading historical guest records..." : "No guest stay records found matching the filter criteria."}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-neutral-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="bg-[#14307a] text-white px-5 py-3.5 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-sm md:text-base flex items-center gap-2">
                  <span>🔒 Private ID Vault Record</span>
                  <span className="text-[11px] bg-blue-900/60 text-blue-200 px-2 py-0.5 rounded">
                    Room {selectedVaultModal.roomNumber}
                  </span>
                </h3>
                <p className="text-[11px] text-blue-200 mt-0.5">
                  Guest: {selectedVaultModal.guestName} · {selectedVaultModal.idType}: {selectedVaultModal.idNumberMasked}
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

            {/* Modal Notice */}
            <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-[11px] text-amber-800 flex items-center justify-between">
              <span>⚠️ <b>Confidential Hospitality Document:</b> Access is restricted to Owner/Management and audit logged under DPDP Act 2023.</span>
              <span className="font-mono text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">AUDIT LOGGED</span>
            </div>

            {/* Modal Content / Images */}
            <div className="p-4 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Cropped Document */}
                <div className="space-y-1.5 bg-[#f3ece0]/40 p-3 rounded-xl border border-[#e1d8c6]">
                  <b className="text-xs font-bold text-[#14307a] block">
                    ✨ Straightened & Perspective-Cropped ID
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
                  <p className="text-[10px] text-neutral-500">Processed by OCR engine with 4-corner perspective rectification</p>
                </div>

                {/* Raw Camera Capture */}
                <div className="space-y-1.5 bg-[#f3ece0]/40 p-3 rounded-xl border border-[#e1d8c6]">
                  <b className="text-xs font-bold text-[#14307a] block">
                    📷 Original Camera Capture
                  </b>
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
                  <p className="text-[10px] text-neutral-500">Full uncropped capture preserved in private storage vault</p>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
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
                <p className="text-xs text-[#6b7468]">Unbilled room nights, restaurant charges, and extras minus advances</p>
              </div>
              <Button size="sm" variant="muted" onClick={fetchOutstandingFolios}>Refresh</Button>
            </div>

            {outstandingReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatTile label="Active Folios" value={outstandingReport.count} />
                  <StatTile label="Gross Accrued" value={formatPaiseToINR(outstandingReport.totalGrossPaise)} />
                  <StatTile label="Advances Held" value={formatPaiseToINR(outstandingReport.totalAdvancePaise)} />
                  <StatTile label="Net Outstanding" value={formatPaiseToINR(outstandingReport.totalOutstandingPaise)} highlight />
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
                    <tbody className="divide-y divide-[#eee5d3]">
                      {outstandingReport.folios.map((f: any) => (
                        <tr key={f.stayId} className="hover:bg-[#fcfaf5]">
                          <td className="p-2.5 font-bold">{f.roomNumber}</td>
                          <td className="p-2.5">
                            <div className="font-semibold">{f.guestName}</div>
                            <div className="text-[10px] text-[#6b7468]">{f.checkInDate} → {f.checkOutDate}</div>
                          </td>
                          <td className="p-2.5 text-center">{f.nightsElapsed}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(f.roomChargesPaise)}</td>
                          <td className="p-2.5 text-right font-mono">{formatPaiseToINR(f.restaurantChargesPaise + f.extraChargesPaise)}</td>
                          <td className="p-2.5 text-right font-mono text-emerald-700">-{formatPaiseToINR(f.advancePaidPaise)}</td>
                          <td className="p-2.5 text-right font-mono font-bold text-[#14307a]">{formatPaiseToINR(f.netOutstandingPaise)}</td>
                        </tr>
                      ))}
                      {outstandingReport.folios.length === 0 && (
                        <tr><td colSpan={7} className="p-6 text-center text-[#6b7468]">No active outstanding folios.</td></tr>
                      )}
                    </tbody>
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
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold" />
                <span className="text-xs text-[#6b7468]">to</span>
                <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="bg-white border border-[#e1d8c6] rounded-md px-2 py-1 text-xs font-semibold" />
                <Button size="sm" variant="muted" onClick={fetchVoidsDiscounts}>Filter</Button>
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
                    <div className="bg-[#14307a] text-white px-3 py-2 text-xs font-bold">Cancelled / Voided Orders</div>
                    <div className="divide-y divide-[#eee5d3] text-xs">
                      {voidsReport.voids.map((v: any) => (
                        <div key={v.id} className="p-2.5 flex justify-between items-center">
                          <div>
                            <div className="font-bold">#{v.orderNumber} · {v.target}</div>
                            <div className="text-[10px] text-[#6b7468]">{v.reason} • By {v.authorizedBy}</div>
                          </div>
                          <span className="font-mono font-bold text-rose-700">{formatPaiseToINR(v.amountPaise)}</span>
                        </div>
                      ))}
                      {voidsReport.voids.length === 0 && <div className="p-4 text-center text-[#6b7468]">No voided orders in range.</div>}
                    </div>
                  </div>

                  <div className="border border-[#e1d8c6] rounded-xl overflow-hidden">
                    <div className="bg-[#14307a] text-white px-3 py-2 text-xs font-bold">Invoice Discounts</div>
                    <div className="divide-y divide-[#eee5d3] text-xs">
                      {voidsReport.discounts.map((d: any) => (
                        <div key={d.id} className="p-2.5 flex justify-between items-center">
                          <div>
                            <div className="font-bold">{d.invoiceNumber} · {d.guestName}</div>
                            <div className="text-[10px] text-[#6b7468]">{d.reason} • By {d.authorizedBy}</div>
                          </div>
                          <span className="font-mono font-bold text-amber-700">{formatPaiseToINR(d.discountPaise)}</span>
                        </div>
                      ))}
                      {voidsReport.discounts.length === 0 && <div className="p-4 text-center text-[#6b7468]">No discounts in range.</div>}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 7: DAILY CLOSING REPORT */}
      {activeTab === "closing" && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-[#e1d8c6]">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#6b7468]">Closing Date:</span>
                <input type="date" value={flashDate} onChange={e => setFlashDate(e.target.value)} className="bg-white border border-[#e1d8c6] rounded-md px-2.5 py-1 text-xs font-semibold" />
                <Button size="sm" variant="muted" onClick={fetchDailyClosing}>Refresh</Button>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="primary" className="bg-[#14307a] text-white" onClick={handleDownloadClosingPdf}>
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
                  <StatTile label="Occupancy" value={`${closingReport.flash.occupancyPercent}%`} subtext={`${closingReport.flash.occupiedRooms}/${closingReport.flash.totalRooms} rooms`} />
                  <StatTile label="ADR" value={formatPaiseToINR(closingReport.flash.adrPaise)} />
                  <StatTile label="RevPAR" value={formatPaiseToINR(closingReport.flash.revparPaise)} />
                  <StatTile label="Total Revenue" value={formatPaiseToINR(closingReport.flash.revenue.totalRevenuePaise)} highlight />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="border border-[#e1d8c6] rounded-xl p-3 space-y-2">
                    <b className="text-[#14307a] uppercase">Collections by Payment Mode</b>
                    <div className="flex justify-between"><span>Cash:</span><b className="font-mono">{formatPaiseToINR(closingReport.flash.collections.cashPaise)}</b></div>
                    <div className="flex justify-between"><span>UPI:</span><b className="font-mono">{formatPaiseToINR(closingReport.flash.collections.upiPaise)}</b></div>
                    <div className="flex justify-between"><span>Card POS:</span><b className="font-mono">{formatPaiseToINR(closingReport.flash.collections.cardPaise)}</b></div>
                    <div className="flex justify-between pt-1.5 border-t border-[#e1d8c6] font-bold"><span>Total Collected:</span><span className="font-mono">{formatPaiseToINR(closingReport.flash.collections.totalCollectionsPaise)}</span></div>
                  </div>

                  <div className="border border-[#e1d8c6] rounded-xl p-3 space-y-2">
                    <b className="text-[#14307a] uppercase">Control &amp; GST Summary</b>
                    {closingReport.gstByRate.map((g: any, i: number) => (
                      <div key={i} className="flex justify-between">
                        <span>{g.label}:</span>
                        <b className="font-mono">{formatPaiseToINR(g.totalTaxPaise)}</b>
                      </div>
                    ))}
                    <div className="flex justify-between"><span>Outstanding Folios ({closingReport.outstandingSummary.activeFoliosCount}):</span><b className="font-mono text-amber-700">{formatPaiseToINR(closingReport.outstandingSummary.totalOutstandingPaise)}</b></div>
                    <div className="flex justify-between"><span>Voids &amp; Discounts:</span><b className="font-mono text-rose-700">{formatPaiseToINR(closingReport.voidsAndDiscounts.totalVoidedPaise + closingReport.voidsAndDiscounts.totalDiscountedPaise)}</b></div>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === "hourly" && (
        <div className="space-y-4">
          <Card className="p-4 bg-white border border-[#e1d8c6] rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#14307a]">⏱️ Hourly Stay (Day-Use) Report</h2>
              <div className="flex gap-2">
                <Button size="sm" variant="muted" onClick={() => window.open(`/api/v1/reports/hourly-stays/export-csv?fromDate=${startDate}&toDate=${endDate}`, "_blank")}>
                  Export CSV
                </Button>
                <Button size="sm" variant="primary" onClick={() => window.open(`/api/v1/reports/hourly-stays/export-pdf?fromDate=${startDate}&toDate=${endDate}`, "_blank")}>
                  Export PDF
                </Button>
              </div>
            </div>
            {hourlyReport ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-[#f9f7f2] rounded-lg border border-[#e1d8c6]">
                    <div className="text-[#6b7468]">Hourly Stays</div>
                    <div className="text-lg font-black text-[#14307a]">{hourlyReport.totalHourlyStays}</div>
                  </div>
                  <div className="p-3 bg-[#f9f7f2] rounded-lg border border-[#e1d8c6]">
                    <div className="text-[#6b7468]">Hours Sold</div>
                    <div className="text-lg font-black text-[#14307a]">{hourlyReport.totalHoursSold}h</div>
                  </div>
                  <div className="p-3 bg-[#f9f7f2] rounded-lg border border-[#e1d8c6]">
                    <div className="text-[#6b7468]">Total Revenue</div>
                    <div className="text-lg font-black text-emerald-700">{formatPaiseToINR(hourlyReport.totalRevenuePaise)}</div>
                  </div>
                  <div className="p-3 bg-[#f9f7f2] rounded-lg border border-[#e1d8c6]">
                    <div className="text-[#6b7468]">Avg Price / Hour</div>
                    <div className="text-lg font-black text-[#14307a]">{formatPaiseToINR(hourlyReport.averagePricePerHourPaise)}</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-[#6b7468]">
                  <span>Extensions: <b>{hourlyReport.extensionsCount}</b></span>
                  <span>Overdue: <b>{hourlyReport.overdueCount}</b></span>
                  <span>Converted to Overnight: <b>{hourlyReport.conversionsToOvernightCount}</b></span>
                  <span>Reconciled Invoices: <b>{formatPaiseToINR(hourlyReport.reconciledInvoiceTotalPaise)}</b></span>
                  <span>Reconciled Payments: <b>{formatPaiseToINR(hourlyReport.reconciledPaymentTotalPaise)}</b></span>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#6b7468]">Loading hourly stay report...</p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
