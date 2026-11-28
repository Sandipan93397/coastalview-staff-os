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
  const [activeTab, setActiveTab] = useState<"daily" | "gst" | "pos">("daily");

  // Date filters
  const todayStr = new Date().toISOString().split("T")[0];
  const [flashDate, setFlashDate] = useState<string>(todayStr);
  const [startDate, setStartDate] = useState<string>("2026-11-01");
  const [endDate, setEndDate] = useState<string>("2026-11-30");

  // Data states
  const [flashReport, setFlashReport] = useState<DailyFlashReportDTO | null>(null);
  const [gstReport, setGstReport] = useState<GstComplianceReportDTO | null>(null);
  const [posReport, setPosReport] = useState<PosAnalyticsDTO | null>(null);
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

  useEffect(() => {
    if (activeTab === "daily") {
      fetchFlashReport();
    } else if (activeTab === "gst") {
      fetchGstReport();
    } else if (activeTab === "pos") {
      fetchPosReport();
    }
  }, [activeTab, flashDate, startDate, endDate]);

  const handleDownloadCsv = () => {
    window.open(`/api/v1/reports/gst-compliance/export-csv?startDate=${startDate}&endDate=${endDate}`, "_blank");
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

              <div className="flex items-center gap-2">
                <Button size="sm" variant="primary" className="bg-[#2fa36b] hover:bg-[#258255] text-white" onClick={handleDownloadCsv}>
                  📥 Export GSTR-1 CSV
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
    </div>
  );
};
