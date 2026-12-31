import React, { useEffect, useState } from "react";
import {
  CheckedInIndividualItemDTO,
  GstRateMode,
  UpdateCheckedInGuestInput,
  UpdateCheckedInStayPayload,
  calculateAgeFromDob,
  formatPaiseToINR
} from "@coastal-view/shared";
import { Button } from "./ui/Button";
import { GstToggleControl } from "./ui/GstToggleControl";
import { AlertTriangle, Plus, ShieldCheck, Trash2, UserCheck, Users, X } from "lucide-react";

interface EditCheckedInStayModalProps {
  isOpen: boolean;
  stay: CheckedInIndividualItemDTO | null;
  canEditTariff: boolean;
  onClose: () => void;
  onSaved: (updated: CheckedInIndividualItemDTO, message: string) => void;
}

interface GuestDraft extends UpdateCheckedInGuestInput {
  key: string;
  existingMaskedId?: string | null;
  hasIdPhoto?: boolean;
}

const ID_TYPE_OPTIONS = [
  "",
  "Driving License",
  "Passport",
  "Voter ID",
  "PAN Card",
  "Government ID"
];

export const EditCheckedInStayModal: React.FC<EditCheckedInStayModalProps> = ({
  isOpen,
  stay,
  canEditTariff,
  onClose,
  onSaved
}) => {
  const [activeTab, setActiveTab] = useState<"guests" | "stay">("guests");
  const [guests, setGuests] = useState<GuestDraft[]>([]);
  const [checkOutDate, setCheckOutDate] = useState("");
  const [gstRateMode, setGstRateMode] = useState<GstRateMode>("auto");
  const [gstInclusive, setGstInclusive] = useState(false);
  const [bedChargeRs, setBedChargeRs] = useState("0");
  const [bedChargeMode, setBedChargeMode] = useState<"one_time" | "daily">("one_time");
  const [otherChargeRs, setOtherChargeRs] = useState("0");
  const [otherChargeMode, setOtherChargeMode] = useState<"one_time" | "daily">("one_time");
  const [discountValue, setDiscountValue] = useState("0");
  const [discountType, setDiscountType] = useState<"Rs" | "%">("Rs");
  const [remarks, setRemarks] = useState("");
  const [rentPerNightRs, setRentPerNightRs] = useState("0");
  const [priceReason, setPriceReason] = useState("");
  const [editReason, setEditReason] = useState("");
  const [minorOverrideReason, setMinorOverrideReason] = useState("");
  const [minorGuardianContact, setMinorGuardianContact] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !stay) return;
    setActiveTab("guests");
    setError(null);
    setPriceReason("");
    setEditReason("");
    setMinorOverrideReason("");
    setMinorGuardianContact("");

    const mappedGuests: GuestDraft[] =
      stay.occupants.length > 0
        ? stay.occupants.map((o, idx) => ({
            key: o.occupantId || `occ_${idx}`,
            occupantId: o.occupantId,
            guestId: o.guestId,
            role: o.role || (idx === 0 ? "Lead" : "Guest"),
            fullName: o.fullName || "",
            mobile: o.mobile || "",
            email: o.email || "",
            dob: o.dob || "",
            age: o.age ?? "",
            gender: o.gender || "Male",
            nationality: o.nationality || "Indian",
            address: o.address || "",
            idType: o.idType || "",
            idNumber: "",
            existingMaskedId: o.idNumberMasked || null,
            hasIdPhoto: o.hasIdPhoto,
            linkedAdultGuestName: o.linkedAdultGuestName || ""
          }))
        : [
            {
              key: "lead_new",
              role: "Lead",
              fullName: "",
              mobile: "",
              email: "",
              dob: "",
              age: "",
              gender: "Male",
              nationality: "Indian",
              address: "",
              idType: "",
              idNumber: "",
              linkedAdultGuestName: ""
            }
          ];

    setGuests(mappedGuests);
    setCheckOutDate(stay.checkOutDate || "");
    setGstRateMode(stay.gstRateMode || "auto");
    setGstInclusive(Boolean(stay.gstInclusive));
    setBedChargeRs(String(Math.round((stay.bedChargePaise || 0) / 100)));
    setBedChargeMode(stay.bedChargeMode === "daily" ? "daily" : "one_time");
    setOtherChargeRs(String(Math.round((stay.otherChargePaise || 0) / 100)));
    setOtherChargeMode(stay.otherChargeMode === "daily" ? "daily" : "one_time");
    setDiscountValue(String(stay.discountValue || 0));
    setDiscountType(stay.discountType === "%" || stay.discountType === "percent" ? "%" : "Rs");
    setRemarks(stay.remarks || "");
    setRentPerNightRs(String(Math.round((stay.rentPerNightPaise || 0) / 100)));
  }, [isOpen, stay]);

  if (!isOpen || !stay) return null;

  const initialRatePaise = stay.rentPerNightPaise || 0;
  const currentRatePaise = Math.max(0, Math.round(Number(rentPerNightRs || 0) * 100));
  const rateChanged = currentRatePaise !== initialRatePaise;

  const getAgeForDraft = (g: GuestDraft): number | null => {
    if (g.dob && String(g.dob).trim()) {
      const calc = calculateAgeFromDob(String(g.dob).trim(), stay.checkInDate);
      if (calc !== null) return calc;
    }
    if (g.age !== undefined && g.age !== null && String(g.age).trim() !== "") {
      const n = Number(g.age);
      if (!Number.isNaN(n)) return Math.floor(n);
    }
    return null;
  };

  const minorCount = guests.filter(g => {
    const a = getAgeForDraft(g);
    return a !== null && a < 18;
  }).length;
  const allMinors = guests.length > 0 && minorCount === guests.length;

  const updateGuestField = (index: number, patch: Partial<GuestDraft>) => {
    setGuests(prev => prev.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  };

  const makeLeadGuest = (index: number) => {
    setGuests(prev =>
      prev.map((g, i) => ({
        ...g,
        role: i === index ? "Lead" : g.role.toLowerCase() === "lead" ? "Guest" : g.role
      }))
    );
  };

  const addGuestRow = () => {
    setGuests(prev => [
      ...prev,
      {
        key: `new_${Date.now()}_${prev.length}`,
        role: "Guest",
        fullName: "",
        mobile: "",
        email: "",
        dob: "",
        age: "",
        gender: "Male",
        nationality: "Indian",
        address: "",
        idType: "",
        idNumber: "",
        linkedAdultGuestName: ""
      }
    ]);
  };

  const removeGuestRow = (index: number) => {
    if (guests.length <= 1) return;
    const target = guests[index];
    if (target.role.toLowerCase() === "lead") return;
    setGuests(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (guests.length === 0) {
      setError("At least one guest is required.");
      return;
    }
    const lead = guests.find(g => g.role.toLowerCase() === "lead") || guests[0];
    if (!lead.fullName.trim()) {
      setError("Lead guest name is required.");
      setActiveTab("guests");
      return;
    }
    if (!lead.mobile.trim()) {
      setError("Lead guest mobile number is required.");
      setActiveTab("guests");
      return;
    }
    if (rateChanged && canEditTariff && !priceReason.trim()) {
      setError("Please provide a reason for changing the room tariff.");
      setActiveTab("stay");
      return;
    }

    const payload: UpdateCheckedInStayPayload = {
      guests: guests.map(g => ({
        occupantId: g.occupantId,
        guestId: g.guestId,
        role: g.role,
        fullName: g.fullName.trim(),
        mobile: g.mobile.trim(),
        email: g.email?.trim() || null,
        dob: g.dob?.trim() || null,
        age: g.age !== "" && g.age !== null && g.age !== undefined ? Number(g.age) : null,
        gender: g.gender || null,
        nationality: g.nationality || "Indian",
        address: g.address?.trim() || null,
        idType: g.idType || null,
        idNumber: g.idNumber?.trim() || null,
        linkedAdultGuestName: g.linkedAdultGuestName?.trim() || null
      })),
      gstRateMode,
      gstInclusive,
      bedChargePaise: Math.max(0, Math.round(Number(bedChargeRs || 0) * 100)),
      bedChargeMode,
      otherChargePaise: Math.max(0, Math.round(Number(otherChargeRs || 0) * 100)),
      otherChargeMode,
      discountValue: Math.max(0, Number(discountValue || 0)),
      discountType,
      remarks: remarks.trim() || null,
      editReason: editReason.trim() || undefined
    };

    if (stay.stayType !== "hourly" && checkOutDate) {
      payload.checkOutDate = checkOutDate;
    }
    if (canEditTariff && rateChanged) {
      payload.rentPerNightPaise = currentRatePaise;
      payload.priceReason = priceReason.trim();
    }
    if (allMinors) {
      payload.minorOverrideReason = minorOverrideReason.trim() || undefined;
      payload.minorGuardianContact = minorGuardianContact.trim() || undefined;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/v1/checkin/stays/${stay.stayId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to save checked-in guest changes.");
      }
      onSaved(data.stay, `Updated checked-in details for Room ${stay.roomNumber}.`);
    } catch (err: any) {
      setError(err.message || "Failed to save changes.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 md:p-6">
      <div className="bg-white rounded-2xl border border-[#e1d8c6] shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#e1d8c6] bg-[#f8f5ef] flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="bg-[#14307a] text-white text-xs font-extrabold px-2.5 py-0.5 rounded-full">
                Room {stay.roomNumber}
              </span>
              <span className="text-[11px] font-semibold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                {stay.stayType === "hourly" ? "HOURLY STAY" : "OVERNIGHT"}
              </span>
              <h2 className="text-base md:text-lg font-extrabold text-[#14307a]">
                Edit Checked-In Guest & Stay
              </h2>
            </div>
            <p className="text-xs text-[#6b7468] mt-0.5">
              {stay.roomTypeName} · Check-In: {stay.checkInDate} · Folio Total:{" "}
              <strong className="text-[#14307a]">{formatPaiseToINR(stay.folioTotalPaise)}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-500 hover:bg-white hover:text-gray-900 cursor-pointer"
            title="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Tabs */}
        <div className="px-5 pt-3 border-b border-[#e1d8c6] flex gap-2 bg-white">
          <button
            type="button"
            onClick={() => setActiveTab("guests")}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "guests"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-[#6b7468] hover:text-[#14307a]"
            }`}
          >
            <Users size={14} />
            <span>Guests & IDs ({guests.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("stay")}
            className={`px-3.5 py-2 text-xs font-bold rounded-t-lg border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === "stay"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-[#6b7468] hover:text-[#14307a]"
            }`}
          >
            <ShieldCheck size={14} />
            <span>Stay, GST & Charges</span>
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-xs font-semibold flex items-start gap-2">
              <AlertTriangle size={16} className="shrink-0 mt-0.5 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {activeTab === "guests" && (
            <div className="space-y-4">
              {guests.map((g, idx) => {
                const isLead = g.role.toLowerCase() === "lead";
                const computedAge = getAgeForDraft(g);
                const isMinor = computedAge !== null && computedAge < 18;

                return (
                  <div
                    key={g.key}
                    className={`rounded-xl border p-4 space-y-3 ${
                      isLead ? "border-[#14307a]/40 bg-blue-50/20" : "border-[#e1d8c6] bg-[#faf8f4]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full ${
                            isLead ? "bg-[#14307a] text-white" : "bg-gray-200 text-gray-800"
                          }`}
                        >
                          {isLead ? "LEAD GUEST" : `GUEST #${idx + 1}`}
                        </span>
                        {isMinor && (
                          <span className="text-[11px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                            Minor ({computedAge} yrs)
                          </span>
                        )}
                        {g.existingMaskedId && (
                          <span className="text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                            ID on file: {g.existingMaskedId}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {!isLead && !isMinor && (
                          <button
                            type="button"
                            onClick={() => makeLeadGuest(idx)}
                            className="text-[11px] font-bold text-[#14307a] hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <UserCheck size={12} /> Make Lead
                          </button>
                        )}
                        {!isLead && guests.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeGuestRow(idx)}
                            className="text-[11px] font-bold text-red-600 hover:text-red-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 size={12} /> Remove
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">
                          Full Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={g.fullName}
                          onChange={e => updateGuestField(idx, { fullName: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">
                          Mobile {isLead ? "*" : ""}
                        </label>
                        <input
                          type="text"
                          required={isLead}
                          value={g.mobile}
                          onChange={e => updateGuestField(idx, { mobile: e.target.value })}
                          placeholder="10-digit mobile"
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">Email</label>
                        <input
                          type="email"
                          value={g.email || ""}
                          onChange={e => updateGuestField(idx, { email: e.target.value })}
                          placeholder="guest@example.com"
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">
                          Date of Birth
                        </label>
                        <input
                          type="date"
                          value={g.dob || ""}
                          onChange={e => {
                            const dob = e.target.value;
                            const ageCalc = dob ? calculateAgeFromDob(dob, stay.checkInDate) : null;
                            updateGuestField(idx, {
                              dob,
                              age: ageCalc !== null ? ageCalc : g.age
                            });
                          }}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">Age</label>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={g.age ?? ""}
                          onChange={e => updateGuestField(idx, { age: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">Gender</label>
                        <select
                          value={g.gender || "Male"}
                          onChange={e => updateGuestField(idx, { gender: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">
                          Nationality
                        </label>
                        <select
                          value={g.nationality || "Indian"}
                          onChange={e => updateGuestField(idx, { nationality: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        >
                          <option value="Indian">Indian</option>
                          <option value="Foreign">Foreign</option>
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">
                          ID Document Type (No Aadhaar)
                        </label>
                        <select
                          value={g.idType || ""}
                          onChange={e => updateGuestField(idx, { idType: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        >
                          {g.idType && !ID_TYPE_OPTIONS.includes(g.idType) && (
                            <option value={g.idType}>{g.idType} (Legacy on file)</option>
                          )}
                          {ID_TYPE_OPTIONS.map(opt => (
                            <option key={opt || "none"} value={opt}>
                              {opt || "-- Select ID Type --"}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-semibold text-[#1b2a22] mb-1">
                          Update ID Number
                        </label>
                        <input
                          type="text"
                          value={g.idNumber || ""}
                          onChange={e => updateGuestField(idx, { idNumber: e.target.value })}
                          placeholder={g.existingMaskedId ? `Keep (${g.existingMaskedId})` : "Enter Passport / DL / Voter ID"}
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        />
                      </div>

                      <div className="sm:col-span-2 md:col-span-3">
                        <label className="block font-semibold text-[#1b2a22] mb-1">Address</label>
                        <input
                          type="text"
                          value={g.address || ""}
                          onChange={e => updateGuestField(idx, { address: e.target.value })}
                          placeholder="Residential / billing address"
                          className="w-full px-3 py-1.5 rounded-lg border border-[#e1d8c6] bg-white focus:outline-hidden focus:border-[#14307a]"
                        />
                      </div>

                      {isMinor && (
                        <div className="sm:col-span-2 md:col-span-3">
                          <label className="block font-semibold text-amber-800 mb-1">
                            Linked Adult Guardian Name
                          </label>
                          <input
                            type="text"
                            value={g.linkedAdultGuestName || ""}
                            onChange={e => updateGuestField(idx, { linkedAdultGuestName: e.target.value })}
                            placeholder="Accompanying adult guest name"
                            className="w-full px-3 py-1.5 rounded-lg border border-amber-300 bg-white focus:outline-hidden focus:border-amber-600"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {allMinors && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs">
                  <p className="font-bold text-amber-900">
                    Minor-Only Room Override Required (Owner / Manager)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={minorGuardianContact}
                      onChange={e => setMinorGuardianContact(e.target.value)}
                      placeholder="Verified Guardian Contact *"
                      className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white"
                    />
                    <input
                      type="text"
                      value={minorOverrideReason}
                      onChange={e => setMinorOverrideReason(e.target.value)}
                      placeholder="Override Reason *"
                      className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white"
                    />
                  </div>
                </div>
              )}

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={addGuestRow}
                className="flex items-center gap-1.5"
              >
                <Plus size={14} /> Add Accompanying Guest
              </Button>
            </div>
          )}

          {activeTab === "stay" && (
            <div className="space-y-4 text-xs">
              <GstToggleControl
                value={gstRateMode}
                onChange={setGstRateMode}
                perNightPaise={currentRatePaise}
                label="Invoice GST Option (With GST / Without GST)"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1b2a22] mb-1">
                    Check-Out Date {stay.stayType === "hourly" ? "(Hourly stay — use Extend / Move)" : ""}
                  </label>
                  <input
                    type="date"
                    disabled={stay.stayType === "hourly"}
                    min={stay.checkInDate}
                    value={checkOutDate}
                    onChange={e => setCheckOutDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white disabled:bg-gray-100 disabled:text-gray-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#1b2a22] mb-1">
                    GST Mode on Room Tariff
                  </label>
                  <select
                    value={gstInclusive ? "inclusive" : "exclusive"}
                    onChange={e => setGstInclusive(e.target.value === "inclusive")}
                    disabled={gstRateMode === "0"}
                    className="w-full px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white disabled:bg-gray-100"
                  >
                    <option value="exclusive">Exclusive (+ GST on top)</option>
                    <option value="inclusive">Inclusive (GST included in rate)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#1b2a22] mb-1">
                    Extra Bed Charge (₹)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      value={bedChargeRs}
                      onChange={e => setBedChargeRs(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                    <select
                      value={bedChargeMode}
                      onChange={e => setBedChargeMode(e.target.value === "daily" ? "daily" : "one_time")}
                      className="px-2.5 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                    >
                      <option value="one_time">One-Time</option>
                      <option value="daily">Per Night</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#1b2a22] mb-1">
                    Other Extra Charges (₹)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      value={otherChargeRs}
                      onChange={e => setOtherChargeRs(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                    <select
                      value={otherChargeMode}
                      onChange={e => setOtherChargeMode(e.target.value === "daily" ? "daily" : "one_time")}
                      className="px-2.5 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                    >
                      <option value="one_time">One-Time</option>
                      <option value="daily">Per Night</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#1b2a22] mb-1">Discount</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      value={discountValue}
                      onChange={e => setDiscountValue(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                    />
                    <select
                      value={discountType}
                      onChange={e => setDiscountType(e.target.value === "%" ? "%" : "Rs")}
                      className="px-2.5 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                    >
                      <option value="Rs">₹ Flat</option>
                      <option value="%">% Off</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#1b2a22] mb-1">
                    {stay.stayType === "hourly" ? "Package Tariff (₹)" : "Room Tariff (₹ / night)"}
                    {!canEditTariff && (
                      <span className="ml-1 text-[10px] font-normal text-amber-700">
                        (Owner / Manager only)
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!canEditTariff}
                    value={rentPerNightRs}
                    onChange={e => setRentPerNightRs(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white disabled:bg-gray-100 disabled:text-gray-500"
                  />
                </div>

                {canEditTariff && rateChanged && (
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-amber-800 mb-1">
                      Tariff Change Reason *
                    </label>
                    <input
                      type="text"
                      required
                      value={priceReason}
                      onChange={e => setPriceReason(e.target.value)}
                      placeholder="Required when modifying checked-in room tariff"
                      className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-amber-50/40"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#1b2a22] mb-1">
                    Remarks / Special Notes
                  </label>
                  <textarea
                    rows={2}
                    value={remarks}
                    onChange={e => setRemarks(e.target.value)}
                    placeholder="Guest preferences, special requests, billing notes..."
                    className="w-full px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#1b2a22] mb-1">
                    Audit Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={editReason}
                    onChange={e => setEditReason(e.target.value)}
                    placeholder="e.g. Corrected spelling / updated ID at reception"
                    className="w-full px-3 py-2 rounded-lg border border-[#e1d8c6] bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-[#e1d8c6] flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving Changes..." : "Save Checked-In Changes"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
