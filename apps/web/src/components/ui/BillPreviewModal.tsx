import React, { useRef, useState } from "react";
import {
  formatPaiseToINR,
  formatPaymentModeDisplay,
  SplitPaymentBreakdown,
  buildTaxBreakdownFromInvoice,
  resolveAccommodationGstRateFromTariff
} from "@coastal-view/shared";
import { useSettings } from "../../context/SettingsContext";
import { Printer, MessageCircle, X, Settings as SettingsIcon, CheckCircle, Download } from "lucide-react";
import { useNavigate } from "react-router-dom";

interface BillPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentType: "bill" | "grc";
  groupBookingId?: string;
  leadGuestName: string;
  leadMobile: string;
  guestPhotoUrl?: string;
  idProofType?: string;
  adultsCount?: number;
  childrenCount?: number;
  checkInDate?: string;
  checkOutDate?: string;
  allocations: {
    roomNumber: string;
    roomType?: string;
    rentPerNightPaise: number;
    nights: number;
    totalPaise: number;
    gstPercent?: number;
    occupants: string[];
  }[];
  grandTotalPaise: number;
  advancePaidPaise: number;
  paymentMode: string;
  splitPayment?: SplitPaymentBreakdown;
}

export const BillPreviewModal: React.FC<BillPreviewModalProps> = ({
  isOpen,
  onClose,
  documentType,
  groupBookingId = "BK-20261129-001",
  leadGuestName,
  leadMobile,
  guestPhotoUrl,
  idProofType = "Aadhaar Card (Verified)",
  adultsCount = 2,
  childrenCount = 0,
  checkInDate,
  checkOutDate,
  allocations,
  grandTotalPaise,
  advancePaidPaise,
  paymentMode,
  splitPayment
}) => {
  const navigate = useNavigate();
  const [format, setFormat] = useState<"80mm" | "A5" | "A4">("A5");
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const previewPaperRef = useRef<HTMLDivElement>(null);
  const { displayName, hotelName, address, gstin, phones, logoUrl } = useSettings();

  if (!isOpen) return null;

  const balanceDue = Math.max(0, grandTotalPaise - advancePaidPaise);
  const isGRC = documentType === "grc";
  const hideGst = allocations.length > 0 && allocations.every(a => Number(a.gstPercent ?? 5) === 0);

  // Calculate GST breakdown dynamically from allocation rates (<= ₹7,000: 5% | > ₹7,000: 18%)
  const mappedBillItems = allocations.map(a => {
    const rate = typeof a.gstPercent === "number"
      ? a.gstPercent
      : resolveAccommodationGstRateFromTariff(a.rentPerNightPaise);
    const allocTax = rate > 0 ? Math.round((a.totalPaise * rate) / (100 + rate)) : 0;
    const taxableAmt = Math.max(0, a.totalPaise - allocTax);
    const half = rate / 2;
    const cgst = Math.round((taxableAmt * half) / 100);
    const sgst = allocTax - cgst;
    return {
      description: `Room ${a.roomNumber} (${a.roomType || "Standard"})`,
      subtitle: `${a.nights} Night(s)`,
      ratePaise: a.rentPerNightPaise,
      quantity: Math.max(1, a.nights || 1),
      amountPaise: taxableAmt,
      taxRatePercent: rate,
      cgstPaise: cgst,
      sgstPaise: sgst
    };
  });
  const computedTaxBreakdown = hideGst
    ? []
    : buildTaxBreakdownFromInvoice(mappedBillItems, {
        subtotalPaise: grandTotalPaise,
        cgstPaise: 0,
        sgstPaise: 0
      });
  const taxPaise = hideGst ? 0 : computedTaxBreakdown.reduce((sum, tb) => sum + tb.totalTaxPaise, 0);
  const netRoomRentPaise = Math.max(0, grandTotalPaise - taxPaise);
  const gstLabelRates = computedTaxBreakdown.length > 0
    ? computedTaxBreakdown.map(tb => `${tb.ratePercent}%`).join(" / ")
    : "5%";

  const handleWhatsApp = () => {
    const text = encodeURIComponent(
      `नमस्ते ${leadGuestName}! ${displayName || "Hotel"} में आपका स्वागत है। आपकी बुकिंग (${groupBookingId}) कन्फर्म है। कुल राशि: ${formatPaiseToINR(grandTotalPaise)}, अग्रिम भुगतान: ${formatPaiseToINR(advancePaidPaise)}, शेष देय: ${formatPaiseToINR(balanceDue)}.`
    );
    window.open(`https://wa.me/91${leadMobile.replace(/\D/g, "")}?text=${text}`, "_blank");
  };

  const handlePrint = (printFmt?: "80mm" | "A5" | "A4") => {
    if (printFmt) setFormat(printFmt);
    setTimeout(() => {
      window.print();
    }, 100);
  };

  const handleDownloadPdf = async () => {
    try {
      setDownloadingPdf(true);
      const styleTags = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
        .map(el => el.outerHTML)
        .join("\n");
      const previewHtml = previewPaperRef.current?.outerHTML || "";
      const html = `<!doctype html><html><head><meta charset="utf-8"/><base href="${window.location.origin}/"/>${styleTags}</head><body style="margin:0;padding:12px;background:#fff;">${previewHtml}</body></html>`;
      const invoiceData = {
        documentType: "tax_invoice",
        documentTitle: isGRC ? "GUEST REGISTRATION CARD" : hideGst ? "INVOICE" : "OFFICIAL TAX INVOICE",
        isWithoutGst: hideGst,
        gstRateMode: hideGst ? "0" : "auto",
        invoiceNumber: groupBookingId,
        invoiceDate: displayCheckIn,
        hotel: {
          name: displayName || hotelName || "HOTEL COASTAL VIEW",
          address: address || "",
          phones: phones || "",
          email: "",
          gstin: hideGst ? "" : (gstin || ""),
          brandColor: "#14307a"
        },
        customer: {
          name: leadGuestName,
          mobile: leadMobile
        },
        stay: {
          checkInDate: displayCheckIn,
          checkOutDate: displayCheckOut,
          nights: allocations.reduce((s, a) => Math.max(s, a.nights || 0), 0),
          paxCount: adultsCount + childrenCount,
          roomsCount: allocations.length,
          roomsBreakdown: allocations.map(a => `Room ${a.roomNumber}`).join(", ")
        },
        items: mappedBillItems,
        subtotalPaise: netRoomRentPaise,
        taxBreakdown: computedTaxBreakdown,
        advancePaise: advancePaidPaise,
        totalReceiptPaise: grandTotalPaise,
        paymentMode,
        splitPayment,
        signatureLabels: {
          customer: "Guest Signature",
          manager: "Authorized Signatory / Stamp",
          billSection: "BILL SECTION"
        }
      };

      const res = await fetch("/api/v1/printing/render-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          html,
          invoiceData,
          filename: `${isGRC ? "GRC" : "Bill"}-${groupBookingId}-${format}.pdf`,
          format
        })
      });
      if (!res.ok) throw new Error("Failed to generate PDF");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${isGRC ? "GRC" : "Bill"}-${groupBookingId}-${format}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      alert(err?.message || "Failed to download PDF");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const widthClasses = {
    "80mm": "w-[340px] text-[11px] p-4 font-mono",
    "A5": "w-[580px] text-xs p-6 font-sans",
    "A4": "w-[760px] text-sm p-8 font-sans"
  };

  const displayCheckIn = checkInDate || new Date().toISOString().split("T")[0];
  const displayCheckOut = checkOutDate || new Date(Date.now() + 86400000).toISOString().split("T")[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl max-w-4xl w-full overflow-hidden border border-[#e1d8c6] flex flex-col max-h-[92vh]">
        {/* Top Bar with Bilingual PMS Controls */}
        <div className="bg-[#14307a] text-white px-4 py-2.5 flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-bold flex items-center gap-1.5 text-sm">
              📄 बिल प्रिव्यू (Bill Preview)
            </span>

            <span className="text-white/70 text-xs hidden sm:inline">प्रिंट फॉर्मेट:</span>
            <div className="flex bg-white/10 p-0.5 rounded-md gap-0.5">
              <button
                onClick={() => setFormat("80mm")}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                  format === "80mm" ? "bg-white text-[#14307a] shadow-xs" : "text-white hover:bg-white/10"
                }`}
              >
                3-inch POS (80mm)
              </button>
              <button
                onClick={() => setFormat("A5")}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                  format === "A5" ? "bg-[#2563eb] text-white font-bold shadow-xs" : "text-white hover:bg-white/10"
                }`}
              >
                A5 (हाफ पेज)
              </button>
              <button
                onClick={() => setFormat("A4")}
                className={`px-2.5 py-1 rounded text-xs font-semibold transition-all ${
                  format === "A4" ? "bg-[#2563eb] text-white font-bold shadow-xs" : "text-white hover:bg-white/10"
                }`}
              >
                A4 (फुल पेज)
              </button>
            </div>

            <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded hidden md:inline">
              Active: <b>{format}</b>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                onClose();
                navigate("/settings");
              }}
              className="px-2.5 py-1 bg-white/10 hover:bg-white/20 rounded flex items-center gap-1 text-[11px] transition-colors"
            >
              <SettingsIcon size={12} /> बिल सेटिंग (Bill Settings)
            </button>
            <button
              onClick={onClose}
              className="px-2.5 py-1 bg-white/10 hover:bg-rose-600 rounded flex items-center gap-1 text-[11px] font-semibold transition-colors"
            >
              <X size={13} /> बंद करें
            </button>
          </div>
        </div>

        {/* Scrollable Receipt Preview Paper */}
        <div className="bg-neutral-200/70 p-4 md:p-6 overflow-y-auto flex justify-center items-start grow">
          <div ref={previewPaperRef} className={`bg-white shadow-xl rounded-sm border border-neutral-300 leading-relaxed text-neutral-800 ${widthClasses[format]}`}>
            {/* Header: Hotel Brand and Document Badge */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between border-b-2 border-[#14307a] pb-4 mb-4 gap-3">
              <div className="flex items-center gap-3">
                {logoUrl ? (
                  <img src={logoUrl} alt="Logo" className="w-12 h-12 object-contain rounded" />
                ) : (
                  <div className="w-10 h-10 rounded bg-[#14307a] text-white font-bold flex items-center justify-center text-sm">
                    🏨
                  </div>
                )}
                <div>
                  <h2 className="text-base sm:text-lg font-bold tracking-wide text-[#14307a] uppercase">
                    {displayName || hotelName || "HOTEL GRAND PALACE"}
                  </h2>
                  <p className="text-[11px] text-neutral-600">{address || "Main Road, Near Beach, Mandarmani"}</p>
                  <p className="text-[10px] text-neutral-500 font-mono">
                    {!hideGst ? `GSTIN: ${gstin || "19BDJPD6308M1Z9"} | ` : ""}Phone: {phones || "+91 9900099999"}
                  </p>
                </div>
              </div>

              {/* Document Stamp Badge */}
              <div className="border border-sky-400 bg-sky-50/50 rounded p-2 text-right">
                <span className="block text-[11px] font-bold text-sky-900 uppercase">
                  {isGRC ? "OFFICIAL REGISTRATION RECEIPT (चेक-इन रसीद)" : hideGst ? "OFFICIAL INVOICE" : "OFFICIAL TAX INVOICE (कर चालान)"}
                </span>
                <span className="block font-mono font-bold text-xs text-neutral-900 mt-0.5">
                  {groupBookingId}
                </span>
                <span className="block text-[10px] text-neutral-500 mt-0.5">
                  {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })} {new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
            </div>

            {/* Guest Details & Stay Dates Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
              {/* Primary Guest Info Card */}
              <div className="border border-neutral-200 rounded p-3 flex gap-3 bg-neutral-50/50">
                {guestPhotoUrl ? (
                  <img src={guestPhotoUrl} alt="Guest" className="w-14 h-16 object-cover rounded border border-neutral-300" />
                ) : (
                  <div className="w-12 h-14 bg-neutral-200 rounded flex items-center justify-center text-neutral-400 text-xs">
                    Photo
                  </div>
                )}
                <div className="space-y-0.5 text-xs">
                  <b className="text-sm text-neutral-900 block capitalize">{leadGuestName}</b>
                  <p className="text-neutral-600 flex items-center gap-1 text-[11px]">
                    📞 Mobile: <span className="font-mono">{leadMobile}</span>
                  </p>
                  <p className="text-neutral-600 text-[11px] flex items-center gap-1">
                    <CheckCircle size={11} className="text-emerald-600" />
                    <span>ID Proof: <b>{idProofType}</b></span>
                  </p>
                  <p className="text-neutral-500 text-[10px]">
                    👥 Total Guests: {adultsCount} Adults, {childrenCount} Kid
                  </p>
                </div>
              </div>

              {/* Stay Dates & Duration Card */}
              <div className="border border-neutral-200 rounded p-3 bg-neutral-50/50 flex flex-col justify-between text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block mb-1">
                    🗓️ STAY DATES & DURATION
                  </span>
                  <div className="space-y-1">
                    {allocations.map((a, i) => (
                      <div key={i} className="flex justify-between items-center text-[11px]">
                        <span><b>Room {a.roomNumber}:</b> {displayCheckIn} - {displayCheckOut}</span>
                        <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-bold text-[10px]">
                          {a.nights} Night
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="text-[10px] text-neutral-400 border-t border-neutral-200 pt-1 mt-1">
                  Check-in 11:00 AM · Check-out 9:30 AM
                </div>
              </div>
            </div>

            {/* 1. ROOM CHARGES (कमरा किराया) TABLE */}
            <div className="mb-4">
              <b className="block text-xs font-bold text-neutral-900 uppercase mb-1.5">
                1. ROOM CHARGES (कमरा किराया):
              </b>
              <div className="border border-neutral-300 rounded overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-neutral-100 border-b border-neutral-300 text-neutral-700 font-bold text-[11px]">
                    <tr>
                      <th className="py-1.5 px-2.5">ROOM</th>
                      <th className="py-1.5 px-2.5">GUEST NAME</th>
                      <th className="py-1.5 px-2.5">ROOM TYPE</th>
                      <th className="py-1.5 px-2.5 text-right">TARIFF (₹)</th>
                      <th className="py-1.5 px-2.5 text-center">NIGHTS</th>
                      <th className="py-1.5 px-2.5 text-right">TOTAL (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200">
                    {allocations.map((a, idx) => (
                      <tr key={idx} className="hover:bg-neutral-50/50">
                        <td className="py-1.5 px-2.5 font-bold text-neutral-900">{a.roomNumber}</td>
                        <td className="py-1.5 px-2.5">{a.occupants[0] || leadGuestName}</td>
                        <td className="py-1.5 px-2.5 text-neutral-600">{a.roomType || "Deluxe Room"}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono">{formatPaiseToINR(a.rentPerNightPaise)}</td>
                        <td className="py-1.5 px-2.5 text-center">{a.nights} Night</td>
                        <td className="py-1.5 px-2.5 text-right font-mono font-bold text-emerald-700">
                          {formatPaiseToINR(a.totalPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Financial Summary Calculation (Right-aligned Box) */}
            <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-t border-neutral-200 pt-3 mb-6">
              <div className="text-xs space-y-1 text-neutral-700">
                <div>Payment Mode: <b className="uppercase">{formatPaymentModeDisplay(paymentMode, splitPayment)}</b></div>
                <div>Status: <span className="text-emerald-700 font-bold">CONFIRMED & SETTLED</span></div>
                <div className="text-[10px] text-neutral-400 mt-2">
                  Computer generated official receipt. Verified electronically.
                </div>
              </div>

              {/* Totals Table */}
              <div className="w-full sm:w-64 space-y-1 text-xs border border-neutral-200 rounded p-2.5 bg-neutral-50/50">
                <div className="flex justify-between text-neutral-600 text-[11px]">
                  <span>Total Room Rent:</span>
                  <span className="font-mono">{formatPaiseToINR(netRoomRentPaise)}</span>
                </div>
                {!hideGst && (
                  <div className="flex justify-between text-neutral-600 text-[11px]">
                    <span>GST Tax ({gstLabelRates}):</span>
                    <span className="font-mono">{formatPaiseToINR(taxPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between text-neutral-600 text-[11px] border-t border-neutral-200 pt-0.5">
                  <span>Subtotal:</span>
                  <span className="font-mono">{formatPaiseToINR(grandTotalPaise)}</span>
                </div>
                <div className="flex justify-between text-xs font-bold text-[#14307a] border-t border-neutral-300 pt-1">
                  <span>Grand Total:</span>
                  <span className="font-mono">{formatPaiseToINR(grandTotalPaise)}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-bold text-xs">
                  <span>Advance / Paid:</span>
                  <span className="font-mono">{formatPaiseToINR(advancePaidPaise)}</span>
                </div>
                <div className="flex justify-between text-rose-700 font-bold text-xs border-t border-neutral-200 pt-0.5">
                  <span>Balance Due:</span>
                  <span className="font-mono">{formatPaiseToINR(balanceDue)}</span>
                </div>
              </div>
            </div>

            {/* Signatures Line */}
            <div className="pt-8 border-t border-dashed border-neutral-300 flex justify-between items-end text-xs text-neutral-600">
              <div className="text-center">
                <div className="w-36 border-b border-neutral-800 mb-1"></div>
                <span>Guest Signature</span>
              </div>

              <div className="text-center">
                <div className="w-40 border-b border-neutral-800 mb-1"></div>
                <span>Authorized Signatory / Stamp</span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Bottom Actions Bar matching PMS Reference */}
        <div className="p-3 bg-neutral-900 text-white flex flex-wrap items-center justify-between gap-2 border-t border-neutral-700">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-neutral-400 hidden sm:inline">
              डिफ़ॉल्ट फॉर्मेट बदलने के लिए ऊपर बिल सेटिंग पर क्लिक करें
            </span>
            <button
              onClick={onClose}
              className="px-3 py-1.5 bg-neutral-800 hover:bg-neutral-700 rounded text-xs font-semibold flex items-center gap-1 transition-colors"
            >
              <X size={14} /> बंद करें (Close)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleWhatsApp}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs"
            >
              <MessageCircle size={14} /> WhatsApp Welcome
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded text-xs font-bold flex items-center gap-1 transition-colors shadow-xs cursor-pointer"
            >
              <Download size={13} /> {downloadingPdf ? "Generating..." : "Download PDF"}
            </button>
            <button
              onClick={() => handlePrint("80mm")}
              className="px-3 py-1.5 bg-[#14307a] hover:bg-[#0f245c] text-white rounded text-xs font-semibold flex items-center gap-1 transition-colors shadow-xs"
            >
              <Printer size={13} /> 80mm POS थर्मल प्रिंट
            </button>
            <button
              onClick={() => handlePrint("A5")}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-bold flex items-center gap-1 transition-colors shadow-xs"
            >
              <Printer size={13} /> A5 हाफ पेज प्रिंट
            </button>
            <button
              onClick={() => handlePrint("A4")}
              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-bold flex items-center gap-1 transition-colors shadow-xs"
            >
              <Printer size={13} /> A4 फुल पेज प्रिंट
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
