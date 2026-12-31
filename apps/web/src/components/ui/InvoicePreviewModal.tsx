import React, { useState, useEffect, useRef } from "react";
import {
  PrintFormat,
  PrintLanguage,
  PrintInvoiceData,
  renderInvoiceA4Html,
  renderInvoiceA5Html,
  renderInvoice80mmHtml,
  buildTaxBreakdownFromInvoice,
  isWithoutGstInvoice,
  InvoiceDTO,
  DEFAULT_GOOGLE_REVIEW_URL
} from "@coastal-view/shared";
import { Printer, Download, MessageCircle, Mail, X, FileText, Smartphone } from "lucide-react";
import { useSettings } from "../../context/SettingsContext";
import { dispatchClickToWhatsApp } from "../../lib/whatsapp";

interface InvoicePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice: InvoiceDTO | null;
  initialFormat?: PrintFormat;
  isDuplicate?: boolean;
}

export const InvoicePreviewModal: React.FC<InvoicePreviewModalProps> = ({
  isOpen,
  onClose,
  invoice,
  initialFormat,
  isDuplicate = false
}) => {
  const { settings } = useSettings();
  
  // Default format: prop > settings preference > device memory > 'a4'
  const defaultFormat: PrintFormat = initialFormat || (settings.default_print_format as PrintFormat) || "a4";
  const [format, setFormat] = useState<PrintFormat>(defaultFormat);
  const [language, setLanguage] = useState<PrintLanguage>("en");
  const [isDownloading, setIsDownloading] = useState(false);
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [manualRecipient, setManualRecipient] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (initialFormat) setFormat(initialFormat);
  }, [initialFormat, isOpen]);

  if (!isOpen || !invoice) return null;

  const hideGst = isWithoutGstInvoice(invoice);
  const computedTaxBreakdown = hideGst
    ? []
    : buildTaxBreakdownFromInvoice(invoice.items, {
        subtotalPaise: invoice.subtotalPaise,
        cgstPaise: invoice.cgstPaise,
        sgstPaise: invoice.sgstPaise,
        igstPaise: invoice.igstPaise
      });
  const fallbackRate = hideGst ? 0 : (computedTaxBreakdown[0]?.ratePercent ?? 5);
  const rawDocTitle = (invoice as any).documentTitle as string | undefined;
  const resolvedDocTitle = hideGst
    ? (rawDocTitle && !/gst\s*invoice|tax\s*invoice/i.test(rawDocTitle) ? rawDocTitle : "INVOICE")
    : (rawDocTitle || "GST INVOICE");

  // Build PrintInvoiceData from InvoiceDTO and Settings
  const printData: PrintInvoiceData = {
    id: invoice.id,
    documentType: (invoice as any).registrationType === "composition" || (invoice as any).registrationType === "unregistered"
      ? "bill_of_supply"
      : "tax_invoice",
    documentTitle: resolvedDocTitle,
    gstRateMode: (invoice as any).gstRateMode || (hideGst ? "0" : "auto"),
    isWithoutGst: hideGst,
    isDuplicate,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: invoice.invoiceDate,
    hotel: {
      name: invoice.hotelName || settings.hotel_name || "Hotel Coastal View Manage by Ani's",
      address: invoice.hotelAddress || settings.property_address || "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455",
      phones: invoice.hotelPhones || settings.contact_phone || "78120 27551, +91 96205 36361",
      email: invoice.hotelEmail || settings.contact_email || "coastalviewbyanis@gmail.com",
      gstin: hideGst ? "" : (invoice.hotelGstin || settings.gstin || "19BDJPD6308M1Z9"),
      checkoutTime: (invoice as any).checkoutTime || settings.checkout_time || "9:30 A.M.",
      brandColor: settings.brand_color || "#004767",
      logoUrl: "/coastal-view-logo.png"
    },
    customer: {
      name: invoice.customerName,
      companyName: (invoice as any).companyName || undefined,
      mobile: invoice.customerMobile,
      gstin: hideGst ? undefined : (invoice.customerGstin || undefined)
    },
    stay: {
      checkInDate: invoice.checkInDate,
      checkOutDate: invoice.checkOutDate,
      nights: invoice.nights,
      paxCount: parseInt(invoice.noOfPax) || 1,
      roomsCount: parseInt(invoice.totalRooms) || 1,
      roomsBreakdown: invoice.totalRooms
    },
    items: invoice.items.map((it, idx) => ({
      id: `it_${idx}`,
      description: it.description,
      subtitle: it.subtext,
      ratePaise: it.ratePaise,
      quantity: it.quantity,
      amountPaise: it.amountPaise,
      taxRatePercent: typeof it.taxRatePercent === "number" ? it.taxRatePercent : fallbackRate,
      sacCode: it.sacCode
    })),
    subtotalPaise: invoice.subtotalPaise,
    taxBreakdown: computedTaxBreakdown,
    guestChargesPaise: invoice.guestChargesPaise,
    cancellationChargesPaise: invoice.cancellationChargesPaise,
    advancePaise: invoice.advancePaise,
    roundOffPaise: invoice.roundOffPaise,
    totalReceiptPaise: invoice.totalReceiptPaise,
    totalInWords: invoice.totalInWords,
    paymentMode: invoice.paymentMode,
    splitPayment: invoice.splitPayment || undefined,
    compositionDisclaimer: (invoice as any).disclaimer || "Composition taxable person, not eligible to collect tax on supplies.",
    language
  };

  // Generate HTML matching exact backend rendering
  let activeHtml = "";
  if (format === "a5") {
    activeHtml = renderInvoiceA5Html(printData);
  } else if (format === "80mm") {
    activeHtml = renderInvoice80mmHtml(printData);
  } else {
    activeHtml = renderInvoiceA4Html(printData);
  }

  const handlePrint = () => {
    if (iframeRef.current && iframeRef.current.contentWindow) {
      iframeRef.current.contentWindow.focus();
      iframeRef.current.contentWindow.print();
    } else {
      window.print();
    }
  };

  const handleDownloadPdf = async () => {
    try {
      setIsDownloading(true);
      const res = await fetch(`/api/v1/printing/pdf/${invoice.id}?format=${format}&lang=${language}&duplicate=${isDuplicate}`, {
        credentials: "include"
      });
      if (!res.ok) throw new Error("Failed to generate PDF");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Invoice-${invoice.invoiceNumber.replace(/[^a-zA-Z0-9-_]/g, "_")}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err: any) {
      alert("Error downloading PDF: " + (err.message || "Unknown error"));
    } finally {
      setIsDownloading(false);
    }
  };

  const handleWhatsApp = async () => {
    const amountStr = (invoice.totalReceiptPaise / 100).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    const tokenSuffix = invoice.verifyToken ? `?t=${encodeURIComponent(invoice.verifyToken)}` : "";
    const verifyUrl = `${window.location.origin}/verify-invoice/${encodeURIComponent(invoice.invoiceNumber)}${tokenSuffix}`;
    const reviewUrl = String((settings as any).google_review_url || DEFAULT_GOOGLE_REVIEW_URL);
    const hotelLabel = invoice.hotelName || settings.hotel_name || "Hotel Coastal View";
    const docLabel = hideGst ? "Invoice" : "GST Tax Invoice";
    const messageText =
      language === "hi"
        ? `🧾 *आधिकारिक ${docLabel} — ${hotelLabel}*\nनमस्ते *${invoice.customerName}*! 🙏\n\n📄 *इनवॉइस नंबर:* ${invoice.invoiceNumber}\n💰 *कुल राशि:* ₹${amountStr}\n📅 *चेक-इन:* ${invoice.checkInDate} | *चेक-आउट:* ${invoice.checkOutDate}\n🔗 *इनवॉइस देखें:* ${verifyUrl}\n\n⭐ कृपया Google पर अपना अनुभव साझा करें:\n${reviewUrl}`
        : `🧾 *Official ${docLabel} — ${hotelLabel}*\nNamaste *${invoice.customerName}*! 🙏\n\n📄 *Invoice No:* ${invoice.invoiceNumber}\n💰 *Total Amount:* ₹${amountStr}\n📅 *Stay:* ${invoice.checkInDate} to ${invoice.checkOutDate}\n🔗 *View / Verify Invoice:* ${verifyUrl}\n\n⭐ Please share your Google review:\n${reviewUrl}`;

    const result = await dispatchClickToWhatsApp({
      recipientMobile: invoice.customerMobile,
      recipientName: invoice.customerName,
      templateKey: "invoice",
      language: language === "hi" ? "hi" : "en",
      placeholders: {
        hotel_name: hotelLabel,
        invoice_number: invoice.invoiceNumber,
        amount: amountStr,
        invoice_link: verifyUrl,
        review_link: reviewUrl
      },
      messageText
    });

    if (result.blockedByConsent) {
      setEmailStatus("WhatsApp opened, but note: guest is marked Opted Out in WhatsApp Consent Log.");
    } else if (result.logged) {
      setEmailStatus(`WhatsApp opened for ${invoice.customerMobile} and saved to Message Log.`);
    } else {
      setEmailStatus("WhatsApp Web opened with pre-filled invoice message.");
    }
    setTimeout(() => setEmailStatus(null), 5000);
  };

  const handleEmail = async (overrideRecipient?: string) => {
    try {
      const recipientToSend = overrideRecipient || manualRecipient || (invoice as any).customerEmail;
      if (!recipientToSend && !emailModalOpen) {
        setEmailModalOpen(true);
        return;
      }

      setSendingEmail(true);
      const res = await fetch(`/api/v1/checkout/invoice/${invoice.id}/resend-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ recipient: recipientToSend })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send invoice email");

      setEmailStatus(data.message || "Invoice PDF dispatched to guest's email address.");
      setEmailModalOpen(false);
      setTimeout(() => setEmailStatus(null), 5000);
    } catch (err: any) {
      alert("Error sending email: " + (err.message || "Unknown error"));
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-5xl bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] border border-gray-300">
        
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between px-5 py-3.5 bg-gray-900 text-white border-b border-gray-800 gap-3">
          
          {/* Format Tabs */}
          <div className="flex items-center bg-gray-800 p-1 rounded-lg border border-gray-700">
            <button
              onClick={() => setFormat("80mm")}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 ${
                format === "80mm" ? "bg-teal-600 text-white shadow-sm" : "text-gray-300 hover:text-white"
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" /> 80mm POS
            </button>
            <button
              onClick={() => setFormat("a5")}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 ${
                format === "a5" ? "bg-teal-600 text-white shadow-sm" : "text-gray-300 hover:text-white"
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> A5 Half
            </button>
            <button
              onClick={() => setFormat("a4")}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-all flex items-center gap-1.5 ${
                format === "a4" ? "bg-teal-600 text-white shadow-sm" : "text-gray-300 hover:text-white"
              }`}
            >
              <FileText className="w-3.5 h-3.5" /> A4 Full
            </button>
          </div>

          {/* Language Toggle */}
          <div className="flex items-center bg-gray-800 p-1 rounded-lg border border-gray-700 text-xs font-medium">
            <span className="text-gray-400 px-2">Lang:</span>
            <button
              onClick={() => setLanguage("en")}
              className={`px-2.5 py-1 rounded-md transition-all ${
                language === "en" ? "bg-blue-600 text-white font-bold" : "text-gray-300 hover:text-white"
              }`}
            >
              English
            </button>
            <button
              onClick={() => setLanguage("hi")}
              className={`px-2.5 py-1 rounded-md transition-all ${
                language === "hi" ? "bg-blue-600 text-white font-bold" : "text-gray-300 hover:text-white"
              }`}
            >
              हिंदी
            </button>
            <button
              onClick={() => setLanguage("both")}
              className={`px-2.5 py-1 rounded-md transition-all ${
                language === "both" ? "bg-blue-600 text-white font-bold" : "text-gray-300 hover:text-white"
              }`}
            >
              Bilingual
            </button>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
              title="Print document"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={isDownloading}
              className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm disabled:opacity-50"
              title="Download Server PDF"
            >
              <Download className="w-3.5 h-3.5" /> {isDownloading ? "Generating..." : "PDF"}
            </button>
            <button
              onClick={handleWhatsApp}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
              title="Share via WhatsApp"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </button>
            <button
              onClick={() => handleEmail()}
              className="bg-violet-600 hover:bg-violet-700 text-white text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors shadow-sm"
              title="Email invoice"
            >
              <Mail className="w-3.5 h-3.5" /> Email
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-gray-800 transition-colors ml-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Email confirmation toast */}
        {emailStatus && (
          <div className="bg-emerald-600 text-white px-4 py-1.5 text-xs font-semibold text-center animate-fade-in">
            {emailStatus}
          </div>
        )}

        {/* Modal for typing guest email when not on file */}
        {emailModalOpen && (
          <div className="bg-violet-900 text-white px-6 py-3 flex items-center justify-between gap-3 border-b border-violet-800 animate-fade-in">
            <div className="flex-1 max-w-md">
              <label className="text-[11px] font-semibold text-violet-200 block mb-1">
                Enter Guest Email Address:
              </label>
              <input
                type="email"
                value={manualRecipient}
                onChange={(e) => setManualRecipient(e.target.value)}
                placeholder="guest@example.com"
                className="w-full text-xs px-3 py-1.5 rounded bg-violet-950 border border-violet-700 text-white placeholder-violet-400 focus:outline-none focus:ring-1 focus:ring-violet-400"
              />
            </div>
            <div className="flex items-center gap-2 mt-4">
              <button
                type="button"
                disabled={sendingEmail || !manualRecipient}
                onClick={() => handleEmail(manualRecipient)}
                className="bg-white text-violet-900 text-xs px-3 py-1.5 rounded font-bold hover:bg-violet-100 disabled:opacity-50"
              >
                {sendingEmail ? "Dispatching..." : "Send Invoice"}
              </button>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="text-violet-300 text-xs hover:text-white px-2 py-1.5"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Document Render Pane */}
        <div className="flex-1 overflow-auto bg-gray-100 p-4 md:p-6 flex justify-center">
          <div className={`bg-white shadow-xl transition-all duration-200 border border-gray-300 ${
            format === "80mm" ? "w-[340px]" : format === "a5" ? "w-[560px]" : "w-[820px]"
          }`}>
            <iframe
              ref={iframeRef}
              title="Invoice Preview Frame"
              srcDoc={activeHtml}
              className="w-full h-[760px] border-none"
            />
          </div>
        </div>

      </div>
    </div>
  );
};
