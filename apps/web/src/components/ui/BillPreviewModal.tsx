import React, { useState } from "react";
import { Button } from "./Button";
import { formatPaiseToINR } from "@coastal-view/shared";
import { Printer, MessageCircle, X } from "lucide-react";

interface BillPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentType: "bill" | "grc";
  groupBookingId?: string;
  leadGuestName: string;
  leadMobile: string;
  allocations: {
    roomNumber: string;
    rentPerNightPaise: number;
    nights: number;
    totalPaise: number;
    occupants: string[];
  }[];
  grandTotalPaise: number;
  advancePaidPaise: number;
  paymentMode: string;
}

export const BillPreviewModal: React.FC<BillPreviewModalProps> = ({
  isOpen,
  onClose,
  documentType,
  groupBookingId = "BK-20261128-001",
  leadGuestName,
  leadMobile,
  allocations,
  grandTotalPaise,
  advancePaidPaise,
  paymentMode
}) => {
  const [format, setFormat] = useState<"80mm" | "A5" | "A4">("80mm");
  const [lang, setLang] = useState<"en" | "hi">("en");

  if (!isOpen) return null;

  const balanceDue = grandTotalPaise - advancePaidPaise;
  const isGRC = documentType === "grc";

  const labels = {
    en: {
      title: isGRC ? "GUEST REGISTRATION CARD (GRC)" : "GUEST ADVANCE RECEIPT",
      docNo: "Booking Ref",
      date: "Date & Time",
      guest: "Primary Guest",
      mobile: "Mobile Number",
      payment: "Payment Mode",
      rooms: "ALLOCATED ROOMS & STAYS",
      subtotal: "Subtotal",
      gst: "GST (12% Accommodation)",
      grandTotal: "GRAND TOTAL",
      advance: "ADVANCE / PAID",
      balance: "BALANCE DUE",
      thankYou: "Thank you for choosing Coastal View Luxury Stay!",
      signature: "Guest Signature"
    },
    hi: {
      title: isGRC ? "अतिथि पंजीकरण पत्र (GRC)" : "अतिथि अग्रिम भुगतान रसीद",
      docNo: "बुकिंग संदर्भ",
      date: "दिनांक एवं समय",
      guest: "मुख्य अतिथि",
      mobile: "मोबाइल नंबर",
      payment: "भुगतान प्रकार",
      rooms: "आवंटित कमरे एवं प्रवास",
      subtotal: "उप-योग",
      gst: "जीएसटी (12%)",
      grandTotal: "कुल योग",
      advance: "अग्रिम / भुगतान",
      balance: "शेष देय राशि",
      thankYou: "कोस्टल व्यू में पधारने के लिए धन्यवाद!",
      signature: "अतिथि के हस्ताक्षर"
    }
  };

  const t = labels[lang];

  const handleWhatsApp = () => {
    const text = encodeURIComponent(
      `Welcome to Coastal View, ${leadGuestName}! Your booking ${groupBookingId} is confirmed. Total: ${formatPaiseToINR(grandTotalPaise)}, Advance Paid: ${formatPaiseToINR(advancePaidPaise)}.`
    );
    window.open(`https://wa.me/91${leadMobile.replace(/\D/g, "")}?text=${text}`, "_blank");
  };

  const widthClasses = {
    "80mm": "w-[320px] text-[11px] p-4",
    "A5": "w-[540px] text-xs p-6",
    "A4": "w-[720px] text-sm p-8"
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl max-w-3xl w-full overflow-hidden border border-[#e1d8c6]">
        {/* Modal Top Bar */}
        <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <b className="text-sm">Bill & Receipt Preview</b>
            <div className="flex gap-1 ml-3">
              {(["80mm", "A5", "A4"] as const).map(fmt => (
                <button
                  key={fmt}
                  onClick={() => setFormat(fmt)}
                  className={`text-xs px-2 py-0.5 rounded font-semibold ${
                    format === fmt ? "bg-white text-[#14307a]" : "bg-white/20 text-white"
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
            <div className="flex gap-1 ml-2">
              <button
                onClick={() => setLang("en")}
                className={`text-xs px-2 py-0.5 rounded font-semibold ${
                  lang === "en" ? "bg-white text-[#14307a]" : "bg-white/20 text-white"
                }`}
              >
                EN
              </button>
              <button
                onClick={() => setLang("hi")}
                className={`text-xs px-2 py-0.5 rounded font-semibold ${
                  lang === "hi" ? "bg-white text-[#14307a]" : "bg-white/20 text-white"
                }`}
              >
                हिं
              </button>
            </div>
          </div>

          <button onClick={onClose} className="text-white/80 hover:text-white">
            <X size={18} />
          </button>
        </div>

        {/* Printable Receipt Paper */}
        <div className="bg-neutral-100 p-4 flex justify-center overflow-x-auto">
          <div className={`bg-white shadow-md border border-neutral-300 font-sans leading-relaxed ${widthClasses[format]}`}>
            <div className="text-center border-b border-dashed border-neutral-400 pb-3 mb-3">
              <h2 className="text-base font-bold tracking-wider text-[#14307a]">🌊 COASTAL VIEW</h2>
              <p className="font-semibold text-xs text-neutral-800">{t.title}</p>
              <p className="text-[10px] text-neutral-500">Beach Road, Marine Drive, Digha · GSTIN: 19AAACC1265B1ZB</p>
            </div>

            <div className="space-y-1 mb-3 text-neutral-700">
              <div className="flex justify-between">
                <span>{t.docNo}:</span>
                <b className="font-mono">{groupBookingId}</b>
              </div>
              <div className="flex justify-between">
                <span>{t.date}:</span>
                <span>{new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
              </div>
              <div className="flex justify-between">
                <span>{t.guest}:</span>
                <b>{leadGuestName}</b>
              </div>
              <div className="flex justify-between">
                <span>{t.mobile}:</span>
                <span>{leadMobile}</span>
              </div>
              {!isGRC && (
                <div className="flex justify-between">
                  <span>{t.payment}:</span>
                  <b className="uppercase">{paymentMode}</b>
                </div>
              )}
            </div>

            <div className="border-t border-dashed border-neutral-400 pt-2 mb-3">
              <b className="block text-xs text-[#14307a] mb-2">{t.rooms}</b>
              <div className="space-y-1.5">
                {allocations.map((a, i) => (
                  <div key={i} className="flex justify-between text-neutral-800">
                    <div>
                      <b>Room {a.roomNumber}</b> ({a.nights} night @ {formatPaiseToINR(a.rentPerNightPaise)})
                      {isGRC && a.occupants.length > 0 && (
                        <div className="text-[10px] text-neutral-500">
                          Occupants: {a.occupants.join(", ")}
                        </div>
                      )}
                    </div>
                    <b className="font-mono">{formatPaiseToINR(a.totalPaise)}</b>
                  </div>
                ))}
              </div>
            </div>

            {!isGRC ? (
              <div className="border-t border-dashed border-neutral-400 pt-2 space-y-1">
                <div className="flex justify-between">
                  <span>{t.subtotal}:</span>
                  <span className="font-mono">{formatPaiseToINR(Math.round(grandTotalPaise / 1.12))}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t.gst}:</span>
                  <span className="font-mono">{formatPaiseToINR(grandTotalPaise - Math.round(grandTotalPaise / 1.12))}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-[#14307a] border-t border-neutral-200 pt-1">
                  <span>{t.grandTotal}:</span>
                  <span className="font-mono">{formatPaiseToINR(grandTotalPaise)}</span>
                </div>
                <div className="flex justify-between text-[#1f7a4d] font-semibold">
                  <span>{t.advance}:</span>
                  <span className="font-mono">{formatPaiseToINR(advancePaidPaise)}</span>
                </div>
                <div className="flex justify-between text-[#b42323] font-bold">
                  <span>{t.balance}:</span>
                  <span className="font-mono">{formatPaiseToINR(balanceDue)}</span>
                </div>
              </div>
            ) : (
              <div className="border-t border-dashed border-neutral-400 pt-6 mt-6">
                <div className="flex justify-between items-end">
                  <span className="text-[10px] text-neutral-400">Coastal View Reception</span>
                  <div className="text-center">
                    <div className="w-32 border-b border-black mb-1"></div>
                    <span className="text-[10px] font-semibold">{t.signature}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="text-center border-t border-dashed border-neutral-400 mt-4 pt-3 text-[10px] text-neutral-500">
              {t.thankYou}
            </div>
          </div>
        </div>

        {/* Modal Bottom Actions */}
        <div className="p-3 bg-white border-t border-[#e1d8c6] flex justify-between gap-2">
          <Button variant="muted" size="sm" onClick={onClose}>
            Close
          </Button>

          <div className="flex gap-2">
            <Button variant="primary" size="sm" onClick={handleWhatsApp} className="flex items-center gap-1.5">
              <MessageCircle size={14} /> WhatsApp
            </Button>
            <Button variant="navy" size="sm" onClick={() => window.print()} className="flex items-center gap-1.5">
              <Printer size={14} /> Print
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
