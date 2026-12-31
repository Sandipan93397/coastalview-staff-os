import React, { useState, useEffect, useRef } from "react";
import {
  formatPaiseToINR,
  InvoiceDTO,
  GstRateMode,
  parseGstOverridePercent,
  resolveAccommodationGstRateFromTariff,
  splitGstAmount
} from "@coastal-view/shared";
import { X, Receipt, Plus, Trash2, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "./Button";
import { GstToggleControl } from "./GstToggleControl";
import {
  SplitPaymentControl,
  SplitPaymentDraft,
  EMPTY_SPLIT_DRAFT,
  parseSplitDraftPaise,
  isSplitDraftMatchingDue
} from "./SplitPaymentControl";

interface CheckOutModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialRoomNumber?: string;
  onBillSettled: (invoice: InvoiceDTO) => void;
}

interface FolioData {
  roomNumber: string;
  stayId: string;
  guestName: string;
  guestMobile: string;
  occupants?: { name: string; role: string; isUnder18: boolean; age?: number | string | null }[];
  roomType: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  roomChargesPaise: number;
  bedChargesPaise: number;
  otherChargesPaise: number;
  foodOrders: any[];
  foodTotalPaise: number;
  extraFolio: any[];
  perNightRatePaise?: number;
  roomGstPercent?: number;
  foodGstPercent?: number;
  accommodationTaxablePaise?: number;
  gstMode?: GstRateMode;
  gstOverridePercent?: number | null;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalGstPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
}

interface ExtraChargeItem {
  id: string;
  description: string;
  subtext?: string;
  rateRupees: number;
  quantity: number;
}

