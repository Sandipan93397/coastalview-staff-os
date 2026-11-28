import React, { useState, useEffect } from "react";
import { formatPaiseToINR, InvoiceDTO } from "@coastal-view/shared";
import { X, Receipt, Plus, Trash2, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "./Button";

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
  const [folio, setFolio] = useState<FolioData | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [settling, setSettling] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Settlement Form Fields
  const [customerName, setCustomerName] = useState<string>("");
  const [customerMobile, setCustomerMobile] = useState<string>("");
  const [customerGstin, setCustomerGstin] = useState<string>("");
  const [noOfPax, setNoOfPax] = useState<string>("");
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card" | "multi">("cash");
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [advanceDeducted, setAdvanceDeducted] = useState<number>(0);

  // Extra manual charges (e.g. Driver Room, Laundry)
  const [extraCharges, setExtraCharges] = useState<ExtraChargeItem[]>([]);
  const [newDesc, setNewDesc] = useState<string>("");
  const [newSubtext, setNewSubtext] = useState<string>("");
  const [newRate, setNewRate] = useState<string>("");
  const [newQty, setNewQty] = useState<string>("1");

  useEffect(() => {
    if (initialRoomNumber) {
      setRoomNumber(initialRoomNumber);
    }
  }, [initialRoomNumber]);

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

  const totalSubtotalPaise = (folio?.subtotalPaise || 0) + extraSubtotalPaise;
  const calculatedCgstPaise = Math.round(totalSubtotalPaise * 0.025);
  const calculatedSgstPaise = Math.round(totalSubtotalPaise * 0.025);
  const totalWithGstPaise = totalSubtotalPaise + calculatedCgstPaise + calculatedSgstPaise;
  const advanceDeductedPaise = Math.round(advanceDeducted * 100);
  const finalBalanceDuePaise = Math.max(0, totalWithGstPaise - advanceDeductedPaise);

  const handleSettle = async () => {
    if (!folio) return;
    setSettling(true);
    setError(null);

    try {
      const payload = {
        stayId: folio.stayId,
        customerName: customerName.trim() || folio.guestName,
        customerMobile: customerMobile.trim() || folio.guestMobile,
        customerGstin: customerGstin.trim() || undefined,
        noOfPax: noOfPax.trim() || undefined,
        paymentMode,
        paymentReference: paymentReference.trim() || undefined,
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

        {/* Room Search Bar */}
        <div className="px-6 py-3 bg-blue-50/60 border-b border-blue-100 flex items-center gap-3">
          <label className="text-xs font-semibold text-gray-700">Room Number:</label>
          <input
            type="text"
            value={roomNumber}
            onChange={(e) => setRoomNumber(e.target.value)}
            className="w-24 px-2.5 py-1 text-sm font-bold border border-gray-300 rounded focus:ring-2 focus:ring-[#004b87] focus:outline-none"
            placeholder="e.g. 101"
          />
          <Button
            onClick={() => fetchFolio(roomNumber)}
            className="text-xs px-3 py-1 bg-[#004b87] text-white hover:bg-blue-800"
          >
            Fetch Folio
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
          <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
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
                <div>
                  <label className="text-[11px] font-semibold text-gray-600 block mb-1">No. of Pax</label>
                  <input
                    type="text"
                    value={noOfPax}
                    onChange={(e) => setNoOfPax(e.target.value)}
                    className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded focus:ring-1 focus:ring-[#004b87]"
                    placeholder="e.g. 2 Persons"
                  />
                </div>
              </div>
            </div>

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
                <div className="flex justify-between text-gray-600">
                  <span>CGST @ 2.5%:</span>
                  <span>{formatPaiseToINR(calculatedCgstPaise)}</span>
                </div>
                <div className="flex justify-between text-gray-600">
                  <span>SGST @ 2.5%:</span>
                  <span>{formatPaiseToINR(calculatedSgstPaise)}</span>
                </div>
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

            {/* Payment Details */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Payment Mode</label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as any)}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded focus:ring-1 focus:ring-[#004b87]"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI (GPay / PhonePe / QR)</option>
                  <option value="card">Card (POS Swiped)</option>
                  <option value="multi">Multi-Mode / Cheque</option>
                </select>
              </div>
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
                disabled={settling}
                className="w-full py-3 bg-[#004b87] hover:bg-blue-800 text-white font-bold text-sm rounded-lg shadow-md flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                {settling ? "Settling Folio & Printing Invoice..." : `Settle Folio & Generate Tax Invoice (${formatPaiseToINR(finalBalanceDuePaise)})`}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
