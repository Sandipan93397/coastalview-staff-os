import React, { useEffect, useState } from "react";
import {
  CheckedInGroupGuestDTO,
  CheckedInGroupItemDTO,
  GstRateMode,
  formatPaiseToINR
} from "@coastal-view/shared";
import { Button } from "./ui/Button";
import { GstToggleControl } from "./ui/GstToggleControl";
import { AlertTriangle, BedDouble, Edit2, Plus, Trash2, Users, X } from "lucide-react";

interface EditCheckedInGroupModalProps {
  isOpen: boolean;
  group: CheckedInGroupItemDTO | null;
  onClose: () => void;
  onSaved: (message: string, keepOpen?: boolean) => void;
}

interface RoomRateDraft {
  roomLineId: string;
  roomNumber: string;
  roomTypeName: string;
  status: string;
  appliedRateRs: string;
  adultsCount: string;
  childrenCount: string;
  extraBed: boolean;
  extraBedChargeRs: string;
  isDriverRoom: boolean;
  roomNote: string;
}

const ID_TYPES = ["", "Driving License", "Passport", "Voter ID", "PAN Card", "Government ID"];

export const EditCheckedInGroupModal: React.FC<EditCheckedInGroupModalProps> = ({
  isOpen,
  group,
  onClose,
  onSaved
}) => {
  const [activeTab, setActiveTab] = useState<"overview" | "rooms" | "guests">("overview");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Tab 1: Overview & Lead
  const [groupName, setGroupName] = useState("");
  const [purpose, setPurpose] = useState("family");
  const [source, setSource] = useState("walk_in");
  const [checkInDate, setCheckInDate] = useState("");
  const [checkOutDate, setCheckOutDate] = useState("");
  const [gstRateMode, setGstRateMode] = useState<GstRateMode>("auto");
  const [notes, setNotes] = useState("");
  const [leadName, setLeadName] = useState("");
  const [leadMobile, setLeadMobile] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadAddress, setLeadAddress] = useState("");
  const [billToType, setBillToType] = useState<"lead_guest" | "company">("lead_guest");
  const [companyName, setCompanyName] = useState("");
  const [companyGstin, setCompanyGstin] = useState("");
  const [companyAddress, setCompanyAddress] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [creditTermsDays, setCreditTermsDays] = useState("0");

  // Tab 2: Rooms
  const [roomDrafts, setRoomDrafts] = useState<RoomRateDraft[]>([]);

  // Tab 3: Rooming List Guests
  const [guestsList, setGuestsList] = useState<CheckedInGroupGuestDTO[]>([]);
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [guestFullName, setGuestFullName] = useState("");
  const [guestMobile, setGuestMobile] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestRoomLineId, setGuestRoomLineId] = useState("");
  const [guestCategory, setGuestCategory] = useState<"adult" | "child" | "driver">("adult");
  const [guestAge, setGuestAge] = useState("");
  const [guestDob, setGuestDob] = useState("");
  const [guestRelation, setGuestRelation] = useState("");
  const [guestIdType, setGuestIdType] = useState("");
  const [guestIdNumber, setGuestIdNumber] = useState("");
  const [guestForeign, setGuestForeign] = useState(false);
  const [guestIsLead, setGuestIsLead] = useState(false);

  const resetGuestForm = (firstRoomId?: string) => {
    setEditingGuestId(null);
    setGuestFullName("");
    setGuestMobile("");
    setGuestEmail("");
    setGuestRoomLineId(firstRoomId || "");
    setGuestCategory("adult");
    setGuestAge("");
    setGuestDob("");
    setGuestRelation("");
    setGuestIdType("");
    setGuestIdNumber("");
    setGuestForeign(false);
    setGuestIsLead(false);
  };

  useEffect(() => {
    if (!isOpen || !group) return;
    setActiveTab("overview");
    setError(null);
    setToast(null);
    setGroupName(group.groupName || "");
    setPurpose(group.purpose || "family");
    setSource(group.source || "walk_in");
    setCheckInDate(String(group.checkInAt || "").slice(0, 10));
    setCheckOutDate(String(group.checkOutAt || "").slice(0, 10));
    setGstRateMode(group.gstRateMode || "auto");
    setNotes(group.notes || "");
    setLeadName(group.leadGuest?.fullName || "");
    setLeadMobile(group.leadGuest?.mobile || "");
    setLeadEmail(group.leadGuest?.email || "");
    setLeadAddress(group.leadGuest?.address || "");
    setBillToType(group.billToType || "lead_guest");
    setCompanyName(group.company?.name || "");
    setCompanyGstin(group.company?.gstin || "");
    setCompanyAddress(group.company?.billingAddress || "");
    setPoNumber(group.poNumber || "");
    setCreditTermsDays(String(group.creditTermsDays || 0));

    setRoomDrafts(
      group.rooms.map(r => ({
        roomLineId: r.roomLineId,
        roomNumber: r.roomNumber,
        roomTypeName: r.roomTypeName,
        status: r.status,
        appliedRateRs: String(Math.round((r.appliedRatePaise || 0) / 100)),
        adultsCount: String(r.adultsCount || 1),
        childrenCount: String(r.childrenCount || 0),
        extraBed: Boolean(r.extraBed),
        extraBedChargeRs: String(Math.round((r.extraBedChargePaise || 0) / 100)),
        isDriverRoom: Boolean(r.isDriverRoom),
        roomNote: r.roomNote || ""
      }))
    );

    setGuestsList(group.guests || []);
    resetGuestForm(group.rooms[0]?.roomLineId || "");
  }, [isOpen, group]);

  if (!isOpen || !group) return null;

  const preserveTimePortion = (originalIso: string, newDate: string, defaultTime: string) => {
    if (!newDate) return originalIso;
    const tPart = String(originalIso || "").includes("T") ? String(originalIso).slice(10) : `T${defaultTime}:00+05:30`;
    return `${newDate}${tPart}`;
  };

  const handleSaveOverviewOrRooms = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setToast(null);
    setSaving(true);
    try {
      const nextCheckInAt = preserveTimePortion(group.checkInAt, checkInDate, "12:00");
      const nextCheckOutAt = preserveTimePortion(group.checkOutAt, checkOutDate, "09:30");

      const body: any = {
        groupName: groupName.trim(),
        purpose,
        source,
        checkInAt: nextCheckInAt,
        checkOutAt: nextCheckOutAt,
        gstRateMode,
        gstOverridePercent:
          gstRateMode === "auto" ? null : Number(gstRateMode),
        notes: notes.trim(),
        billToType,
        poNumber: poNumber.trim() || undefined,
        creditTermsDays: Math.max(0, Number(creditTermsDays || 0)),
        leadGuest: {
          fullName: leadName.trim(),
          mobile: leadMobile.trim(),
          email: leadEmail.trim() || "",
          address: leadAddress.trim() || ""
        },
        roomRates: roomDrafts.map(r => ({
          roomLineId: r.roomLineId,
          appliedRatePaise: Math.max(0, Math.round(Number(r.appliedRateRs || 0) * 100)),
          adultsCount: Math.max(1, Number(r.adultsCount || 1)),
          childrenCount: Math.max(0, Number(r.childrenCount || 0)),
          extraBed: r.extraBed,
          extraBedChargePaise: Math.max(0, Math.round(Number(r.extraBedChargeRs || 0) * 100)),
          isDriverRoom: r.isDriverRoom,
          roomNote: r.roomNote.trim()
        }))
      };

      if (billToType === "company") {
        body.company = {
          name: companyName.trim(),
          gstin: companyGstin.trim() || undefined,
          address: companyAddress.trim() || undefined
        };
      }

      const res = await fetch(`/api/v1/group-bookings/${group.groupBookingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update group details.");
      }
      onSaved(`Updated checked-in group ${group.groupCode} (${groupName.trim()}).`, false);
    } catch (err: any) {
      setError(err.message || "Failed to save group updates.");
    } finally {
      setSaving(false);
    }
  };

  const refreshGuestsFromDetail = async (msg: string) => {
    const res = await fetch(`/api/v1/checkin/checked-in?type=group`, { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      const updatedGroup = (data.groups || []).find(
        (g: CheckedInGroupItemDTO) => g.groupBookingId === group.groupBookingId
      );
      if (updatedGroup) {
        setGuestsList(updatedGroup.guests || []);
      }
    }
    setToast(msg);
    onSaved(msg, true);
  };

  const startEditGuest = (g: CheckedInGroupGuestDTO) => {
    setEditingGuestId(g.id);
    setGuestFullName(g.fullName || "");
    setGuestMobile(g.mobile || "");
    setGuestEmail(g.email || "");
    setGuestRoomLineId(g.groupRoomId || group.rooms[0]?.roomLineId || "");
    setGuestCategory(g.guestCategory || "adult");
    setGuestAge(g.age !== null && g.age !== undefined ? String(g.age) : "");
    setGuestDob(g.dob || "");
    setGuestRelation(g.relation || "");
    setGuestIdType(g.idType || "");
    setGuestIdNumber("");
    setGuestForeign(Boolean(g.isForeignNational));
    setGuestIsLead(Boolean(g.isLead));
    setError(null);
  };

  const handleSaveGroupGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setToast(null);
    if (!guestFullName.trim()) {
      setError("Guest full name is required.");
      return;
    }

    setSaving(true);
    try {
      const payload: any = {
        id: editingGuestId || undefined,
        full_name: guestFullName.trim(),
        mobile: guestMobile.trim() || null,
        email: guestEmail.trim() || null,
        group_room_id: guestRoomLineId || null,
        guest_category: guestCategory,
        age: guestAge !== "" ? Number(guestAge) : null,
        dob: guestDob || null,
        relation: guestRelation.trim() || null,
        id_type: guestIdType || null,
        idNumber: guestIdNumber.trim() || undefined,
        is_foreign_national: guestForeign,
        is_lead: guestIsLead
      };

      const res = await fetch(`/api/v1/group-bookings/${group.groupBookingId}/guests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save group guest.");
      }

      const savedName = guestFullName.trim();
      resetGuestForm(group.rooms[0]?.roomLineId || "");
      await refreshGuestsFromDetail(
        editingGuestId ? `Updated group guest ${savedName}.` : `Added guest ${savedName} to ${group.groupCode}.`
      );
    } catch (err: any) {
      setError(err.message || "Failed to save group guest.");
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveGroupGuest = async (g: CheckedInGroupGuestDTO) => {
    setError(null);
    setToast(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/group-bookings/${group.groupBookingId}/guests/${g.id}`, {
        method: "DELETE",
        credentials: "include"
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove guest.");
      }
      if (editingGuestId === g.id) {
        resetGuestForm(group.rooms[0]?.roomLineId || "");
      }
      await refreshGuestsFromDetail(`Removed ${g.fullName} from ${group.groupCode}.`);
    } catch (err: any) {
      setError(err.message || "Failed to remove group guest.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 md:p-6">
      <div className="bg-white rounded-2xl border border-[#e1d8c6] shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#e1d8c6] bg-[#f8f5ef] flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="bg-[#14307a] text-white text-xs font-extrabold px-2.5 py-0.5 rounded-full">
                {group.groupCode}
              </span>
              <span className="text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                {group.status.replace("_", " ").toUpperCase()}
              </span>
              <h2 className="text-base md:text-lg font-extrabold text-[#14307a]">
                Edit Checked-In Group: {group.groupName}
              </h2>
            </div>
            <p className="text-xs text-[#6b7468] mt-0.5">
              {group.checkedInRoomsCount}/{group.totalRoomLines} Rooms Checked In · Total:{" "}
              <strong className="text-[#14307a]">{formatPaiseToINR(group.grandTotalPaise)}</strong> · Balance:{" "}
              <strong className="text-amber-700">{formatPaiseToINR(group.balanceDuePaise)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-white hover:text-gray-900 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 border-b border-[#e1d8c6] flex gap-2 bg-white overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === "overview"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-[#6b7468] hover:text-[#14307a]"
            }`}
          >
            Group, Dates & GST
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("rooms")}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === "rooms"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-[#6b7468] hover:text-[#14307a]"
            }`}
          >
            <BedDouble size={14} />
            <span>Rooms & Rates ({roomDrafts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("guests")}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              activeTab === "guests"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-[#6b7468] hover:text-[#14307a]"
            }`}
          >
            <Users size={14} />
            <span>Rooming List Guests ({guestsList.length})</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 font-semibold flex items-start gap-2">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}
          {toast && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3 font-semibold">
              {toast}
            </div>
          )}

          {(activeTab === "overview" || activeTab === "rooms") && (
            <form onSubmit={handleSaveOverviewOrRooms} className="space-y-4">
              {activeTab === "overview" && (
                <>
                  <GstToggleControl
                    value={gstRateMode}
                    onChange={setGstRateMode}
                    label="Group GST Option (With GST / Without GST)"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">Group Name *</label>
                      <input
                        type="text"
                        required
                        value={groupName}
                        onChange={e => setGroupName(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Purpose</label>
                      <select
                        value={purpose}
                        onChange={e => setPurpose(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                      >
                        <option value="family">Family</option>
                        <option value="friends">Friends</option>
                        <option value="wedding">Wedding</option>
                        <option value="corporate">Corporate</option>
                        <option value="tour_operator">Tour Operator</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Source</label>
                      <select
                        value={source}
                        onChange={e => setSource(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                      >
                        <option value="walk_in">Walk-In</option>
                        <option value="phone">Phone</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="ota">OTA</option>
                        <option value="website">Website</option>
                        <option value="corporate_contract">Corporate Contract</option>
                        <option value="travel_agent">Travel Agent</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Check-In Date</label>
                      <input
                        type="date"
                        value={checkInDate}
                        onChange={e => setCheckInDate(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Check-Out Date</label>
                      <input
                        type="date"
                        value={checkOutDate}
                        onChange={e => setCheckOutDate(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Bill To</label>
                      <select
                        value={billToType}
                        onChange={e => setBillToType(e.target.value === "company" ? "company" : "lead_guest")}
                        className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                      >
                        <option value="lead_guest">Lead Guest</option>
                        <option value="company">Company (B2B)</option>
                      </select>
                    </div>
                  </div>

                  {/* Lead Guest Details */}
                  <div className="rounded-xl border border-[#e1d8c6] bg-[#faf8f4] p-3.5 space-y-2.5">
                    <h3 className="font-bold text-[#14307a]">Lead Guest / Primary Contact</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold mb-1">Full Name *</label>
                        <input
                          type="text"
                          required
                          value={leadName}
                          onChange={e => setLeadName(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Mobile *</label>
                        <input
                          type="text"
                          required
                          value={leadMobile}
                          onChange={e => setLeadMobile(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Email</label>
                        <input
                          type="email"
                          value={leadEmail}
                          onChange={e => setLeadEmail(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Address</label>
                        <input
                          type="text"
                          value={leadAddress}
                          onChange={e => setLeadAddress(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  {billToType === "company" && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-2.5">
                      <h3 className="font-bold text-[#14307a]">Company / B2B Billing</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        <div>
                          <label className="block font-semibold mb-1">Company Name *</label>
                          <input
                            type="text"
                            required={billToType === "company"}
                            value={companyName}
                            onChange={e => setCompanyName(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">GSTIN</label>
                          <input
                            type="text"
                            value={companyGstin}
                            onChange={e => setCompanyGstin(e.target.value.toUpperCase())}
                            className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">PO Number</label>
                          <input
                            type="text"
                            value={poNumber}
                            onChange={e => setPoNumber(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block font-semibold mb-1">Billing Address</label>
                          <input
                            type="text"
                            value={companyAddress}
                            onChange={e => setCompanyAddress(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Credit Terms (Days)</label>
                          <input
                            type="number"
                            min={0}
                            value={creditTermsDays}
                            onChange={e => setCreditTermsDays(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold mb-1">Group Notes</label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={e => setNotes(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6]"
                    />
                  </div>
                </>
              )}

              {activeTab === "rooms" && (
                <div className="space-y-3">
                  {roomDrafts.map((r, idx) => (
                    <div
                      key={r.roomLineId}
                      className="rounded-xl border border-[#e1d8c6] bg-[#faf8f4] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="bg-[#14307a] text-white font-bold px-2.5 py-0.5 rounded-full">
                            Room {r.roomNumber}
                          </span>
                          <span className="font-semibold text-[#1b2a22]">{r.roomTypeName}</span>
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            {r.status.replace("_", " ")}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block font-semibold mb-1">Rate / Night (₹)</label>
                          <input
                            type="number"
                            min={0}
                            value={r.appliedRateRs}
                            onChange={e =>
                              setRoomDrafts(prev =>
                                prev.map((x, i) => (i === idx ? { ...x, appliedRateRs: e.target.value } : x))
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Adults</label>
                          <input
                            type="number"
                            min={1}
                            value={r.adultsCount}
                            onChange={e =>
                              setRoomDrafts(prev =>
                                prev.map((x, i) => (i === idx ? { ...x, adultsCount: e.target.value } : x))
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Children</label>
                          <input
                            type="number"
                            min={0}
                            value={r.childrenCount}
                            onChange={e =>
                              setRoomDrafts(prev =>
                                prev.map((x, i) => (i === idx ? { ...x, childrenCount: e.target.value } : x))
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">Extra Bed (₹/night)</label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={r.extraBed}
                              onChange={e =>
                                setRoomDrafts(prev =>
                                  prev.map((x, i) => (i === idx ? { ...x, extraBed: e.target.checked } : x))
                                )
                              }
                            />
                            <input
                              type="number"
                              min={0}
                              disabled={!r.extraBed}
                              value={r.extraBedChargeRs}
                              onChange={e =>
                                setRoomDrafts(prev =>
                                  prev.map((x, i) => (i === idx ? { ...x, extraBedChargeRs: e.target.value } : x))
                                )
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white disabled:bg-gray-100"
                            />
                          </div>
                        </div>
                        <div className="col-span-2 sm:col-span-4 flex flex-col sm:flex-row gap-2 sm:items-center">
                          <label className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={r.isDriverRoom}
                              onChange={e =>
                                setRoomDrafts(prev =>
                                  prev.map((x, i) => (i === idx ? { ...x, isDriverRoom: e.target.checked } : x))
                                )
                              }
                            />
                            Driver Room
                          </label>
                          <input
                            type="text"
                            value={r.roomNote}
                            onChange={e =>
                              setRoomDrafts(prev =>
                                prev.map((x, i) => (i === idx ? { ...x, roomNote: e.target.value } : x))
                              )
                            }
                            placeholder="Room note (preferences, floor request, etc.)"
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-[#e1d8c6] flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
                  Close
                </Button>
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? "Saving Group..." : "Save Group Changes"}
                </Button>
              </div>
            </form>
          )}

          {activeTab === "guests" && (
            <div className="space-y-4">
              {/* Inline Add / Edit Group Guest Form */}
              <form
                onSubmit={handleSaveGroupGuest}
                className="rounded-xl border border-[#14307a]/30 bg-blue-50/30 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-[#14307a]">
                    {editingGuestId ? "Edit Group Guest" : "Add Guest to Rooming List"}
                  </h3>
                  {editingGuestId && (
                    <button
                      type="button"
                      onClick={() => resetGuestForm(group.rooms[0]?.roomLineId || "")}
                      className="text-[11px] font-bold text-[#14307a] hover:underline cursor-pointer"
                    >
                      + Switch to Add New
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold mb-1">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={guestFullName}
                      onChange={e => setGuestFullName(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Mobile</label>
                    <input
                      type="text"
                      value={guestMobile}
                      onChange={e => setGuestMobile(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Email</label>
                    <input
                      type="email"
                      value={guestEmail}
                      onChange={e => setGuestEmail(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Assigned Room</label>
                    <select
                      value={guestRoomLineId}
                      onChange={e => setGuestRoomLineId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    >
                      <option value="">-- Unassigned --</option>
                      {group.rooms.map(r => (
                        <option key={r.roomLineId} value={r.roomLineId}>
                          Room {r.roomNumber} ({r.status.replace("_", " ")})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Category</label>
                    <select
                      value={guestCategory}
                      onChange={e => setGuestCategory(e.target.value as any)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    >
                      <option value="adult">Adult</option>
                      <option value="child">Child (&lt; 18)</option>
                      <option value="driver">Driver</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block font-semibold mb-1">Age</label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={guestAge}
                        onChange={e => setGuestAge(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">DOB</label>
                      <input
                        type="date"
                        value={guestDob}
                        onChange={e => setGuestDob(e.target.value)}
                        className="w-full px-2 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">ID Type (No Aadhaar)</label>
                    <select
                      value={guestIdType}
                      onChange={e => setGuestIdType(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    >
                      {guestIdType && !ID_TYPES.includes(guestIdType) && (
                        <option value={guestIdType}>{guestIdType} (Legacy on file)</option>
                      )}
                      {ID_TYPES.map(t => (
                        <option key={t || "none"} value={t}>
                          {t || "-- Select ID --"}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">New ID Number</label>
                    <input
                      type="text"
                      value={guestIdNumber}
                      onChange={e => setGuestIdNumber(e.target.value)}
                      placeholder="Leave blank to keep existing"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Relation / Role</label>
                    <input
                      type="text"
                      value={guestRelation}
                      onChange={e => setGuestRelation(e.target.value)}
                      placeholder="e.g. Spouse, Son, Colleague"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={guestForeign}
                        onChange={e => setGuestForeign(e.target.checked)}
                      />
                      Foreign National
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-semibold">
                      <input
                        type="checkbox"
                        checked={guestIsLead}
                        onChange={e => setGuestIsLead(e.target.checked)}
                      />
                      Lead Guest
                    </label>
                  </div>

                  <Button type="submit" variant="primary" size="sm" disabled={saving} className="flex items-center gap-1">
                    {editingGuestId ? <Edit2 size={13} /> : <Plus size={13} />}
                    <span>{editingGuestId ? "Update Guest" : "Add Guest"}</span>
                  </Button>
                </div>
              </form>

              {/* Existing Guests Table/List */}
              <div className="space-y-2">
                {guestsList.map(g => (
                  <div
                    key={g.id}
                    className="rounded-xl border border-[#e1d8c6] bg-white p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#14307a]">{g.fullName}</span>
                        {g.isLead && (
                          <span className="bg-[#14307a] text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                            LEAD
                          </span>
                        )}
                        {g.roomNumber && (
                          <span className="bg-blue-50 text-[#14307a] border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            Room {g.roomNumber}
                          </span>
                        )}
                        <span className="bg-gray-100 text-gray-700 text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase">
                          {g.guestCategory}
                        </span>
                        {g.idNumberMasked && (
                          <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            {g.idType || "ID"}: {g.idNumberMasked}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#6b7468]">
                        {[
                          g.mobile ? `📞 ${g.mobile}` : null,
                          g.email ? `✉️ ${g.email}` : null,
                          g.age !== null && g.age !== undefined ? `Age ${g.age}` : null,
                          g.relation || null
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No additional details"}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => startEditGuest(g)}
                        className="flex items-center gap-1"
                      >
                        <Edit2 size={12} /> Edit
                      </Button>
                      {!g.isLead && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => handleRemoveGroupGuest(g)}
                          disabled={saving}
                          className="flex items-center gap-1"
                        >
                          <Trash2 size={12} />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