export const CheckOutModal: React.FC<CheckOutModalProps> = ({
  isOpen,
  onClose,
  initialRoomNumber,
  onBillSettled
}) => {
  const [roomNumber, setRoomNumber] = useState<string>(initialRoomNumber || "101");
  const [occupiedRooms, setOccupiedRooms] = useState<{ roomNumber: string; guestName?: string }[]>([]);
  const [folio, setFolio] = useState<FolioData | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [settling, setSettling] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Settlement Form Fields
  const [customerName, setCustomerName] = useState<string>("");
  const [customerMobile, setCustomerMobile] = useState<string>("");
  const [customerEmail, setCustomerEmail] = useState<string>("");
  const [saveEmailToProfile, setSaveEmailToProfile] = useState<boolean>(true);
  const [emailTypoSuggestion, setEmailTypoSuggestion] = useState<string | null>(null);
  const [customerGstin, setCustomerGstin] = useState<string>("");
  const [noOfPax, setNoOfPax] = useState<string>("");
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card" | "split" | "multi">("cash");
  const [splitDraft, setSplitDraft] = useState<SplitPaymentDraft>(EMPTY_SPLIT_DRAFT);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const [gstMode, setGstMode] = useState<GstRateMode>("auto");
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [advanceDeducted, setAdvanceDeducted] = useState<number>(0);

  // Extra manual charges (e.g. Driver Room, Laundry)
  const [extraCharges, setExtraCharges] = useState<ExtraChargeItem[]>([]);
  const [newDesc, setNewDesc] = useState<string>("");
  const [newSubtext, setNewSubtext] = useState<string>("");
  const [newRate, setNewRate] = useState<string>("");
  const [newQty, setNewQty] = useState<string>("1");

  useEffect(() => {
    if (isOpen) {
      fetch("/api/v1/rooms")
        .then(r => r.json())
        .then(d => {
          const occ = (d.rooms || [])
            .filter((r: any) => r.status === "occupied")
            .map((r: any) => ({
              roomNumber: r.roomNumber,
              guestName: r.currentStay?.guestName
            }));
          setOccupiedRooms(occ);
          if (initialRoomNumber) {
            setRoomNumber(initialRoomNumber);
          } else if (occ.length > 0) {
            setRoomNumber(occ[0].roomNumber);
          }
        })
        .catch(() => {});
    }
  }, [isOpen, initialRoomNumber]);

  useEffect(() => {
    if (isOpen && roomNumber) {
      fetchFolio(roomNumber);
    }
  }, [isOpen, roomNumber]);

  const fetchFolio = async (roomNum: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/checkout/folio/${roomNum}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to load room folio");
      }
      const data: FolioData = await res.json();
      setFolio(data);
      setCustomerName(data.guestName);
      setCustomerMobile(data.guestMobile);
      setAdvanceDeducted(Math.floor(data.advancePaidPaise / 100));
      setGstMode((data.gstMode as GstRateMode) || "auto");
      setSplitDraft(EMPTY_SPLIT_DRAFT);
      setNoOfPax("1 Person");
    } catch (err: any) {
      setError(err.message);
      setFolio(null);
    } finally {
      setLoading(false);
    }
  };

  const addExtraCharge = () => {
    if (!newDesc.trim() || !newRate || isNaN(Number(newRate))) return;
    const item: ExtraChargeItem = {
      id: "ec_" + Date.now(),
      description: newDesc.trim(),
      subtext: newSubtext.trim() || undefined,
      rateRupees: Number(newRate),
      quantity: Math.max(1, Number(newQty) || 1)
    };
    setExtraCharges(prev => [...prev, item]);
    setNewDesc("");
    setNewSubtext("");
    setNewRate("");
    setNewQty("1");
  };

  const removeExtraCharge = (id: string) => {
    setExtraCharges(prev => prev.filter(e => e.id !== id));
  };

  // Live total calculations with extra charges & advance adjustment
  const extraSubtotalPaise = extraCharges.reduce(
    (sum, e) => sum + Math.round(e.rateRupees * 100 * e.quantity),
    0
  );

  const perNightRatePaise = folio?.perNightRatePaise ??
    Math.round((folio?.roomChargesPaise || 0) / Math.max(1, folio?.nights || 1));
  const isWithoutGst = gstMode === "0";
  const roomGstPercent = resolveAccommodationGstRateFromTariff(perNightRatePaise, gstMode);
  const foodGstPercent = isWithoutGst ? 0 : (folio?.foodGstPercent ?? 5);
  const foodSubtotalPaise = folio?.foodTotalPaise || 0;
  const accommodationSubtotalPaise = Math.max(0, (folio?.subtotalPaise || 0) - foodSubtotalPaise) + extraSubtotalPaise;

  const totalSubtotalPaise = (folio?.subtotalPaise || 0) + extraSubtotalPaise;
  const taxGroups = isWithoutGst
    ? {
        room: { cgstPaise: 0, sgstPaise: 0 },
        food: { cgstPaise: 0, sgstPaise: 0 }
      }
    : roomGstPercent === foodGstPercent || foodSubtotalPaise === 0
    ? {
        room: splitGstAmount(totalSubtotalPaise, roomGstPercent),
        food: { cgstPaise: 0, sgstPaise: 0 }
      }
    : {
        room: splitGstAmount(accommodationSubtotalPaise, roomGstPercent),
        food: splitGstAmount(foodSubtotalPaise, foodGstPercent)
      };
  const calculatedCgstPaise = taxGroups.room.cgstPaise + taxGroups.food.cgstPaise;
  const calculatedSgstPaise = taxGroups.room.sgstPaise + taxGroups.food.sgstPaise;
  const cgstLabel = isWithoutGst
    ? "CGST @ 0% (Without GST):"
    : foodSubtotalPaise > 0 && roomGstPercent !== foodGstPercent
    ? `CGST (${roomGstPercent / 2}% Room + ${foodGstPercent / 2}% Food):`
    : `CGST @ ${roomGstPercent / 2}%:`;
  const sgstLabel = isWithoutGst
    ? "SGST @ 0% (Without GST):"
    : foodSubtotalPaise > 0 && roomGstPercent !== foodGstPercent
    ? `SGST (${roomGstPercent / 2}% Room + ${foodGstPercent / 2}% Food):`
    : `SGST @ ${roomGstPercent / 2}%:`;
  const totalWithGstPaise = totalSubtotalPaise + calculatedCgstPaise + calculatedSgstPaise;
  const advanceDeductedPaise = Math.round(advanceDeducted * 100);
  const finalBalanceDuePaise = Math.max(0, totalWithGstPaise - advanceDeductedPaise);

  const isSplitValid = paymentMode !== "split" || isSplitDraftMatchingDue(splitDraft, finalBalanceDuePaise);

  const handleSettle = async () => {
    if (!folio) return;
    const parsedSplit = paymentMode === "split" ? parseSplitDraftPaise(splitDraft) : null;
    if (paymentMode === "split" && (!parsedSplit?.validNumbers || parsedSplit.totalPaise !== finalBalanceDuePaise)) {
      setError(`Split Cash + UPI + Card total must equal balance due (${formatPaiseToINR(finalBalanceDuePaise)}).`);
      return;
    }
    setSettling(true);
    setError(null);

    try {
      const payload = {
        stayId: folio.stayId,
        customerName: customerName.trim() || folio.guestName,
        customerMobile: customerMobile.trim() || folio.guestMobile,
        customerEmail: customerEmail.trim() || undefined,
        saveEmailToGuestProfile: saveEmailToProfile,
        customerGstin: isWithoutGst ? undefined : (customerGstin.trim() || undefined),
        noOfPax: noOfPax.trim() || undefined,
        gstMode,
        gstOverridePercent: parseGstOverridePercent(gstMode),
        paymentMode,
        paymentReference: paymentReference.trim() || undefined,
        splitPayment:
          paymentMode === "split" && parsedSplit
            ? {
                cashPaise: parsedSplit.cashPaise,
                upiPaise: parsedSplit.upiPaise,
                cardPaise: parsedSplit.cardPaise
              }
            : undefined,
        advanceDeductedPaise,
        extraCharges: extraCharges.map(e => ({
          description: e.description,
          subtext: e.subtext,
          ratePaise: Math.round(e.rateRupees * 100),
          quantity: e.quantity
        }))
      };

      const res = await fetch("/api/v1/checkout/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to settle folio");
      }

      onClose();
      onBillSettled(data.invoice);
    } catch (err: any) {
      setError(err.message || "Failed to settle bill");
    } finally {
      setSettling(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl overflow-hidden my-6 border border-gray-200">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-[#004b87] text-white">
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-amber-300" />
            <h2 className="text-lg font-bold">Guest Check-Out & Folio Settlement</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-blue-100 hover:text-white rounded-lg hover:bg-blue-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Occupied Room Selector */}
        <div className="px-6 py-3 bg-blue-50/60 border-b border-blue-100 flex items-center gap-3">
          <label className="text-xs font-semibold text-gray-700">Select Occupied Room to Settle:</label>
          <select
            value={roomNumber}
            onChange={(e) => {
              setRoomNumber(e.target.value);
              fetchFolio(e.target.value);
            }}
            className="px-3 py-1.5 text-xs font-bold border border-gray-300 rounded-lg focus:ring-2 focus:ring-[#004b87] bg-white min-w-[200px]"
          >
            {occupiedRooms.map(r => (
              <option key={r.roomNumber} value={r.roomNumber}>
                Room {r.roomNumber} {r.guestName ? `— ${r.guestName}` : ""}
              </option>
            ))}
            {occupiedRooms.length === 0 && (
              <option value="">No currently occupied rooms</option>
            )}
          </select>
          <Button
            onClick={() => fetchFolio(roomNumber)}
            className="text-xs px-3 py-1 bg-[#004b87] text-white hover:bg-blue-800"
          >
            Refresh Folio
          </Button>
          {loading && <span className="text-xs text-blue-700 animate-pulse">Loading charges...</span>}
        </div>

        {error && (
          <div className="mx-6 mt-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {folio && !loading && (
          <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
            {/* Stay & Guest Header Card */}
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-3.5 text-xs grid grid-cols-2 gap-3">
              <div>
                <span className="text-gray-500">Room & Type: </span>
                <span className="font-bold text-gray-900">Room {folio.roomNumber} ({folio.roomType})</span>
              </div>
              <div>
                <span className="text-gray-500">Duration: </span>
                <span className="font-bold text-gray-900">{folio.nights} {folio.nights > 1 ? "Nights" : "Night"}</span>
              </div>
              <div>
                <span className="text-gray-500">Check-In: </span>
                <span className="font-medium text-gray-900">{folio.checkInDate}</span>
              </div>
              <div>
                <span className="text-gray-500">Check-Out: </span>
                <span className="font-medium text-gray-900">{folio.checkOutDate}</span>
              </div>
            </div>

            {/* Editable Bill Profile */}
            <div className="border border-gray-200 rounded-lg p-3.5 space-y-3">
              <h3 className="text-xs font-bold text-gray-800 uppercase tracking-wider">Bill To / Guest Info</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Customer / Company Name</label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded focus:ring-1 focus:ring-[#004b87]"
                    placeholder="e.g. RK SATYAYU ENTERPRISE"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">Mobile Number</label>
                  <input
                    type="text"
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                    className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded focus:ring-1 focus:ring-[#004b87]"
                    placeholder="Mobile number"
                  />
                </div>
                {!isWithoutGst && (
                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">Customer GSTIN (Optional)</label>
                    <input
                      type="text"
                      value={customerGstin}
                      onChange={(e) => setCustomerGstin(e.target.value)}
                      className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded focus:ring-1 focus:ring-[#004b87]"
                      placeholder="e.g. 19AAAAA0000A1Z5"
                    />
                  </div>
                )}
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                    Guest Email (for Invoice & Thank-You)
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomerEmail(val);
                      // Typo detection
                      const lower = val.toLowerCase();
                      if (lower.includes("@gmial.com") || lower.includes("@gamil.com")) {
                        setEmailTypoSuggestion(val.replace(/@(gmial|gamil)\.com/i, "@gmail.com"));
                      } else if (lower.includes("@yaho.com")) {
                        setEmailTypoSuggestion(val.replace(/@yaho\.com/i, "@yahoo.com"));
                      } else if (lower.includes("@hotmial.com")) {
                        setEmailTypoSuggestion(val.replace(/@hotmial\.com/i, "@hotmail.com"));
                      } else {
                        setEmailTypoSuggestion(null);
                      }
                    }}
                    className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded focus:ring-1 focus:ring-[#004b87]"
                    placeholder="guest@example.com"
                  />
                  {emailTypoSuggestion && (
                    <div className="mt-1 text-[11px] text-amber-700 bg-amber-50 p-1.5 rounded flex items-center justify-between">
                      <span>Did you mean <b>{emailTypoSuggestion}</b>?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerEmail(emailTypoSuggestion);
                          setEmailTypoSuggestion(null);
                        }}
                        className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded font-bold hover:bg-amber-300"
                      >
                        Yes, Fix
                      </button>
                    </div>
                  )}
                  {!customerEmail && (
                    <p className="text-[10px] text-gray-500 mt-0.5">
                      No email on file. If left blank, invoice email will be skipped quietly.
                    </p>
                  )}
                  {customerEmail && (
                    <label className="flex items-center gap-1.5 mt-1 text-[10px] text-gray-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveEmailToProfile}
                        onChange={(e) => setSaveEmailToProfile(e.target.checked)}
                        className="rounded border-gray-300 text-[#004b87] focus:ring-[#004b87]"
                      />
                      Save email to guest profile for future stays
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* Also Staying (Accompanying occupants without ID numbers) */}
            {folio.occupants && folio.occupants.length > 1 && (
              <div className="bg-neutral-50 border border-neutral-200 rounded-lg p-3 text-xs space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-600 block">
                  Also Staying in Room {folio.roomNumber}
                </span>
                <div className="flex flex-wrap gap-2">
                  {folio.occupants.slice(1).map((occ, idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-neutral-300 rounded-lg px-2.5 py-1 text-xs flex items-center gap-1.5 shadow-2xs"
                    >
                      <span className="font-medium text-neutral-800">{occ.name}</span>
                      <span className="text-[10px] text-neutral-500">({occ.role})</span>
                      {occ.isUnder18 && (
                        <span className="text-[9px] bg-amber-100 text-amber-800 px-1 py-0.2 rounded font-bold border border-amber-300">
                          Under 18
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Charges Breakdown Table */}
            <div className="border border-gray-200 rounded-lg overflow-hidden text-xs">
              <div className="bg-[#004b87] text-white px-3 py-2 font-bold flex justify-between">
                <span>Charge Description</span>
                <span>Amount</span>
              </div>
              <div className="divide-y divide-gray-100">
                <div className="px-3 py-2 flex justify-between">
                  <span>Room Accommodation ({folio.nights} nights)</span>
                  <span className="font-medium">{formatPaiseToINR(folio.roomChargesPaise)}</span>
                </div>
                {folio.bedChargesPaise > 0 && (
                  <div className="px-3 py-2 flex justify-between text-gray-700">
                    <span>Extra Bed Charges</span>
                    <span>{formatPaiseToINR(folio.bedChargesPaise)}</span>
                  </div>
                )}
                {folio.otherChargesPaise > 0 && (
                  <div className="px-3 py-2 flex justify-between text-gray-700">
                    <span>Additional Amenities</span>
                    <span>{formatPaiseToINR(folio.otherChargesPaise)}</span>
                  </div>
                )}
                {folio.foodTotalPaise > 0 && (
                  <div className="px-3 py-2 flex justify-between text-gray-700">
                    <span>F&B Dining Orders ({folio.foodOrders.length} orders charged to room)</span>
                    <span>{formatPaiseToINR(folio.foodTotalPaise)}</span>
                  </div>
                )}
                {extraCharges.map((ec) => (
                  <div key={ec.id} className="px-3 py-2 flex justify-between items-center text-teal-800 bg-teal-50/40">
                    <div>
                      <span className="font-medium">{ec.description} (x{ec.quantity})</span>
                      {ec.subtext && <span className="text-[10px] text-gray-500 block">{ec.subtext}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{formatPaiseToINR(ec.rateRupees * 100 * ec.quantity)}</span>
                      <button onClick={() => removeExtraCharge(ec.id)} className="text-red-500 hover:text-red-700">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Subtotal & Taxes */}
              <div className="bg-gray-50 px-3 py-2.5 border-t border-gray-200 space-y-1 font-medium">
                <div className="flex justify-between">
                  <span className="text-gray-600">Sub-Total:</span>
                  <span>{formatPaiseToINR(totalSubtotalPaise)}</span>
                </div>
                {!isWithoutGst && (
                  <>
                    <div className="flex justify-between text-gray-600">
                      <span>{cgstLabel}</span>
                      <span>{formatPaiseToINR(calculatedCgstPaise)}</span>
                    </div>
                    <div className="flex justify-between text-gray-600">
                      <span>{sgstLabel}</span>
                      <span>{formatPaiseToINR(calculatedSgstPaise)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-amber-700">
                  <span>Less: Advance Paid / Adjusted:</span>
                  <span>- ₹{advanceDeducted.toLocaleString("en-IN")}</span>
                </div>
                <div className="flex justify-between text-sm font-extrabold text-[#004b87] border-t border-gray-300 pt-1.5">
                  <span>Balance Due (Total Receipt):</span>
                  <span>{formatPaiseToINR(finalBalanceDuePaise)}</span>
                </div>
              </div>
            </div>

            {/* Add Extra Charges Section */}
            <div className="border border-dashed border-gray-300 rounded-lg p-3 bg-gray-50/50 text-xs space-y-2">
              <span className="font-bold text-gray-700 block">+ Add Extra Manual Charge (e.g. Driver Room, Laundry, Banquet)</span>
              <div className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  placeholder="Charge Description (e.g. Driver Room)"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="col-span-5 px-2 py-1 border border-gray-300 rounded text-xs"
                />
                <input
                  type="number"
                  placeholder="Rate (₹)"
                  value={newRate}
                  onChange={(e) => setNewRate(e.target.value)}
                  className="col-span-3 px-2 py-1 border border-gray-300 rounded text-xs"
                />
                <input
                  type="number"
                  placeholder="Qty"
                  value={newQty}
                  onChange={(e) => setNewQty(e.target.value)}
                  className="col-span-2 px-2 py-1 border border-gray-300 rounded text-xs"
                />
                <Button
                  onClick={addExtraCharge}
                  className="col-span-2 px-2 py-1 text-xs bg-teal-700 text-white hover:bg-teal-800 flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </Button>
              </div>
            </div>

            {/* With GST / Without GST Option */}
            <GstToggleControl
              value={gstMode}
              onChange={setGstMode}
              perNightPaise={perNightRatePaise}
              label={`Final Invoice GST (Tariff ${formatPaiseToINR(perNightRatePaise)}/night)`}
              compact
            />

            {/* Payment Details */}
            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1.5">Payment Mode</label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                  {(
                    [
                      { id: "cash", label: "Cash" },
                      { id: "upi", label: "UPI" },
                      { id: "card", label: "Card" },
                      { id: "split", label: "Split (Cash+UPI)" },
                      { id: "multi", label: "Multi / Cheque" }
                    ] as const
                  ).map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => {
                        setPaymentMode(pm.id);
                        if (pm.id === "split") {
                          setTimeout(() => splitContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 40);
                        }
                      }}
                      className={`py-1.5 px-2 rounded-lg font-bold border text-[11px] transition-colors cursor-pointer ${
                        paymentMode === pm.id
                          ? pm.id === "split"
                            ? "bg-emerald-700 text-white border-emerald-700"
                            : "bg-[#004b87] text-white border-[#004b87]"
                          : pm.id === "split"
                          ? "bg-emerald-50/70 text-emerald-800 border-emerald-400 hover:bg-emerald-100"
                          : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
                      }`}
                    >
                      {pm.label}
                    </button>
                  ))}
                </div>
              </div>

              {paymentMode === "split" && (
                <div ref={splitContainerRef}>
                  <SplitPaymentControl
                    balanceDuePaise={finalBalanceDuePaise}
                    value={splitDraft}
                    onChange={setSplitDraft}
                    disabled={settling}
                    compact
                  />
                </div>
              )}

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Payment Reference (Txn ID / UTR)</label>
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="Optional reference / note"
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded focus:ring-1 focus:ring-[#004b87]"
                />
              </div>
            </div>

            {/* Settle Action Button */}
            <div className="pt-2">
              <Button
                onClick={handleSettle}
                disabled={settling || !isSplitValid}
                className="w-full py-3 bg-[#004b87] hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-sm rounded-lg shadow-md flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                {settling
                  ? "Settling Folio & Printing Invoice..."
                  : isWithoutGst
                  ? `Settle Folio & Generate Final Bill (Without GST) (${formatPaiseToINR(finalBalanceDuePaise)})`
                  : `Settle Folio & Generate Tax Invoice (${formatPaiseToINR(finalBalanceDuePaise)})`}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
