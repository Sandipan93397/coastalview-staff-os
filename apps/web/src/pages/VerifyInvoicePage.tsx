import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import {
  DEFAULT_GOOGLE_REVIEW_URL,
  PrintFormat,
  PrintInvoiceData,
  PrintLanguage,
  renderInvoice80mmHtml,
  renderInvoiceA4Html,
  renderInvoiceA5Html
} from "@coastal-view/shared";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  Lock,
  Printer,
  ShieldCheck,
  Smartphone,
  Star,
  Unlock
} from "lucide-react";

interface PublicVerifyPayload {
  verified: boolean;
  isProforma?: boolean;
  fullInvoiceAccess?: boolean;
  documentTitle?: string;
  hotelName?: string;
  invoiceNumber: string;
  invoiceDate?: string;
  checkInDate?: string;
  checkOutDate?: string;
  nights?: number;
  roomsLabel?: string;
  paymentMode?: string;
  grandTotalPaise: number;
  advancePaidPaise?: number;
  totalReceiptPaise: number;
  hash?: string;
  printData?: PrintInvoiceData;
}

const fmtInr = (paise: number | undefined) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

export function VerifyInvoicePage() {
  const params = useParams();
  const location = useLocation();
  const rawParam = params["*"] || params.invoiceNumber || "";
  const rawNumber = useMemo(() => {
    try {
      return decodeURIComponent(rawParam).trim();
    } catch {
      return rawParam.trim();
    }
  }, [rawParam]);
  const token = useMemo(() => new URLSearchParams(location.search).get("t")?.trim() || "", [location.search]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PublicVerifyPayload | null>(null);
  const [format, setFormat] = useState<PrintFormat>("a4");
  const [language, setLanguage] = useState<PrintLanguage>("en");
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [frameHeight, setFrameHeight] = useState<number>(820);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!rawNumber) {
        setError("Invoice reference number is missing.");
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const qs = token ? `?t=${encodeURIComponent(token)}` : "";
        const res = await fetch(`/api/v1/public/verify-invoice/${encodeURIComponent(rawNumber)}${qs}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Invoice record not found");
        if (active) setData(json);
      } catch (err: any) {
        if (active) setError(err?.message || "Unable to verify invoice");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [rawNumber, token]);

  const activeHtml = useMemo(() => {
    if (!data?.printData) return "";
    const hydrated: PrintInvoiceData = {
      ...data.printData,
      language
    };
    if (format === "a5") return renderInvoiceA5Html(hydrated);
    if (format === "80mm") return renderInvoice80mmHtml(hydrated);
    return renderInvoiceA4Html(hydrated);
  }, [data?.printData, format, language]);

  const handlePrint = () => {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.focus();
      iframeRef.current.contentWindow.print();
    } else {
      window.print();
    }
  };

  const handleDownloadPdf = async () => {
    if (!data || !token || !data.fullInvoiceAccess) return;
    setDownloadError(null);
    setDownloadingPdf(true);
    try {
      const url = `/api/v1/public/verify-invoice/pdf?ref=${encodeURIComponent(data.invoiceNumber)}&t=${encodeURIComponent(
        token
      )}&format=${encodeURIComponent(format)}&lang=${encodeURIComponent(language)}`;
      const res = await fetch(url);
      if (!res.ok) {
        let msg = "Unable to download official PDF.";
        try {
          const errJson = await res.json();
          if (errJson?.error) msg = errJson.error;
        } catch {
          // ignore parse error
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const objUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `${data.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}_${format}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(objUrl);
      document.body.removeChild(a);
    } catch (err: any) {
      setDownloadError(err?.message || "Failed to download PDF");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleIframeLoad = () => {
    try {
      const doc = iframeRef.current?.contentDocument;
      if (doc) {
        const h = Math.max(doc.documentElement.scrollHeight || 0, doc.body?.scrollHeight || 0);
        if (h > 300) {
          setFrameHeight(Math.min(h + 32, 2200));
        }
      }
    } catch {
      // ignore sizing fallback
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f3ec] py-6 px-3 sm:px-6 text-[#1a2232]">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Top Header Card */}
        <div className="bg-white rounded-2xl shadow-lg border border-[#d9d5c8] overflow-hidden">
          <div className="bg-[#004767] text-white px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="text-[11px] uppercase tracking-[0.18em] text-[#a5d8ea] font-semibold">
                Official Digital Invoice & Verification Portal
              </div>
              <h1 className="text-lg sm:text-xl font-bold mt-0.5">
                {data?.hotelName || "Hotel Coastal View Manage by Ani's"}
              </h1>
              <p className="text-xs text-[#d6edf5] mt-0.5">
                PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455 · Ph: 78120 27551, +91 96205 36361
              </p>
            </div>
            {data && !loading && !error && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-100 border border-emerald-300/40">
                  {data.isProforma ? <FileCheck2 size={14} /> : <CheckCircle2 size={14} />}
                  {data.isProforma ? "Proforma Estimate Verified" : "Authentic GST Invoice"}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                    data.fullInvoiceAccess
                      ? "bg-amber-400/20 text-amber-100 border-amber-300/40"
                      : "bg-white/10 text-slate-100 border-white/25"
                  }`}
                >
                  {data.fullInvoiceAccess ? <Unlock size={12} /> : <Lock size={12} />}
                  {data.fullInvoiceAccess ? "Full Guest Copy Unlocked" : "Privacy-Safe Public View"}
                </span>
              </div>
            )}
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-[#6b7468]">
              Loading official invoice document...
            </div>
          ) : error || !data ? (
            <div className="p-6 flex items-start gap-3 bg-rose-50 text-rose-800 border-t border-rose-200">
              <AlertCircle size={20} className="shrink-0 mt-0.5" />
              <div className="text-sm">
                <div className="font-bold">Record Not Verified</div>
                <div className="mt-0.5">{error || "Could not locate matching invoice record."}</div>
              </div>
            </div>
          ) : (
            <>
              {/* Format, Language, Print & PDF Toolbar */}
              <div className="bg-slate-900 text-white px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 print:hidden">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Format Switcher */}
                  <div className="flex items-center bg-slate-800 p-1 rounded-lg border border-slate-700">
                    <button
                      type="button"
                      onClick={() => setFormat("80mm")}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition flex items-center gap-1 ${
                        format === "80mm" ? "bg-teal-600 text-white shadow-sm" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      <Smartphone size={13} /> 80mm POS
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormat("a5")}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition flex items-center gap-1 ${
                        format === "a5" ? "bg-teal-600 text-white shadow-sm" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      <FileText size={13} /> A5 Half
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormat("a4")}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition flex items-center gap-1 ${
                        format === "a4" ? "bg-teal-600 text-white shadow-sm" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      <FileText size={13} /> A4 Full
                    </button>
                  </div>

                  {/* Language Switcher */}
                  <div className="flex items-center bg-slate-800 p-1 rounded-lg border border-slate-700 text-xs">
                    <button
                      type="button"
                      onClick={() => setLanguage("en")}
                      className={`px-2.5 py-1 rounded-md font-semibold transition ${
                        language === "en" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      onClick={() => setLanguage("hi")}
                      className={`px-2.5 py-1 rounded-md font-semibold transition ${
                        language === "hi" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      हिंदी
                    </button>
                    <button
                      type="button"
                      onClick={() => setLanguage("both")}
                      className={`px-2.5 py-1 rounded-md font-semibold transition ${
                        language === "both" ? "bg-blue-600 text-white" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      Bilingual
                    </button>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {activeHtml && (
                    <button
                      type="button"
                      onClick={handlePrint}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                    >
                      <Printer size={14} /> Print Original Invoice
                    </button>
                  )}
                  {data.fullInvoiceAccess && token && (
                    <button
                      type="button"
                      disabled={downloadingPdf}
                      onClick={handleDownloadPdf}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition disabled:opacity-60"
                    >
                      <Download size={14} /> {downloadingPdf ? "Preparing PDF..." : "Download Official PDF"}
                    </button>
                  )}
                  <a
                    href={DEFAULT_GOOGLE_REVIEW_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                  >
                    <Star size={14} className="fill-slate-950" /> Rate Stay on Google
                  </a>
                </div>
              </div>

              {downloadError && (
                <div className="px-5 py-2.5 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs font-semibold">
                  {downloadError}
                </div>
              )}

              {!data.fullInvoiceAccess && (
                <div className="px-5 py-2.5 bg-sky-50 border-b border-sky-200 text-sky-900 text-xs flex items-center gap-2">
                  <Lock size={14} className="shrink-0 text-sky-700" />
                  <span>
                    Showing verified original bill breakdown with guest name/mobile masked for privacy. Use the link shared on your WhatsApp to unlock full guest details and official PDF download.
                  </span>
                </div>
              )}

              {/* Original Invoice Document Render Area */}
              {activeHtml ? (
                <div className="bg-[#e8e6df] p-3 sm:p-6 overflow-x-auto">
                  <div
                    className={`bg-white shadow-xl border border-slate-300 mx-auto transition-all duration-200 ${
                      format === "80mm" ? "w-[340px]" : format === "a5" ? "w-[560px]" : "w-[820px]"
                    }`}
                  >
                    <iframe
                      ref={iframeRef}
                      title={`Original Invoice ${data.invoiceNumber}`}
                      srcDoc={activeHtml}
                      onLoad={handleIframeLoad}
                      style={{ height: `${frameHeight}px` }}
                      className="w-full border-none block bg-white"
                    />
                  </div>
                </div>
              ) : (
                <div className="p-6 space-y-4">
                  <div className="bg-[#fafaf7] border border-[#e3dfd4] rounded-xl p-4 space-y-2.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-[#6b7468]">Reference Number</span>
                      <span className="font-bold font-mono">{data.invoiceNumber}</span>
                    </div>
                    {data.invoiceDate && (
                      <div className="flex justify-between">
                        <span className="text-[#6b7468]">Document Date</span>
                        <span className="font-semibold">{data.invoiceDate}</span>
                      </div>
                    )}
                    {data.roomsLabel && (
                      <div className="flex justify-between">
                        <span className="text-[#6b7468]">Accommodation</span>
                        <span className="font-semibold">{data.roomsLabel}</span>
                      </div>
                    )}
                    {data.checkInDate && data.checkOutDate && (
                      <div className="flex justify-between">
                        <span className="text-[#6b7468]">Stay Period</span>
                        <span className="font-semibold">
                          {data.checkInDate} → {data.checkOutDate} ({data.nights || 1}N)
                        </span>
                      </div>
                    )}
                    <div className="border-t border-[#e3dfd4] pt-2.5 flex justify-between text-base">
                      <span className="font-bold text-[#004767]">Total Bill Amount</span>
                      <span className="font-black text-[#004767]">{fmtInr(data.grandTotalPaise)}</span>
                    </div>
                    {Number(data.advancePaidPaise || 0) > 0 && (
                      <div className="flex justify-between text-xs text-emerald-700 font-semibold">
                        <span>Advance Paid</span>
                        <span>- {fmtInr(data.advancePaidPaise)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-bold">
                      <span>{data.isProforma ? "Estimated Balance Payable" : "Receipt Amount"}</span>
                      <span>{fmtInr(data.totalReceiptPaise)}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom Verification Summary & SHA-256 Digest */}
              <div className="px-5 sm:px-6 py-4 bg-[#faf9f5] border-t border-[#e3dfd4] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-[#4b5563]">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>
                    <strong className="text-[#004767]">Ref:</strong>{" "}
                    <span className="font-mono font-semibold">{data.invoiceNumber}</span>
                  </span>
                  {data.invoiceDate && (
                    <span>
                      <strong className="text-[#004767]">Date:</strong> {data.invoiceDate}
                    </span>
                  )}
                  {data.paymentMode && (
                    <span>
                      <strong className="text-[#004767]">Payment:</strong> {data.paymentMode}
                    </span>
                  )}
                  <span>
                    <strong className="text-[#004767]">Total:</strong> {fmtInr(data.grandTotalPaise)}
                  </span>
                </div>
                {data.hash && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-[#e3dfd4] font-mono text-[10px] break-all">
                    <ShieldCheck size={13} className="shrink-0 text-emerald-600" />
                    <span>SHA-256: {data.hash}</span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default VerifyInvoicePage;
