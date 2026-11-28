import React, { useRef } from "react";
import { InvoiceDTO } from "@coastal-view/shared";
import { Printer, MessageCircle, X } from "lucide-react";
import { Button } from "./Button";

interface FinalInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: InvoiceDTO | null;
}

export const FinalInvoiceModal: React.FC<FinalInvoiceModalProps> = ({
  isOpen,
  onClose,
  invoice
}) => {
  const printRef = useRef<HTMLDivElement>(null);

  if (!isOpen || !invoice) return null;

  const handlePrint = () => {
    window.print();
  };

  const handleWhatsApp = () => {
    const text = encodeURIComponent(
      `Hello ${invoice.customerName},\nHere is your official GST Tax Invoice from ${invoice.hotelName}.\nInvoice No: ${invoice.invoiceNumber}\nTotal Amount: ₹${(invoice.totalReceiptPaise / 100).toLocaleString("en-IN")}\nThank you for staying with us!`
    );
    window.open(`https://wa.me/?text=${text}`, "_blank");
  };

  // Helper to split paise into integer rupees and 2-digit paise
  const splitPaise = (paise?: number | null) => {
    if (paise === undefined || paise === null || paise === 0) {
      return { rs: "—", p: "—" };
    }
    const rs = Math.floor(paise / 100).toLocaleString("en-IN");
    const p = String(paise % 100).padStart(2, "0");
    return { rs, p };
  };

  const subtotalSplit = splitPaise(invoice.subtotalPaise);
  const cgstSplit = splitPaise(invoice.cgstPaise);
  const sgstSplit = splitPaise(invoice.sgstPaise);
  const guestChargesSplit = invoice.guestChargesPaise > 0 ? splitPaise(invoice.guestChargesPaise) : { rs: "—", p: "—" };
  const cancellationSplit = invoice.cancellationChargesPaise > 0 ? splitPaise(invoice.cancellationChargesPaise) : { rs: "—", p: "—" };
  const advanceSplit = invoice.advancePaise > 0 ? splitPaise(invoice.advancePaise) : { rs: "—", p: "—" };
  const totalSplit = splitPaise(invoice.totalReceiptPaise);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #authentic-invoice-sheet, #authentic-invoice-sheet * {
            visibility: visible;
          }
          #authentic-invoice-sheet {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            margin: 0;
            padding: 20px;
            background: white !important;
            box-shadow: none !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div className="relative w-full max-w-4xl bg-white rounded-xl shadow-2xl overflow-hidden my-6 border border-gray-200">
        {/* Top Control Bar */}
        <div className="no-print flex items-center justify-between px-6 py-4 bg-gray-900 text-white border-b border-gray-800">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-base tracking-wide text-teal-400">
              Tax Invoice Generated: {invoice.invoiceNumber}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Button
              onClick={handleWhatsApp}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-3 py-1.5 flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" /> WhatsApp
            </Button>
            <Button
              onClick={handlePrint}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-1.5 flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" /> Print (A4)
            </Button>
            <button
              onClick={onClose}
              className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-gray-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Authentic Sheet matching Mandarmani Bill Template */}
        <div
          id="authentic-invoice-sheet"
          ref={printRef}
          className="p-8 md:p-12 bg-white text-gray-900 font-sans leading-relaxed"
          style={{ minHeight: "297mm", maxWidth: "210mm", margin: "0 auto" }}
        >
          {/* Header Section */}
          <div className="flex items-start justify-between border-b-2 border-[#004b87] pb-4 mb-4">
            <div>
              <div className="text-[11px] font-bold text-[#004b87] tracking-wider uppercase border-b border-[#004b87] inline-block mb-1">
                GST INVOICE
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold text-[#004b87] font-serif tracking-tight">
                {invoice.hotelName}
              </h1>
              <div className="text-xs text-gray-700 mt-1 space-y-0.5">
                <p>{invoice.hotelAddress}</p>
                <p>Ph. No.: {invoice.hotelPhones}</p>
                <p>E-mail: {invoice.hotelEmail}</p>
              </div>
            </div>

            {/* Circular Logo */}
            <div className="flex-shrink-0 ml-4">
              <img
                src={invoice.logoUrl || "/coastal-view-logo.jpg"}
                alt="Coastal View Logo"
                className="w-24 h-24 rounded-full object-cover border-2 border-amber-400 shadow-sm"
              />
            </div>
          </div>

          {/* Grid Info Details */}
          <div className="border border-[#004b87] text-xs mb-4">
            <div className="grid grid-cols-12 border-b border-[#004b87]">
              <div className="col-span-3 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                Customer Name
              </div>
              <div className="col-span-4 font-semibold uppercase p-2 border-r border-[#004b87]">
                {invoice.customerName}
              </div>
              <div className="col-span-2 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                Invoice Date
              </div>
              <div className="col-span-3 p-2 font-medium">
                {invoice.invoiceDate}
              </div>
            </div>

            <div className="grid grid-cols-12 border-b border-[#004b87]">
              <div className="col-span-3 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                Customer Mobile
              </div>
              <div className="col-span-4 p-2 border-r border-[#004b87]">
                {invoice.customerMobile || "—"}
              </div>
              <div className="col-span-2 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                Check-In Date
              </div>
              <div className="col-span-3 p-2 font-medium">
                {invoice.checkInDate}
              </div>
            </div>

            <div className="grid grid-cols-12 border-b border-[#004b87]">
              <div className="col-span-3 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                No. of Pax
              </div>
              <div className="col-span-4 p-2 border-r border-[#004b87]">
                {invoice.noOfPax}
              </div>
              <div className="col-span-2 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                Check-Out Date
              </div>
              <div className="col-span-3 p-2 font-medium">
                {invoice.checkOutDate} ({invoice.nights} {invoice.nights > 1 ? "Nights" : "Night"})
              </div>
            </div>

            <div className="grid grid-cols-12">
              <div className="col-span-3 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                Total Rooms
              </div>
              <div className="col-span-4 p-2 border-r border-[#004b87]">
                {invoice.totalRooms}
              </div>
              <div className="col-span-2 font-bold text-[#004b87] bg-blue-50/50 p-2 border-r border-[#004b87]">
                GSTIN
              </div>
              <div className="col-span-3 p-2 font-bold">
                {invoice.gstin}
              </div>
            </div>
          </div>

          {/* Itemized Table */}
          <div className="border border-[#004b87] text-xs mb-4">
            {/* Header */}
            <div className="grid grid-cols-12 bg-[#004b87] text-white font-bold text-center py-2">
              <div className="col-span-6 text-left px-3">DESCRIPTION</div>
              <div className="col-span-2 border-l border-blue-400">RATE (Rs.)</div>
              <div className="col-span-1 border-l border-blue-400">QTY</div>
              <div className="col-span-2 border-l border-blue-400">AMOUNT Rs.</div>
              <div className="col-span-1 border-l border-blue-400">P.</div>
            </div>

            {/* Line Items */}
            {invoice.items.map((item, idx) => {
              const rateRs = Math.floor(item.ratePaise / 100).toLocaleString("en-IN");
              const amtSplit = splitPaise(item.amountPaise);
              const qtyStr = String(item.quantity).padStart(2, "0");

              return (
                <div key={idx} className="grid grid-cols-12 border-b border-gray-200 min-h-[3.25rem] items-center">
                  <div className="col-span-6 px-3 py-2">
                    <div className="font-bold text-gray-900">{item.description}</div>
                    {item.subtext && (
                      <div className="text-[11px] text-gray-600 italic mt-0.5">{item.subtext}</div>
                    )}
                  </div>
                  <div className="col-span-2 text-right pr-4 border-l border-gray-200">{rateRs}</div>
                  <div className="col-span-1 text-center border-l border-gray-200">{qtyStr}</div>
                  <div className="col-span-2 text-right pr-4 border-l border-gray-200 font-medium">{amtSplit.rs}</div>
                  <div className="col-span-1 text-center border-l border-gray-200">{amtSplit.p}</div>
                </div>
              );
            })}

            {/* Subtotal */}
            <div className="grid grid-cols-12 border-t-2 border-[#004b87] font-bold bg-gray-50/70 py-1.5 items-center">
              <div className="col-span-9 px-3 uppercase text-[#004b87]">
                SUB-TOTAL (ACCOMMODATION CHARGES)
              </div>
              <div className="col-span-2 text-right pr-4 border-l border-gray-200">{subtotalSplit.rs}</div>
              <div className="col-span-1 text-center border-l border-gray-200">{subtotalSplit.p}</div>
            </div>

            {/* GSTIN row */}
            <div className="grid grid-cols-12 border-t border-gray-200 py-1 items-center">
              <div className="col-span-9 px-3 font-semibold text-gray-800">
                GSTIN: {invoice.hotelGstin}
              </div>
              <div className="col-span-2 text-center border-l border-gray-200">—</div>
              <div className="col-span-1 text-center border-l border-gray-200">—</div>
            </div>

            {/* CGST @ 2.5% */}
            <div className="grid grid-cols-12 border-t border-gray-200 py-1 items-center font-medium">
              <div className="col-span-9 px-3">
                CGST @ 2.5%
              </div>
              <div className="col-span-2 text-right pr-4 border-l border-gray-200">{cgstSplit.rs}</div>
              <div className="col-span-1 text-center border-l border-gray-200">{cgstSplit.p}</div>
            </div>

            {/* SGST @ 2.5% */}
            <div className="grid grid-cols-12 border-t border-gray-200 py-1 items-center font-medium">
              <div className="col-span-9 px-3">
                SGST @ 2.5%
              </div>
              <div className="col-span-2 text-right pr-4 border-l border-gray-200">{sgstSplit.rs}</div>
              <div className="col-span-1 text-center border-l border-gray-200">{sgstSplit.p}</div>
            </div>

            {/* Guest charges */}
            <div className="grid grid-cols-12 border-t border-gray-200 py-1 items-center">
              <div className="col-span-9 px-3 text-gray-800">
                GUEST CHARGES (if applicable)
              </div>
              <div className="col-span-2 text-center border-l border-gray-200">{guestChargesSplit.rs}</div>
              <div className="col-span-1 text-center border-l border-gray-200">{guestChargesSplit.p}</div>
            </div>

            {/* Less: Cancellation */}
            <div className="grid grid-cols-12 border-t border-gray-200 py-1 items-center">
              <div className="col-span-9 px-3 text-gray-800">
                Less : Cancellation Charges
              </div>
              <div className="col-span-2 text-center border-l border-gray-200">{cancellationSplit.rs}</div>
              <div className="col-span-1 text-center border-l border-gray-200">{cancellationSplit.p}</div>
            </div>

            {/* Less: Advance */}
            <div className="grid grid-cols-12 border-t border-gray-200 py-1 items-center">
              <div className="col-span-9 px-3 text-gray-800">
                Less : Advance
              </div>
              <div className="col-span-2 text-right pr-4 border-l border-gray-200 font-medium">
                {advanceSplit.rs}
              </div>
              <div className="col-span-1 text-center border-l border-gray-200">
                {advanceSplit.p}
              </div>
            </div>

            {/* Total Receipt */}
            <div className="grid grid-cols-12 border-t-2 border-[#004b87] bg-blue-50/50 py-2 items-center font-extrabold text-sm text-[#004b87]">
              <div className="col-span-9 px-3 uppercase text-right pr-6">
                TOTAL RECEIPT (Incl. 5% GST)
              </div>
              <div className="col-span-2 text-right pr-4 border-l border-[#004b87]">
                {totalSplit.rs}
              </div>
              <div className="col-span-1 text-center border-l border-[#004b87]">
                {totalSplit.p}
              </div>
            </div>
          </div>

          {/* Amount In Words Box */}
          <div className="border border-[#004b87] bg-blue-50/30 p-2.5 rounded-sm text-xs mb-8">
            <span className="font-bold text-[#004b87]">Total Receipt Rupees (in words): </span>
            <span className="font-semibold text-gray-900">{invoice.totalInWords}</span>
          </div>

          {/* Signatures */}
          <div className="pt-10 mb-6">
            <div className="grid grid-cols-3 text-center text-xs font-bold text-gray-800">
              <div>
                <div className="border-t border-gray-400 w-36 mx-auto mb-1"></div>
                CUSTOMER'S SIGN
              </div>
              <div>
                <div className="border-t border-gray-400 w-36 mx-auto mb-1"></div>
                MANAGER
              </div>
              <div>
                <div className="border-t border-gray-400 w-36 mx-auto mb-1"></div>
                BILL SECTION
              </div>
            </div>
          </div>

          {/* Checkout Time Notice */}
          <div className="border-t border-dotted border-blue-400 pt-3 text-center">
            <span className="text-xs font-extrabold text-[#004b87] tracking-wider uppercase">
              CHECK OUT TIME {invoice.checkoutTime}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
