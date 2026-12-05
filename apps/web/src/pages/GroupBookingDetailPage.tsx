import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ArrowLeft, CheckCircle2, FileText, KeyRound, Printer, Users, CreditCard, ShieldAlert } from "lucide-react";

function fmtRs(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const GroupBookingDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"overview" | "rooms" | "guests" | "folio" | "payments" | "documents" | "history">("overview");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Quick action states
  const [payAmountRs, setPayAmountRs] = useState(0);
  const [payMode, setPayMode] = useState("UPI");
  const [roomingUrl, setRoomingUrl] = useState<string | null>(null);
  const [newGuestName, setNewGuestName] = useState("");
  const [newGuestRoomId, setNewGuestRoomId] = useState("");
  const [newGuestIdNumber, setNewGuestIdNumber] = useState("");
  const [isCreditSale, setIsCreditSale] = useState(false);

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/group-bookings/${id}`);
      if (res.ok) {
        const data = await res.json();
        setDetail(data);
        if (data.rooms?.[0]?.id && !newGuestRoomId) {
          setNewGuestRoomId(data.rooms[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [id]);

  const runAction = async (url: string, body: any, successText: string) => {
    setErr(null);
    setMsg(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "Action failed");
      return;
    }
    setMsg(successText);
    await loadDetail();
  };

  if (loading) return <div className="p-8 text-center text-xs">Loading group booking...</div>;
  if (!detail) return <div className="p-8 text-center text-xs text-red-600">Group booking not found.</div>;

  const { group, leadGuest, company, rooms, guests, paymentSchedule, folioRule, statusHistory, invoices, pricing } = detail;

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <button onClick={() => navigate("/group-bookings")} className="text-xs text-[#14307a] font-semibold flex items-center gap-1 mb-1">
            <ArrowLeft size={14} /> Back to Group Bookings
          </button>
          <h1 className="text-xl font-bold text-[#14307a] flex items-center gap-2">
            <span>{group.group_code}</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 uppercase">{String(group.status).replace(/_/g, " ")}</span>
          </h1>
          <p className="text-xs text-[#6b7468]">
            {company ? `${company.name} (GSTIN: ${company.gstin || "N/A"})` : leadGuest?.fullName} · {(group.check_in_at || "").slice(0, 10)} → {(group.check_out_at || "").slice(0, 10)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {["quotation", "tentative"].includes(group.status) && (
            <button
              onClick={() => runAction(`/api/v1/group-bookings/${group.id}/confirm`, {}, "Group booking confirmed.")}
              className="px-3 py-2 text-xs font-bold rounded-lg bg-emerald-700 text-white"
            >
              Confirm Group
            </button>
          )}
          {["confirmed", "partly_checked_in", "tentative"].includes(group.status) && (
            <button
              onClick={() => runAction(`/api/v1/group-bookings/${group.id}/check-in`, { skipIdReason: "Pending verification at desk" }, "Group checked in.")}
              className="px-3 py-2 text-xs font-bold rounded-lg bg-[#14307a] text-white"
            >
              Check-In Group
            </button>
          )}
          {["partly_checked_in", "checked_in"].includes(group.status) && (
            <button
              onClick={() =>
                runAction(
                  `/api/v1/group-bookings/${group.id}/check-out`,
                  { paymentMode: payMode, isCreditSale },
                  "Group checked out & GST Invoice issued."
                )
              }
              className="px-3 py-2 text-xs font-bold rounded-lg bg-amber-600 text-white"
            >
              Check-Out & Issue Invoice
            </button>
          )}
          {!["checked_in", "checked_out", "cancelled"].includes(group.status) && (
            <button
              onClick={() => {
                const reason = window.prompt("Cancellation reason:");
                if (reason) runAction(`/api/v1/group-bookings/${group.id}/cancel`, { reason }, "Group cancelled.");
              }}
              className="px-3 py-2 text-xs font-bold rounded-lg border border-red-300 text-red-700"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {msg && <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-lg">{msg}</div>}
      {err && <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg">{err}</div>}

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ["overview", "Overview"],
            ["rooms", `Rooms (${rooms.length})`],
            ["guests", `Guests (${guests.length})`],
            ["folio", "Charges & Folio"],
            ["payments", "Payments & Schedule"],
            ["documents", "Documents"],
            ["history", "History"]
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap ${
              tab === key ? "bg-[#14307a] text-white" : "bg-white border border-[#e1d8c6] text-[#14307a]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] text-xs space-y-4">
        {tab === "overview" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h3 className="font-bold text-sm text-[#14307a]">Group Summary</h3>
              <div><strong>Lead Guest:</strong> {leadGuest?.fullName} ({leadGuest?.mobile})</div>
              <div><strong>Purpose / Source:</strong> {group.purpose} · {group.source}</div>
              <div><strong>Grand Total:</strong> {fmtRs(pricing.grandTotalPaise)}</div>
              <div><strong>Advance Paid:</strong> {fmtRs(pricing.advancePaidPaise)}</div>
              <div><strong>Balance Due:</strong> {fmtRs(pricing.balanceDuePaise)}</div>
            </div>
            <div className="space-y-2">
              <h3 className="font-bold text-sm text-[#14307a]">Tax Breakdown</h3>
              {pricing.rateSummaries.map((rs: any) => (
                <div key={rs.ratePercent} className="flex justify-between border-b pb-1">
                  <span>GST @ {rs.ratePercent}% (Taxable {fmtRs(rs.taxablePaise)})</span>
                  <span className="font-semibold">{fmtRs(rs.totalTaxPaise)}</span>
                </div>
              ))}
              {["owner", "manager"].includes(user?.role || "") && (
                <label className="flex items-center gap-2 pt-2 font-semibold text-amber-800">
                  <input type="checkbox" checked={isCreditSale} onChange={e => setIsCreditSale(e.target.checked)} />
                  Check-out as Unpaid Company Credit Sale
                </label>
              )}
            </div>
          </div>
        )}

        {tab === "rooms" && (
          <div className="space-y-2">
            {rooms.map((r: any) => (
              <div key={r.id} className="p-3 border rounded-lg flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-sm">Room {r.room_number}</span> · {r.room_type_name}
                  {r.is_driver_room && <span className="ml-2 px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded text-[10px] font-bold">DRIVER ROOM</span>}
                  <div className="text-[#6b7468]">{(r.check_in_at || "").slice(0, 10)} → {(r.check_out_at || "").slice(0, 10)} · {fmtRs(r.applied_rate_paise)}/night</div>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-[10px]">{r.status}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "guests" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5"><Users size={15} /> Rooming List</h3>
              <button
                onClick={async () => {
                  const res = await fetch(`/api/v1/group-bookings/${group.id}/rooming-link`, { method: "POST" });
                  const data = await res.json();
                  if (res.ok) setRoomingUrl(`${window.location.origin}${data.urlPath}`);
                }}
                className="px-3 py-1.5 bg-[#14307a] text-white rounded font-bold flex items-center gap-1"
              >
                <KeyRound size={13} /> Generate Pre-Arrival Link
              </button>
            </div>
            {roomingUrl && (
              <div className="p-2.5 bg-blue-50 border border-blue-200 rounded font-mono text-[11px] break-all">
                Share with Lead Guest (expires at check-out): <a href={roomingUrl} target="_blank" rel="noreferrer" className="underline text-[#14307a]">{roomingUrl}</a>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-2.5 bg-[#f3ece0]/40 rounded-lg">
              <input placeholder="Guest Full Name" value={newGuestName} onChange={e => setNewGuestName(e.target.value)} className="p-1.5 border rounded bg-white" />
              <select value={newGuestRoomId} onChange={e => setNewGuestRoomId(e.target.value)} className="p-1.5 border rounded bg-white">
                {rooms.map((r: any) => (
                  <option key={r.id} value={r.id}>Room {r.room_number}</option>
                ))}
              </select>
              <input placeholder="ID Number (masked)" value={newGuestIdNumber} onChange={e => setNewGuestIdNumber(e.target.value)} className="p-1.5 border rounded bg-white" />
              <button
                onClick={() => {
                  if (!newGuestName.trim()) return;
                  runAction(`/api/v1/group-bookings/${group.id}/guests`, {
                    full_name: newGuestName,
                    group_room_id: newGuestRoomId,
                    id_type: "Aadhaar",
                    idNumber: newGuestIdNumber || undefined
                  }, "Guest added to rooming list.");
                  setNewGuestName("");
                  setNewGuestIdNumber("");
                }}
                className="px-3 py-1.5 bg-emerald-700 text-white rounded font-bold"
              >
                + Add Guest
              </button>
            </div>
            <div className="space-y-1.5">
              {guests.map((g: any) => (
                <div key={g.id} className="p-2 border rounded flex justify-between items-center">
                  <div>
                    <span className="font-bold">{g.full_name}</span> ({g.guest_category}) · Room {g.room_number || "Unassigned"} · ID: {g.id_number_masked || "Pending"}
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${g.id_verification_status === "verified" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                    {g.id_verification_status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "folio" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <span className="font-bold">Billing Mode:</span>
              <button
                onClick={() => runAction(`/api/v1/group-bookings/${group.id}/folio-rules`, { ruleMode: "master_all" }, "Updated to Master Folio.")}
                className={`px-3 py-1.5 rounded border font-bold ${folioRule?.rule_mode === "master_all" ? "bg-[#14307a] text-white" : "bg-white"}`}
              >
                Master Folio (All Charges)
              </button>
              <button
                onClick={() => runAction(`/api/v1/group-bookings/${group.id}/folio-rules`, { ruleMode: "split_rooms_master_extras_room" }, "Updated to Split Billing.")}
                className={`px-3 py-1.5 rounded border font-bold ${folioRule?.rule_mode === "split_rooms_master_extras_room" ? "bg-[#14307a] text-white" : "bg-white"}`}
              >
                Split (Rooms to Master, Extras to Room)
              </button>
            </div>
            <div className="space-y-1">
              {pricing.explanationLines.map((l: any, i: number) => (
                <div key={i} className="flex justify-between p-2 border-b">
                  <span>{l.description}</span>
                  <span className="font-semibold">{fmtRs(l.totalPaise)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "payments" && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 items-center p-3 bg-[#f3ece0]/40 rounded-lg">
              <CreditCard size={16} className="text-[#14307a]" />
              <input type="number" placeholder="Amount ₹" value={payAmountRs || ""} onChange={e => setPayAmountRs(Number(e.target.value))} className="p-1.5 border rounded bg-white w-28" />
              <select value={payMode} onChange={e => setPayMode(e.target.value)} className="p-1.5 border rounded bg-white">
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
              <button
                onClick={() => {
                  if (payAmountRs <= 0) return;
                  runAction(`/api/v1/group-bookings/${group.id}/payments`, { amountPaise: Math.round(payAmountRs * 100), paymentMode: payMode }, "Payment recorded.");
                  setPayAmountRs(0);
                }}
                className="px-3 py-1.5 bg-emerald-700 text-white rounded font-bold"
              >
                Record Payment
              </button>
            </div>
            <div className="space-y-1.5">
              {paymentSchedule.map((s: any) => (
                <div key={s.id} className="p-2 border rounded flex justify-between">
                  <span>{s.label} (Due: {s.due_date})</span>
                  <span className="font-bold">{fmtRs(s.paid_amount_paise)} / {fmtRs(s.due_amount_paise)} ({s.status})</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "documents" && (
          <div className="space-y-3">
            <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5"><FileText size={15} /> Printable Group Documents</h3>
            <div className="flex flex-wrap gap-2">
              <a href={`/api/v1/group-bookings/${group.id}/documents/quotation?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 border rounded-lg font-bold hover:bg-[#f3ece0] flex items-center gap-1">
                <Printer size={14} /> Proforma / Quotation
              </a>
              <a href={`/api/v1/group-bookings/${group.id}/documents/confirmation_voucher?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 border rounded-lg font-bold hover:bg-[#f3ece0] flex items-center gap-1">
                <CheckCircle2 size={14} /> Confirmation Voucher
              </a>
              <a href={`/api/v1/group-bookings/${group.id}/documents/advance_receipt?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 border rounded-lg font-bold hover:bg-[#f3ece0] flex items-center gap-1">
                <Printer size={14} /> Advance Receipt (A4)
              </a>
              <a href={`/api/v1/group-bookings/${group.id}/documents/grc_sheet?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 border rounded-lg font-bold hover:bg-[#f3ece0] flex items-center gap-1">
                <Printer size={14} /> Group GRC Sheet
              </a>
              {invoices.length > 0 && (
                <>
                  <a href={`/api/v1/group-bookings/${group.id}/documents/gst_invoice?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 bg-[#14307a] text-white rounded-lg font-bold flex items-center gap-1">
                    <Printer size={14} /> GST Invoice (A4)
                  </a>
                  <a href={`/api/v1/group-bookings/${group.id}/documents/gst_invoice?format=a5`} target="_blank" rel="noreferrer" className="px-3 py-2 bg-[#14307a] text-white rounded-lg font-bold">
                    A5
                  </a>
                  <a href={`/api/v1/group-bookings/${group.id}/documents/gst_invoice?format=80mm`} target="_blank" rel="noreferrer" className="px-3 py-2 bg-[#14307a] text-white rounded-lg font-bold">
                    80mm
                  </a>
                </>
              )}
              <a href={`/api/v1/group-bookings/${group.id}/documents/id_copy_sheet`} target="_blank" rel="noreferrer" className="px-3 py-2 border border-amber-400 text-amber-900 bg-amber-50 rounded-lg font-bold flex items-center gap-1">
                <ShieldAlert size={14} /> Internal ID Copy Sheet (Masked)
              </a>
            </div>
          </div>
        )}

        {tab === "history" && (
          <div className="space-y-2">
            {statusHistory.map((h: any) => (
              <div key={h.id} className="p-2 border-l-4 border-[#14307a] bg-slate-50 rounded">
                <div className="font-bold">{h.to_status} <span className="font-normal text-[#6b7468]">({new Date(h.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })})</span></div>
                <div>{h.reason}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
