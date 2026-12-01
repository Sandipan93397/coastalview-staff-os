import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { ConfirmBookingModal, PendingBookingForConfirm } from "../components/ui/ConfirmBookingModal";
import { CancelBookingModal } from "../components/ui/CancelBookingModal";
import { PostActionSummaryModal } from "../components/ui/PostActionSummaryModal";
import {
  OnlineBookingRequestDTO,
  OnlineBookingStatus,
  CalendarAlertDTO,
  formatPaiseToINR
} from "@coastal-view/shared";
import {
  Inbox,
  Search,
  Clock,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  XCircle
} from "lucide-react";

export const OnlineBookingsPage: React.FC = () => {
  const navigate = useNavigate();

  const [requests, setRequests] = useState<OnlineBookingRequestDTO[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({
    new: 0,
    under_review: 0,
    accepted: 0,
    id_pending: 0,
    ready_for_arrival: 0,
    closed: 0,
    total: 0
  });

  const [activeTab, setActiveTab] = useState<string>("new");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [hideTestData, setHideTestData] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<PendingBookingForConfirm | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{
    id: string;
    reference: string;
    guestName: string;
    status: string;
    advancePaidPaise?: number;
  } | null>(null);
  const [summaryModal, setSummaryModal] = useState<{ open: boolean; summary: string; alerts: CalendarAlertDTO[] }>({
    open: false,
    summary: "",
    alerts: []
  });

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();
      if (activeTab !== "all") params.append("tab", activeTab);
      if (searchQuery.trim()) params.append("search", searchQuery.trim());
      if (sourceFilter !== "all") params.append("source", sourceFilter);
      params.append("hideTestData", String(hideTestData));

      const res = await fetch(`/api/v1/online-bookings?${params.toString()}`);
      if (!res.ok) {
        throw new Error("Failed to load online booking requests");
      }
      const data = await res.json();
      setRequests(data.requests || []);
      if (data.counts) setCounts(data.counts);
    } catch (err: any) {
      setError(err.message || "Failed to load bookings");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 15000); // 15s live refresh
    return () => clearInterval(interval);
  }, [activeTab, sourceFilter, hideTestData]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  // Helper to format waiting time and SLA warning
  const renderWaitingTime = (createdAt: string, status: OnlineBookingStatus) => {
    if (!["new", "under_review"].includes(status)) {
      return <span className="text-neutral-400 text-[11px]">—</span>;
    }

    const createdTime = new Date(createdAt).getTime();
    const minutes = Math.max(0, Math.floor((Date.now() - createdTime) / 60000));

    if (minutes > 15) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-100 border border-red-300 px-2 py-0.5 rounded-full animate-pulse">
          <AlertTriangle size={12} /> {minutes}m (SLA Breached)
        </span>
      );
    }

    if (minutes >= 10) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full">
          <Clock size={12} /> {minutes}m (Urgent)
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
        <Clock size={12} /> {minutes}m
      </span>
    );
  };

  const renderStatusBadge = (status: OnlineBookingStatus) => {
    switch (status) {
      case "new":
        return <span className="bg-red-500 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">New</span>;
      case "under_review":
        return <span className="bg-amber-500 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">Under Review</span>;
      case "accepted":
        return <span className="bg-blue-600 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">Accepted</span>;
      case "id_pending":
        return <span className="bg-orange-500 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">ID Pending</span>;
      case "ready_for_arrival":
        return <span className="bg-emerald-600 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">Ready for Arrival</span>;
      case "checked_in":
        return <span className="bg-neutral-600 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">Checked In</span>;
      case "rejected":
        return <span className="bg-neutral-400 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">Rejected</span>;
      case "expired":
        return <span className="bg-neutral-400 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">Expired</span>;
      case "cancelled":
        return <span className="bg-neutral-400 text-white font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">Cancelled</span>;
      default:
        return <span className="bg-neutral-200 text-neutral-700 font-bold text-[10px] px-2 py-0.5 rounded-md uppercase tracking-wider">{status}</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Heading */}
      <div className="flex justify-between items-center flex-wrap gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-[#14307a] flex items-center gap-2">
            <Inbox className="text-[#14307a]" size={26} /> Online Booking Requests
          </h1>
          <p className="text-xs text-[#6b7468] mt-0.5">
            Website bookings & manual requests living in their own dedicated intake queue. Staff acceptance required.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={loadData}
            className="text-xs flex items-center gap-1.5 min-h-[34px]"
            title="Refresh inbox"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </Button>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="flex border-b border-[#e1d8c6] overflow-x-auto gap-1 text-xs">
        {[
          { key: "new", label: "New Requests", count: counts.new, alert: counts.new > 0 },
          { key: "under_review", label: "Under Review", count: counts.under_review },
          { key: "accepted", label: "Accepted", count: counts.accepted },
          { key: "id_pending", label: "ID Pending", count: counts.id_pending },
          { key: "ready_for_arrival", label: "Ready for Arrival", count: counts.ready_for_arrival },
          { key: "closed", label: "Closed / History", count: counts.closed }
        ].map(tab => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2.5 font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                isActive
                  ? "border-[#14307a] text-[#14307a] bg-white/60"
                  : "border-transparent text-[#6b7468] hover:text-[#1b2a22] hover:bg-white/30"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  tab.alert
                    ? "bg-red-500 text-white animate-pulse"
                    : isActive
                    ? "bg-[#14307a] text-white"
                    : "bg-neutral-200 text-neutral-700"
                }`}
              >
                {tab.count || 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter / Search Row */}
      <div className="bg-white p-3 rounded-xl border border-[#e1d8c6] flex justify-between items-center flex-wrap gap-3 shadow-2xs">
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-md relative flex items-center">
          <Search size={15} className="absolute left-3 text-neutral-400" />
          <input
            type="text"
            placeholder="Search by Reference (BK-...), Guest Name, Mobile…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:bg-white"
          />
        </form>

        <div className="flex items-center gap-3 text-xs flex-wrap">
          <label className="inline-flex items-center gap-1.5 font-semibold text-[#1b2a22] cursor-pointer bg-[#f3ece0]/60 px-2.5 py-1.5 rounded-lg border border-[#e1d8c6]">
            <input
              type="checkbox"
              checked={hideTestData}
              onChange={e => setHideTestData(e.target.checked)}
            />
            Hide test data
          </label>
          <span className="text-neutral-500 font-semibold text-[11px]">Source:</span>
          <select
            value={sourceFilter}
            onChange={e => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 border border-[#e1d8c6] rounded-lg bg-white text-xs font-semibold focus:outline-hidden"
          >
            <option value="all">All Sources</option>
            <option value="website">Website Online</option>
            <option value="phone">Phone Booking</option>
            <option value="manual">Manual Entry</option>
          </select>
        </div>
      </div>

      {/* Main Inbox Table */}
      <Card className="overflow-hidden border-[#e1d8c6] shadow-sm">
        {loading && requests.length === 0 ? (
          <div className="p-12 text-center text-xs text-neutral-500">
            <div className="w-8 h-8 border-3 border-[#14307a] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Loading booking requests…
          </div>
        ) : error ? (
          <div className="p-8 text-center text-xs text-red-600">{error}</div>
        ) : requests.length === 0 ? (
          <div className="p-12 text-center text-xs text-[#6b7468]">
            <Inbox size={36} className="mx-auto text-neutral-300 mb-2" />
            <p className="font-bold text-sm text-neutral-700">No booking requests found</p>
            <p className="text-[11px] text-neutral-400 mt-1">
              There are no online booking requests in the "{activeTab.replace(/_/g, " ")}" tab matching your filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#f8fafc] text-neutral-500 font-bold text-[11px] uppercase border-b border-[#e1d8c6]">
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Guest Name & Pax</th>
                  <th className="py-3 px-4">Dates & Nights</th>
                  <th className="py-3 px-4">Room Type</th>
                  <th className="py-3 px-4">Amount / Advance</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Waiting (SLA)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1d8c6]/60">
                {requests.map(req => (
                  <tr
                    key={req.id}
                    className="hover:bg-amber-50/40 transition-colors"
                  >
                    {/* Reference */}
                    <td className="py-3 px-4 font-mono font-bold text-[#14307a]">
                      <div>{req.reference}</div>
                      {req.externalReference && (
                        <div className="text-[10px] text-neutral-400 font-sans">
                          Ref: {req.externalReference}
                        </div>
                      )}
                    </td>

                    {/* Guest Name & Pax */}
                    <td className="py-3 px-4">
                      <div className="font-bold text-neutral-900">{req.guestName}</div>
                      <div className="text-[11px] text-neutral-500">
                        📞 {req.guestMobile} · {req.adults}A {req.children > 0 ? `+ ${req.children}C` : ""}
                      </div>
                    </td>

                    {/* Dates & Nights */}
                    <td className="py-3 px-4">
                      <div className="font-medium text-neutral-800">
                        {req.checkInDate} → {req.checkOutDate}
                      </div>
                      <div className="text-[11px] text-neutral-500 font-semibold">
                        {req.nights} night(s)
                      </div>
                    </td>

                    {/* Room Type */}
                    <td className="py-3 px-4 font-semibold text-neutral-800">
                      <div>{req.requestedRoomTypeName}</div>
                      {req.assignedRoomNumber && (
                        <div className="text-[11px] text-emerald-700 font-bold">
                          Assigned: Room {req.assignedRoomNumber}
                        </div>
                      )}
                    </td>

                    {/* Amount & Payment */}
                    <td className="py-3 px-4">
                      <div className="font-bold text-neutral-900">
                        {formatPaiseToINR(req.quotedTotalPaise)}
                      </div>
                      <div className="text-[11px]">
                        {req.advancePaidPaise > 0 ? (
                          <span className="text-emerald-700 font-semibold">
                            Adv: {formatPaiseToINR(req.advancePaidPaise)} ({req.paymentStatus})
                          </span>
                        ) : (
                          <span className="text-amber-700 font-semibold">Pay at hotel</span>
                        )}
                      </div>
                    </td>

                    {/* Source */}
                    <td className="py-3 px-4">
                      <span className="capitalize text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-700">
                        {req.source}
                      </span>
                    </td>

                    {/* Waiting SLA */}
                    <td className="py-3 px-4">
                      {renderWaitingTime(req.createdAt, req.status)}
                    </td>

                    {/* Status Badge */}
                    <td className="py-3 px-4">
                      {renderStatusBadge(req.status)}
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                      {req.status === "ready_for_arrival" ? (
                        <Button
                          size="sm"
                          data-action="checkin"
                          onClick={() => {
                            navigate("/checkin", {
                              state: {
                                onlineBookingId: req.id,
                                onlineBooking: req,
                                reservation: {
                                  assignedRoomId: req.assignedRoomId,
                                  guestName: req.guestName,
                                  mobile: req.guestMobile,
                                  checkInDate: req.checkInDate,
                                  checkOutDate: req.checkOutDate,
                                  advancePaise: req.advancePaidPaise
                                }
                              }
                            });
                          }}
                          className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs px-2.5 py-1 min-h-[30px]"
                        >
                          Check-in
                        </Button>
                      ) : null}

                      {["new", "under_review", "pending"].includes(req.status as string) && (
                        <>
                          <Button
                            size="sm"
                            data-action="confirm"
                            onClick={() =>
                              setConfirmTarget({
                                id: req.id,
                                reference: req.reference,
                                guestName: req.guestName,
                                guestMobile: req.guestMobile,
                                guestEmail: req.guestEmail || undefined,
                                checkInDate: req.checkInDate,
                                checkOutDate: req.checkOutDate,
                                nights: req.nights,
                                requestedRoomTypeId: req.requestedRoomTypeId,
                                requestedRoomTypeName: req.requestedRoomTypeName,
                                quotedTotalPaise: req.quotedTotalPaise,
                                advancePaidPaise: req.advancePaidPaise,
                                suggestedRoomNumber: (req as any).suggestedRoomNumber
                              })
                            }
                            className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs px-2.5 py-1 min-h-[30px] inline-flex items-center gap-1"
                          >
                            <CheckCircle2 size={12} /> Confirm
                          </Button>
                          <Button
                            size="sm"
                            data-action="cancel"
                            onClick={() =>
                              setCancelTarget({
                                id: req.id,
                                reference: req.reference,
                                guestName: req.guestName,
                                status: req.status,
                                advancePaidPaise: req.advancePaidPaise
                              })
                            }
                            className="bg-red-600 hover:bg-red-700 text-white font-bold text-xs px-2.5 py-1 min-h-[30px] inline-flex items-center gap-1"
                          >
                            <XCircle size={12} /> Cancel
                          </Button>
                        </>
                      )}

                      <Button
                        variant="secondary"
                        size="sm"
                        data-action="review"
                        onClick={() => navigate(`/online-bookings/review/${req.id}`)}
                        className="text-xs px-2.5 py-1 font-semibold min-h-[30px] inline-flex items-center gap-1"
                      >
                        <span>Review</span>
                        <ArrowRight size={12} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmBookingModal
        open={Boolean(confirmTarget)}
        booking={confirmTarget}
        onClose={() => setConfirmTarget(null)}
        onConfirmed={async result => {
          setConfirmTarget(null);
          await loadData();
          setSummaryModal({
            open: true,
            summary: result.summary,
            alerts: result.alerts || []
          });
        }}
      />

      <CancelBookingModal
        open={Boolean(cancelTarget)}
        booking={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onCancelled={async result => {
          setCancelTarget(null);
          await loadData();
          setSummaryModal({
            open: true,
            summary: result.summary,
            alerts: result.alerts || []
          });
        }}
      />

      <PostActionSummaryModal
        open={summaryModal.open}
        summary={summaryModal.summary}
        alerts={summaryModal.alerts}
        onClose={() => setSummaryModal(prev => ({ ...prev, open: false }))}
      />
    </div>
  );
};
export default OnlineBookingsPage;
