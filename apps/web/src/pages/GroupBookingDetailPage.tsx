import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileText,
  KeyRound,
  Printer,
  ShieldAlert,
  Sparkles,
  Upload,
  Users,
  Utensils
} from "lucide-react";

function fmtRs(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const GroupBookingDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<
    "overview" | "rooms" | "food" | "services" | "members" | "folio" | "payments" | "documents" | "history"
  >("overview");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // V2 Data States
  const [meals, setMeals] = useState<any[]>([]);
  const [setMenus, setSetMenus] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [serviceCatalogue, setServiceCatalogue] = useState<any[]>([]);
  const [itinerary, setItinerary] = useState<any[]>([]);
  const [membersData, setMembersData] = useState<{ members: any[]; progress: any }>({
    members: [],
    progress: { total: 0, checkedIn: 0, verified: 0, arrived: 0 }
  });

  // Quick action states
  const [payAmountRs, setPayAmountRs] = useState(0);
  const [payMode, setPayMode] = useState("UPI");
  const [isCreditSale, setIsCreditSale] = useState(false);

  // Food Form State
  const [mealDate, setMealDate] = useState(new Date().toISOString().slice(0, 10));
  const [mealTime, setMealTime] = useState("13:00");
  const [mealPlace, setMealPlace] = useState<"restaurant" | "terrace" | "in_room" | "packed">("restaurant");
  const [mealAdults, setMealAdults] = useState(10);
  const [mealChildren, setMealChildren] = useState(1);
  const [mealMode, setMealMode] = useState<"set_menu" | "a_la_carte">("a_la_carte");
  const [selectedSetMenuId, setSelectedSetMenuId] = useState("");
  const [selectedMenuItemId, setSelectedMenuItemId] = useState("");
  const [selectedMenuItemQty, setSelectedMenuItemQty] = useState(11);
  const [mealCartItems, setMealCartItems] = useState<Array<{ menuItemId: string; menuItemName: string; unitPricePaise: number; quantity: number }>>([]);
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const [dietVeg, setDietVeg] = useState(4);
  const [dietNonVeg, setDietNonVeg] = useState(7);
  const [dietJain, setDietJain] = useState(0);
  const [allergyNote, setAllergyNote] = useState("");

  // Service Form State
  const [svcCatId, setSvcCatId] = useState("svc_bonfire");
  const [svcQty, setSvcQty] = useState(1);
  const [svcDate, setSvcDate] = useState(new Date().toISOString().slice(0, 10));
  const [svcTime, setSvcTime] = useState("19:30");
  const [svcNote, setSvcNote] = useState("");

  // Member Form State
  const [memberSearch, setMemberSearch] = useState("");
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberRoomId, setNewMemberRoomId] = useState("");
  const [newMemberIdType, setNewMemberIdType] = useState("Passport");
  const [newMemberIdNumber, setNewMemberIdNumber] = useState("");
  const [scanQueueIdx, setScanQueueIdx] = useState<number | null>(null);
  const [memberLinkUrl, setMemberLinkUrl] = useState<string | null>(null);

  // Invoice Print Options
  const [invoiceMode, setInvoiceMode] = useState<"compact" | "detailed">("detailed");
  const [includeRoomingAnnexure, setIncludeRoomingAnnexure] = useState(false);
  const [includeStatementAnnexure, setIncludeStatementAnnexure] = useState(false);

  // Edit Group Info State
  const [editingGroup, setEditingGroup] = useState(false);
  const [editGroupForm, setEditGroupForm] = useState({
    groupName: "",
    purpose: "family",
    source: "phone",
    leadName: "",
    leadMobile: "",
    leadEmail: "",
    leadAddress: "",
    checkInDate: "",
    checkOutDate: "",
    poNumber: "",
    notes: ""
  });

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [detRes, mealsRes, smRes, menuRes, svcRes, catRes, itinRes, mbrRes] = await Promise.all([
        fetch(`/api/v1/group-bookings/${id}`),
        fetch(`/api/v1/group-bookings/${id}/meals`),
        fetch(`/api/v1/group-bookings/catalogue/set-menus`),
        fetch(`/api/v1/orders/menu`),
        fetch(`/api/v1/group-bookings/${id}/services`),
        fetch(`/api/v1/group-bookings/catalogue/services`),
        fetch(`/api/v1/group-bookings/${id}/itinerary`),
        fetch(`/api/v1/group-bookings/${id}/members`)
      ]);

      if (detRes.ok) {
        const data = await detRes.json();
        setDetail(data);
        if (data.rooms?.[0]?.id && !newMemberRoomId) setNewMemberRoomId(data.rooms[0].id);
        if (data.group?.check_in_at) {
          const d = data.group.check_in_at.slice(0, 10);
          setMealDate(d);
          setSvcDate(d);
        }
      }
      if (mealsRes.ok) setMeals((await mealsRes.json()).meals || []);
      if (smRes.ok) setSetMenus((await smRes.json()).setMenus || []);
      if (menuRes.ok) {
        const md = await menuRes.json();
        const items = md.items || md.menuItems || [];
        setMenuItems(items);
        if (items[0]?.id && !selectedMenuItemId) setSelectedMenuItemId(items[0].id);
      }
      if (svcRes.ok) setServices((await svcRes.json()).services || []);
      if (catRes.ok) setServiceCatalogue((await catRes.json()).services || []);
      if (itinRes.ok) setItinerary((await itinRes.json()).itinerary || []);
      if (mbrRes.ok) {
        const mData = await mbrRes.json();
        setMembersData({ members: mData.members || [], progress: mData.progress || { total: 0, checkedIn: 0, verified: 0 } });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [id]);

  const runAction = async (url: string, body: any, successText: string, method: "POST" | "PATCH" | "DELETE" = "POST") => {
    setErr(null);
    setMsg(null);
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: method === "DELETE" ? undefined : JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "Action failed");
      return null;
    }
    setMsg(successText);
    await loadDetail();
    return data;
  };

  if (loading) return <div className="p-8 text-center text-xs">Loading group booking...</div>;
  if (!detail) return <div className="p-8 text-center text-xs text-red-600">Group booking not found.</div>;

  const { group, leadGuest, company, rooms, paymentSchedule, folioRule, statusHistory, invoices, pricing } = detail;

  const filteredMembers = membersData.members.filter(
    m =>
      !memberSearch.trim() ||
      m.full_name.toLowerCase().includes(memberSearch.toLowerCase()) ||
      String(m.room_number || "").includes(memberSearch)
  );

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <button onClick={() => navigate("/group-bookings")} className="text-xs text-[#14307a] font-semibold flex items-center gap-1 mb-1">
            <ArrowLeft size={14} /> Back to Group Bookings
          </button>
          <h1 className="text-xl font-bold text-[#14307a] flex items-center gap-2 flex-wrap">
            <span>{group.group_code}</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 uppercase">{String(group.status).replace(/_/g, " ")}</span>
          </h1>
          <p className="text-xs text-[#6b7468]">
            {company ? `${company.name} (GSTIN: ${company.gstin || "N/A"})` : leadGuest?.fullName} · {(group.check_in_at || "").slice(0, 10)} → {(group.check_out_at || "").slice(0, 10)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {["quotation", "tentative"].includes(group.status) && (
            <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/confirm`, {}, "Group booking confirmed.")} className="px-3 py-2 text-xs font-bold rounded-lg bg-emerald-700 text-white">
              Confirm Group
            </button>
          )}
          {["confirmed", "partly_checked_in", "tentative"].includes(group.status) && (
            <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/check-in`, { skipIdReason: "Pending verification at desk" }, "Group checked in.")} className="px-3 py-2 text-xs font-bold rounded-lg bg-[#14307a] text-white">
              Check-In Group
            </button>
          )}
          {["partly_checked_in", "checked_in"].includes(group.status) && (
            <button
              onClick={() => runAction(`/api/v1/group-bookings/${group.id}/check-out`, { paymentMode: payMode, isCreditSale }, "Group checked out & GST Invoice issued.")}
              className="px-3 py-2 text-xs font-bold rounded-lg bg-amber-600 text-white"
            >
              Check-Out & Issue Invoice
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
            ["food", `Food & Dining (${meals.length})`],
            ["services", `Services (${services.length})`],
            ["members", `Members & Check-in (${membersData.members.length})`],
            ["folio", "Charges & Folio"],
            ["payments", "Payments"],
            ["documents", "Documents"],
            ["history", "History"]
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            data-testid={`tab-${key}`}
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
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-[#14307a]">Group Summary</h3>
                  {!["checked_out", "cancelled"].includes(group.status) && (
                    <button
                      onClick={() => {
                        setEditGroupForm({
                          groupName: group.group_name || "",
                          purpose: group.purpose || "family",
                          source: group.source || "phone",
                          leadName: leadGuest?.fullName || "",
                          leadMobile: leadGuest?.mobile || "",
                          leadEmail: leadGuest?.email || "",
                          leadAddress: leadGuest?.address || "",
                          checkInDate: (group.check_in_at || "").slice(0, 10),
                          checkOutDate: (group.check_out_at || "").slice(0, 10),
                          poNumber: group.po_number || "",
                          notes: group.notes || ""
                        });
                        setEditingGroup(!editingGroup);
                      }}
                      className="px-2.5 py-1 border border-[#14307a] text-[#14307a] rounded font-bold text-[11px]"
                    >
                      {editingGroup ? "Close Editor" : "✏️ Edit All Info"}
                    </button>
                  )}
                </div>
                <div><strong>Lead Guest:</strong> {leadGuest?.fullName} ({leadGuest?.mobile})</div>
                <div><strong>Purpose / Source:</strong> {group.purpose} · {group.source}</div>
                <div><strong>Grand Total:</strong> {fmtRs(pricing.grandTotalPaise)}</div>
                <div><strong>Advance Paid:</strong> {fmtRs(pricing.advancePaidPaise)}</div>
                <div><strong>Balance Due:</strong> {fmtRs(pricing.balanceDuePaise)}</div>
                {group.notes && <div className="text-[#6b7468]"><strong>Notes:</strong> {group.notes}</div>}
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

            {editingGroup && (
              <div className="p-3 bg-[#f3ece0]/50 border border-[#e1d8c6] rounded-xl space-y-3">
                <div className="font-bold text-[#14307a]">Edit Group & Lead Guest Information</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input placeholder="Group Name" value={editGroupForm.groupName} onChange={e => setEditGroupForm({ ...editGroupForm, groupName: e.target.value })} className="p-2 border rounded bg-white" />
                  <select value={editGroupForm.purpose} onChange={e => setEditGroupForm({ ...editGroupForm, purpose: e.target.value })} className="p-2 border rounded bg-white">
                    <option value="family">Family</option>
                    <option value="tour">Tour</option>
                    <option value="wedding">Wedding</option>
                    <option value="corporate">Corporate</option>
                    <option value="other">Other</option>
                  </select>
                  <select value={editGroupForm.source} onChange={e => setEditGroupForm({ ...editGroupForm, source: e.target.value })} className="p-2 border rounded bg-white">
                    <option value="phone">Phone</option>
                    <option value="walk_in">Walk-in</option>
                    <option value="website">Website</option>
                    <option value="agent">Agent</option>
                  </select>
                  <input placeholder="Lead Name" value={editGroupForm.leadName} onChange={e => setEditGroupForm({ ...editGroupForm, leadName: e.target.value })} className="p-2 border rounded bg-white" />
                  <input placeholder="Lead Mobile" value={editGroupForm.leadMobile} onChange={e => setEditGroupForm({ ...editGroupForm, leadMobile: e.target.value })} className="p-2 border rounded bg-white" />
                  <input placeholder="Lead Email" value={editGroupForm.leadEmail} onChange={e => setEditGroupForm({ ...editGroupForm, leadEmail: e.target.value })} className="p-2 border rounded bg-white" />
                  <input type="date" value={editGroupForm.checkInDate} onChange={e => setEditGroupForm({ ...editGroupForm, checkInDate: e.target.value })} className="p-2 border rounded bg-white" />
                  <input type="date" value={editGroupForm.checkOutDate} onChange={e => setEditGroupForm({ ...editGroupForm, checkOutDate: e.target.value })} className="p-2 border rounded bg-white" />
                  <input placeholder="PO Number" value={editGroupForm.poNumber} onChange={e => setEditGroupForm({ ...editGroupForm, poNumber: e.target.value })} className="p-2 border rounded bg-white" />
                </div>
                <input placeholder="Address" value={editGroupForm.leadAddress} onChange={e => setEditGroupForm({ ...editGroupForm, leadAddress: e.target.value })} className="w-full p-2 border rounded bg-white" />
                <input placeholder="Notes" value={editGroupForm.notes} onChange={e => setEditGroupForm({ ...editGroupForm, notes: e.target.value })} className="w-full p-2 border rounded bg-white" />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setEditingGroup(false)} className="px-3 py-1.5 border rounded bg-white font-bold">Cancel</button>
                  <button
                    onClick={async () => {
                      const ok = await runAction(
                        `/api/v1/group-bookings/${group.id}`,
                        {
                          groupName: editGroupForm.groupName,
                          purpose: editGroupForm.purpose,
                          source: editGroupForm.source,
                          poNumber: editGroupForm.poNumber,
                          notes: editGroupForm.notes,
                          checkInAt: `${editGroupForm.checkInDate}T12:00:00+05:30`,
                          checkOutAt: `${editGroupForm.checkOutDate}T09:30:00+05:30`,
                          leadGuest: {
                            fullName: editGroupForm.leadName,
                            mobile: editGroupForm.leadMobile,
                            email: editGroupForm.leadEmail,
                            address: editGroupForm.leadAddress
                          }
                        },
                        "All group booking details updated.",
                        "PATCH"
                      );
                      if (ok) setEditingGroup(false);
                    }}
                    className="px-4 py-1.5 bg-[#14307a] text-white rounded font-bold"
                  >
                    Save Group Changes
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "rooms" && (
          <div className="space-y-2">
            {rooms.map((r: any) => (
              <div key={r.id} className="p-3 border rounded-lg flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-sm">Room {r.room_number}</span> · {r.room_type_name}
                  <div className="text-[#6b7468]">{(r.check_in_at || "").slice(0, 10)} → {(r.check_out_at || "").slice(0, 10)} · {fmtRs(r.applied_rate_paise)}/night</div>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-[10px]">{r.status}</span>
              </div>
            ))}
          </div>
        )}

        {tab === "food" && (
          <div className="space-y-4">
            <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5">
              <Utensils size={15} /> Schedule Group Meal Pre-Order (No Kitchen Alarm Until Prep Time)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 bg-[#f3ece0]/40 rounded-lg border">
              <input type="date" value={mealDate} onChange={e => setMealDate(e.target.value)} className="p-1.5 border rounded bg-white" />
              <input type="time" value={mealTime} onChange={e => setMealTime(e.target.value)} className="p-1.5 border rounded bg-white" />
              <select value={mealPlace} onChange={e => setMealPlace(e.target.value as any)} className="p-1.5 border rounded bg-white">
                <option value="restaurant">Restaurant</option>
                <option value="terrace">Terrace</option>
                <option value="in_room">In-Room Delivery</option>
                <option value="packed">Packed</option>
              </select>
              <select value={mealMode} onChange={e => setMealMode(e.target.value as any)} className="p-1.5 border rounded bg-white">
                <option value="a_la_carte">A La Carte</option>
                <option value="set_menu">Set Menu Package</option>
              </select>
              <input type="number" placeholder="Adults" value={mealAdults} onChange={e => setMealAdults(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="number" placeholder="Children" value={mealChildren} onChange={e => setMealChildren(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              {mealMode === "set_menu" ? (
                <select value={selectedSetMenuId} onChange={e => setSelectedSetMenuId(e.target.value)} className="sm:col-span-2 p-1.5 border rounded bg-white">
                  <option value="">Select Set Menu...</option>
                  {setMenus.map(sm => (
                    <option key={sm.id} value={sm.id}>{sm.name} ({fmtRs(sm.price_per_adult_paise)}/adult)</option>
                  ))}
                </select>
              ) : (
                <div className="sm:col-span-2 flex gap-1.5">
                  <select value={selectedMenuItemId} onChange={e => setSelectedMenuItemId(e.target.value)} className="flex-1 p-1.5 border rounded bg-white">
                    {menuItems.map(mi => (
                      <option key={mi.id} value={mi.id}>{mi.name} ({fmtRs(mi.pricePaise ?? mi.price_paise ?? 0)})</option>
                    ))}
                  </select>
                  <input type="number" min={1} value={selectedMenuItemQty} onChange={e => setSelectedMenuItemQty(Number(e.target.value))} className="w-16 p-1.5 border rounded bg-white" placeholder="Qty" />
                  <button
                    type="button"
                    onClick={() => {
                      const mi = menuItems.find(x => x.id === selectedMenuItemId);
                      if (!mi) return;
                      const price = mi.pricePaise ?? mi.price_paise ?? 0;
                      setMealCartItems(prev => {
                        const existing = prev.find(p => p.menuItemId === mi.id);
                        if (existing) {
                          return prev.map(p => (p.menuItemId === mi.id ? { ...p, quantity: p.quantity + Math.max(1, selectedMenuItemQty) } : p));
                        }
                        return [...prev, { menuItemId: mi.id, menuItemName: mi.name, unitPricePaise: price, quantity: Math.max(1, selectedMenuItemQty) }];
                      });
                    }}
                    className="px-2.5 py-1.5 bg-emerald-700 text-white rounded font-bold whitespace-nowrap"
                  >
                    + Add Dish
                  </button>
                </div>
              )}
              {mealMode === "a_la_carte" && mealCartItems.length > 0 && (
                <div className="sm:col-span-4 p-2 bg-white border rounded space-y-1">
                  <div className="font-bold text-[#14307a]">Selected Menu Items ({mealCartItems.length})</div>
                  {mealCartItems.map(ci => (
                    <div key={ci.menuItemId} className="flex justify-between items-center text-[11px]">
                      <span>{ci.menuItemName} × {ci.quantity} ({fmtRs(ci.unitPricePaise * ci.quantity)})</span>
                      <button
                        type="button"
                        onClick={() => setMealCartItems(prev => prev.filter(x => x.menuItemId !== ci.menuItemId))}
                        className="text-red-600 font-bold"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <input type="number" placeholder="Veg Count" value={dietVeg} onChange={e => setDietVeg(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="number" placeholder="Non-Veg Count" value={dietNonVeg} onChange={e => setDietNonVeg(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="number" placeholder="Jain Count" value={dietJain} onChange={e => setDietJain(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input placeholder="Allergy Note (shown large on KOT)" value={allergyNote} onChange={e => setAllergyNote(e.target.value)} className="p-1.5 border rounded bg-white" />
              <div className="sm:col-span-4 flex flex-wrap gap-2">
                {editingMealId ? (
                  <>
                    <button
                      onClick={async () => {
                        const itemsPayload =
                          mealMode === "a_la_carte"
                            ? mealCartItems.length > 0
                              ? mealCartItems.map(c => ({ menuItemId: c.menuItemId, quantity: c.quantity }))
                              : selectedMenuItemId
                              ? [{ menuItemId: selectedMenuItemId, quantity: selectedMenuItemQty }]
                              : []
                            : undefined;
                        const ok = await runAction(
                          `/api/v1/group-bookings/${group.id}/meals/${editingMealId}`,
                          {
                            mealDate,
                            mealTime,
                            place: mealPlace,
                            adultsCount: mealAdults,
                            childrenCount: mealChildren,
                            items: itemsPayload,
                            dietVeg,
                            dietNonVeg,
                            dietJain,
                            allergyNote
                          },
                          "Group food order updated (folio & KOT synced).",
                          "PATCH"
                        );
                        if (ok) {
                          setEditingMealId(null);
                          setMealCartItems([]);
                        }
                      }}
                      className="flex-1 py-2 px-3 bg-amber-600 text-white font-bold rounded-lg"
                    >
                      Save Food Order Changes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMealId(null);
                        setMealCartItems([]);
                      }}
                      className="py-2 px-3 border rounded-lg font-bold bg-white"
                    >
                      Cancel Edit
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={async () => {
                        const itemsPayload =
                          mealMode === "a_la_carte"
                            ? mealCartItems.length > 0
                              ? mealCartItems.map(c => ({ menuItemId: c.menuItemId, quantity: c.quantity }))
                              : selectedMenuItemId
                              ? [{ menuItemId: selectedMenuItemId, quantity: selectedMenuItemQty }]
                              : []
                            : [];
                        const ok = await runAction(
                          `/api/v1/group-bookings/${group.id}/meals`,
                          {
                            mealDate,
                            mealTime,
                            place: mealPlace,
                            adultsCount: mealAdults,
                            childrenCount: mealChildren,
                            selectionMode: mealMode,
                            setMenuId: mealMode === "set_menu" ? selectedSetMenuId : undefined,
                            items: itemsPayload,
                            dietVeg,
                            dietNonVeg,
                            dietJain,
                            allergyNote,
                            shortageAction: "will_purchase"
                          },
                          "Group meal scheduled (posts to final invoice when served)."
                        );
                        if (ok) setMealCartItems([]);
                      }}
                      className="flex-1 py-2 px-3 bg-[#14307a] text-white font-bold rounded-lg"
                    >
                      + Schedule Group Meal
                    </button>
                    <button
                      onClick={async () => {
                        const itemsPayload =
                          mealMode === "a_la_carte"
                            ? mealCartItems.length > 0
                              ? mealCartItems.map(c => ({ menuItemId: c.menuItemId, quantity: c.quantity }))
                              : selectedMenuItemId
                              ? [{ menuItemId: selectedMenuItemId, quantity: selectedMenuItemQty }]
                              : []
                            : [];
                        const ok = await runAction(
                          `/api/v1/group-bookings/${group.id}/meals`,
                          {
                            mealDate,
                            mealTime,
                            place: mealPlace,
                            adultsCount: mealAdults,
                            childrenCount: mealChildren,
                            selectionMode: mealMode,
                            setMenuId: mealMode === "set_menu" ? selectedSetMenuId : undefined,
                            items: itemsPayload,
                            dietVeg,
                            dietNonVeg,
                            dietJain,
                            allergyNote,
                            shortageAction: "will_purchase",
                            serveImmediately: true
                          },
                          "Menu order added & posted to final invoice!"
                        );
                        if (ok) setMealCartItems([]);
                      }}
                      className="flex-1 py-2 px-3 bg-emerald-700 text-white font-bold rounded-lg"
                    >
                      + Add Menu Order & Post to Final Invoice
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-2">
              {meals.map(m => (
                <div key={m.id} className="p-3 border rounded-lg flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">
                      {m.meal_date} @ {m.meal_time} · {m.place.toUpperCase()} ({m.adults_count + m.children_count} Pax)
                    </div>
                    <div className="text-[11px] text-[#6b7468]">
                      Diet: Veg {m.diet_veg}, Non-Veg {m.diet_non_veg}, Jain {m.diet_jain} {m.allergy_note ? `| Allergy: ${m.allergy_note}` : ""} · Total {fmtRs(m.total_paise)}
                      {m.folio_posted_at && <span className="ml-2 text-emerald-700 font-bold">✓ In Final Invoice</span>}
                    </div>
                    {(m.items || []).length > 0 && (
                      <div className="text-[11px] text-[#14307a] mt-0.5">
                        Menu: {m.items.map((it: any) => `${it.menu_item_name} × ${it.quantity}`).join(", ")}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold uppercase text-[10px]">{m.status}</span>
                    {m.status !== "served" && m.status !== "cancelled" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/meals/${m.id}/serve`, {}, "Meal marked SERVED & posted to folio.")}
                        className="px-2.5 py-1 bg-emerald-700 text-white rounded font-bold"
                      >
                        Mark Served
                      </button>
                    )}
                    {group.status !== "checked_out" && m.status !== "cancelled" && (
                      <>
                        <button
                          onClick={() => {
                            setEditingMealId(m.id);
                            setMealDate(m.meal_date);
                            setMealTime(m.meal_time);
                            setMealPlace(m.place);
                            setMealAdults(m.adults_count);
                            setMealChildren(m.children_count || 0);
                            setDietVeg(m.diet_veg || 0);
                            setDietNonVeg(m.diet_non_veg || 0);
                            setDietJain(m.diet_jain || 0);
                            setAllergyNote(m.allergy_note || "");
                            setMealMode(m.selection_mode === "set_menu" ? "set_menu" : "a_la_carte");
                            setMealCartItems(
                              (m.items || []).map((it: any) => ({
                                menuItemId: it.menu_item_id,
                                menuItemName: it.menu_item_name,
                                unitPricePaise: it.override_price_paise ?? it.unit_price_paise ?? 0,
                                quantity: it.quantity
                              }))
                            );
                          }}
                          className="px-2.5 py-1 border border-[#14307a] text-[#14307a] rounded font-bold hover:bg-[#14307a]/5"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => {
                            if (window.confirm("Delete this group food order? This will also remove it from the final invoice if posted.")) {
                              runAction(`/api/v1/group-bookings/${group.id}/meals/${m.id}`, {}, "Group food order deleted.", "DELETE");
                            }
                          }}
                          className="px-2.5 py-1 border border-red-300 text-red-700 rounded font-bold hover:bg-red-50"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "services" && (
          <div className="space-y-4">
            <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5"><Sparkles size={15} /> Services & Extras</h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3 bg-[#f3ece0]/40 rounded-lg border">
              <select value={svcCatId} onChange={e => setSvcCatId(e.target.value)} className="sm:col-span-2 p-1.5 border rounded bg-white">
                {serviceCatalogue.map(c => (
                  <option key={c.id} value={c.id}>{c.name} ({fmtRs(c.default_price_paise)})</option>
                ))}
              </select>
              <input type="number" min={1} value={svcQty} onChange={e => setSvcQty(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="date" value={svcDate} onChange={e => setSvcDate(e.target.value)} className="p-1.5 border rounded bg-white" />
              <input type="time" value={svcTime} onChange={e => setSvcTime(e.target.value)} className="p-1.5 border rounded bg-white" />
              <input placeholder="Place / Note" value={svcNote} onChange={e => setSvcNote(e.target.value)} className="sm:col-span-3 p-1.5 border rounded bg-white" />
              <button
                onClick={() =>
                  runAction(
                    `/api/v1/group-bookings/${group.id}/services`,
                    { catalogueId: svcCatId, quantity: svcQty, serviceDate: svcDate, serviceTime: svcTime, note: svcNote },
                    "Service added & single task created."
                  )
                }
                className="sm:col-span-2 py-1.5 bg-[#14307a] text-white font-bold rounded"
              >
                + Add Service
              </button>
            </div>

            <div className="space-y-2">
              {services.map(s => (
                <div key={s.id} className="p-3 border rounded-lg flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="font-bold">{s.name} (×{s.quantity}) — {fmtRs(s.total_paise)}</div>
                    <div className="text-[11px] text-[#6b7468]">{s.service_date} {s.service_time} · SAC {s.sac_code} ({s.tax_rate_percent}% GST)</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-[10px]">{s.status}</span>
                    {s.status !== "done" && s.status !== "cancelled" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/services/${s.id}/status`, { status: "done" }, "Service marked Done & posted.", "PATCH")}
                        className="px-2.5 py-1 bg-emerald-700 text-white rounded font-bold"
                      >
                        Mark Done
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t">
              <h4 className="font-bold text-[#14307a] mb-2">Group Day-by-Day Itinerary</h4>
              <div className="space-y-1">
                {itinerary.map((it, idx) => (
                  <div key={idx} className="flex justify-between p-2 bg-slate-50 rounded">
                    <span><strong>{it.date} {it.time}</strong> — {it.title}</span>
                    <span className="uppercase text-[10px] font-bold">{it.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "members" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5">
                  <Users size={15} /> All-Member Check-In Board ({membersData.progress.checkedIn} of {membersData.progress.total} checked in, {membersData.progress.verified} verified)
                </h3>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setScanQueueIdx(0)}
                  className="px-3 py-1.5 bg-[#14307a] text-white rounded font-bold"
                >
                  Scan Next Member
                </button>
                <button
                  onClick={() => runAction(`/api/v1/group-bookings/${group.id}/members/check-in`, { skipIdReason: "Desk batch check-in" }, "Checked in all arrived members.")}
                  className="px-3 py-1.5 bg-emerald-700 text-white rounded font-bold"
                >
                  Check In All Arrived
                </button>
              </div>
            </div>

            {scanQueueIdx !== null && membersData.members[scanQueueIdx] && (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>Scanning Member {scanQueueIdx + 1} of {membersData.members.length}:</strong> {membersData.members[scanQueueIdx].full_name} (Aadhaar disabled — use Passport/DL/Voter ID)
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      const mbr = membersData.members[scanQueueIdx];
                      await runAction(`/api/v1/group-bookings/${group.id}/members/${mbr.id}/verify`, { decision: "verified" }, `Verified ${mbr.full_name}`);
                      if (scanQueueIdx + 1 < membersData.members.length) setScanQueueIdx(scanQueueIdx + 1);
                      else setScanQueueIdx(null);
                    }}
                    className="px-3 py-1 bg-emerald-700 text-white rounded font-bold"
                  >
                    Confirm & Next →
                  </button>
                  <button onClick={() => setScanQueueIdx(null)} className="px-2 py-1 border rounded bg-white">Close</button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-2.5 bg-[#f3ece0]/40 rounded-lg">
              <input placeholder="Member Full Name *" value={newMemberName} onChange={e => setNewMemberName(e.target.value)} className="p-1.5 border rounded bg-white" />
              <select value={newMemberRoomId} onChange={e => setNewMemberRoomId(e.target.value)} className="p-1.5 border rounded bg-white">
                {rooms.map((r: any) => (
                  <option key={r.id} value={r.id}>Room {r.room_number}</option>
                ))}
              </select>
              <select value={newMemberIdType} onChange={e => setNewMemberIdType(e.target.value)} className="p-1.5 border rounded bg-white">
                <option value="Passport">Passport</option>
                <option value="Driving License">Driving License</option>
                <option value="Voter ID">Voter ID</option>
              </select>
              <input placeholder="ID Number (Aadhaar disabled)" value={newMemberIdNumber} onChange={e => setNewMemberIdNumber(e.target.value)} className="p-1.5 border rounded bg-white" />
              <button
                onClick={() => {
                  if (!newMemberName.trim()) return;
                  runAction(`/api/v1/group-bookings/${group.id}/members`, {
                    full_name: newMemberName,
                    group_room_id: newMemberRoomId,
                    id_type: newMemberIdType,
                    idNumber: newMemberIdNumber || undefined
                  }, "Member added.");
                  setNewMemberName("");
                  setNewMemberIdNumber("");
                }}
                className="px-3 py-1.5 bg-[#14307a] text-white rounded font-bold"
              >
                + Add Member
              </button>
            </div>

            <input placeholder="Search member name or room..." value={memberSearch} onChange={e => setMemberSearch(e.target.value)} className="w-full p-2 border rounded-lg" />
            {memberLinkUrl && (
              <div className="p-2 bg-blue-50 border border-blue-200 rounded font-mono text-[11px] break-all">
                Member Self-Service Link: {memberLinkUrl}
              </div>
            )}

            <div className="space-y-1.5">
              {filteredMembers.map(m => (
                <div key={m.id} className="p-2.5 border rounded-lg flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="font-bold">
                      {m.full_name} · Room {m.room_number || "Unassigned"} · {m.id_type || "No ID"} {m.id_number_masked || ""}
                    </div>
                    <div className="text-[11px] text-[#6b7468]">
                      Docs: {m.documents_count || 0} · Arrival: {m.arrival_status} · ID: {m.id_status}
                      {m.duplicate_warning && <span className="ml-2 text-red-600 font-bold">{m.duplicate_warning}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <label className="px-2 py-1 border rounded bg-white cursor-pointer flex items-center gap-1 font-semibold">
                      <Upload size={12} /> Upload
                      <input
                        type="file"
                        className="hidden"
                        accept=".jpg,.jpeg,.png,.pdf,.heic"
                        onChange={async e => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const buf = await file.arrayBuffer();
                          const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
                          await runAction(`/api/v1/group-bookings/${group.id}/members/${m.id}/documents`, {
                            docType: "id_front",
                            mimeType: file.type || "image/jpeg",
                            originalFilename: file.name,
                            contentBase64: b64
                          }, `Uploaded document for ${m.full_name}`);
                        }}
                      />
                    </label>
                    <button
                      onClick={async () => {
                        const res = await fetch(`/api/v1/group-bookings/${group.id}/members/${m.id}/upload-link`, { method: "POST" });
                        const d = await res.json();
                        if (res.ok) setMemberLinkUrl(`${window.location.origin}${d.urlPath}`);
                      }}
                      className="px-2 py-1 border rounded font-semibold flex items-center gap-1"
                    >
                      <KeyRound size={12} /> Link
                    </button>
                    {m.id_status !== "verified" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/members/${m.id}/verify`, { decision: "verified" }, `Verified ${m.full_name}`)}
                        className="px-2 py-1 bg-emerald-700 text-white rounded font-bold"
                      >
                        Verify
                      </button>
                    )}
                    {m.arrival_status !== "checked_in" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/members/check-in`, { memberIds: [m.id], skipIdReason: "Desk verification" }, `Checked in ${m.full_name}`)}
                        className="px-2 py-1 bg-[#14307a] text-white rounded font-bold"
                      >
                        Check In
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "folio" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <span className="font-bold">Billing Mode:</span>
              <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/folio-rules`, { ruleMode: "master_all" }, "Updated to Master Folio.")} className={`px-3 py-1.5 rounded border font-bold ${folioRule?.rule_mode === "master_all" ? "bg-[#14307a] text-white" : "bg-white"}`}>
                Master Folio
              </button>
              <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/folio-rules`, { ruleMode: "split_rooms_master_extras_room" }, "Updated to Split Billing.")} className={`px-3 py-1.5 rounded border font-bold ${folioRule?.rule_mode === "split_rooms_master_extras_room" ? "bg-[#14307a] text-white" : "bg-white"}`}>
                Split Billing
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
          <div className="space-y-4">
            <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5"><FileText size={15} /> Printable Group Documents & Improved Invoice</h3>
            <div className="flex flex-wrap gap-4 p-3 bg-[#f3ece0]/40 rounded-lg border">
              <label className="flex items-center gap-1.5 font-semibold">
                Mode:
                <select value={invoiceMode} onChange={e => setInvoiceMode(e.target.value as any)} className="p-1 border rounded bg-white">
                  <option value="detailed">Detailed</option>
                  <option value="compact">Compact</option>
                </select>
              </label>
              <label className="flex items-center gap-1.5 font-semibold">
                <input type="checkbox" checked={includeRoomingAnnexure} onChange={e => setIncludeRoomingAnnexure(e.target.checked)} />
                Include Rooming List Annexure (No IDs)
              </label>
              <label className="flex items-center gap-1.5 font-semibold">
                <input type="checkbox" checked={includeStatementAnnexure} onChange={e => setIncludeStatementAnnexure(e.target.checked)} />
                Include Day-by-Day Statement Annexure
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={`/api/v1/group-bookings/${group.id}/documents/quotation?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 border rounded-lg font-bold hover:bg-[#f3ece0] flex items-center gap-1">
                <Printer size={14} /> Proforma / Quotation
              </a>
              <a href={`/api/v1/group-bookings/${group.id}/documents/confirmation_voucher?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 border rounded-lg font-bold hover:bg-[#f3ece0] flex items-center gap-1">
                <CheckCircle2 size={14} /> Confirmation Voucher
              </a>
              <a href={`/api/v1/group-bookings/${group.id}/documents/grc_sheet?format=a4`} target="_blank" rel="noreferrer" className="px-3 py-2 border rounded-lg font-bold hover:bg-[#f3ece0] flex items-center gap-1">
                <Printer size={14} /> Group GRC Sheet
              </a>
              {invoices.length > 0 && (
                <>
                  <a
                    href={`/api/v1/group-bookings/${group.id}/documents/gst_invoice?format=a4&mode=${invoiceMode}&roomingAnnexure=${includeRoomingAnnexure}&statementAnnexure=${includeStatementAnnexure}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 bg-[#14307a] text-white rounded-lg font-bold flex items-center gap-1"
                  >
                    <Printer size={14} /> GST Invoice (A4)
                  </a>
                  <a
                    href={`/api/v1/group-bookings/${group.id}/documents/gst_invoice?format=a5&mode=${invoiceMode}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 bg-[#14307a] text-white rounded-lg font-bold"
                  >
                    A5
                  </a>
                  <a
                    href={`/api/v1/group-bookings/${group.id}/documents/gst_invoice?format=80mm&mode=${invoiceMode}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 bg-[#14307a] text-white rounded-lg font-bold"
                  >
                    80mm
                  </a>
                </>
              )}
              <a href={`/api/v1/group-bookings/${group.id}/documents/id_copy_sheet`} target="_blank" rel="noreferrer" className="px-3 py-2 border border-amber-400 text-amber-900 bg-amber-50 rounded-lg font-bold flex items-center gap-1">
                <ShieldAlert size={14} /> Internal ID Copy Sheet (Never Emailed)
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
