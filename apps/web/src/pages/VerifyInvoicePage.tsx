import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, FileText, ShieldCheck, AlertCircle, Loader2 } from "lucide-react";
import { DEFAULT_GOOGLE_REVIEW_URL, formatPaiseToINR } from "@coastal-view/shared";

interface PublicVerifyPayload {
  verified: boolean;
  isProforma?: boolean;
  documentTitle?: string;
  hotelName?: string;
  invoiceNumber: string;
  invoiceDate?: string;
  checkInDate?: string;
  checkOutDate?: string;
  nights?: number;
  roomsLabel?: string;
  grandTotalPaise: number;
  advancePaidPaise?: number;
  totalReceiptPaise: number;
  hash?: string;
}

export const VerifyInvoicePage: React.FC = () => {
  const params = useParams();
  const rawNumber = String(params["*"] || params.invoiceNumber || "").trim();
  const [data, setData] = useState<PublicVerifyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!rawNumber) {
        setError("Missing invoice reference.");
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/v1/public/verify-invoice/${encodeURIComponent(rawNumber)}`);
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.verified) {
          setError(json.error || "Invoice or Proforma estimate not found.");
        } else {
          setData(json);
        }
      } catch {
        if (active) setError("Could not reach verification server.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [rawNumber]);

  return (
    <div className="min-h-screen bg-[#f6f4ef] flex items-center justify-center p-4 font-sans text-neutral-800">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-lg border border-[#e1d8c6] overflow-hidden">
        <div className="bg-[#004767] text-white px-6 py-5">
          <div className="text-[11px] uppercase tracking-widest text-white/75 font-semibold">
            Digital Document Verification
          </div>
          <h1 className="text-lg font-extrabold mt-0.5">
            {data?.hotelName || "Hotel Coastal View Manage by Ani's"}
          </h1>
          <p className="text-xs text-white/80 mt-0.5">
            PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455
          </p>
        </div>

        <div className="p-6 space-y-4">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-2 text-xs text-neutral-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#004767]" />
              <span>Verifying document record...</span>
            </div>
          ) : error || !data ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2.5 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Verification Unavailable</div>
                <div className="mt-0.5">{error || "Document not found."}</div>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`p-3.5 rounded-xl border flex items-center gap-3 ${
                  data.isProforma
                    ? "bg-amber-50 border-amber-200 text-amber-900"
                    : "bg-emerald-50 border-emerald-200 text-emerald-900"
                }`}
              >
                {data.isProforma ? (
                  <FileText className="w-5 h-5 text-amber-700 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                )}
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wide">
                    {data.documentTitle || (data.isProforma ? "PROFORMA ESTIMATE" : "VERIFIED OFFICIAL INVOICE")}
                  </div>
                  <div className="text-[11px] opacity-85">
                    {data.isProforma
                      ? "Booking estimate / pre-checkout statement"
                      : "Authenticated digital bill record (privacy-safe verification)"}
                  </div>
                </div>
              </div>

              <div className="bg-[#f8fafc] border border-neutral-200 rounded-xl p-4 space-y-2.5 text-xs">
                <div className="flex justify-between gap-3">
                  <span className="text-neutral-500">Reference Number</span>
                  <span className="font-mono font-bold text-neutral-900">{data.invoiceNumber}</span>
                </div>
                {data.invoiceDate && (
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500">Document Date</span>
                    <span className="font-semibold">{data.invoiceDate}</span>
                  </div>
                )}
                {data.roomsLabel && (
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500">Accommodation</span>
                    <span className="font-semibold">{data.roomsLabel}</span>
                  </div>
                )}
                {(data.checkInDate || data.checkOutDate) && (
                  <div className="flex justify-between gap-3">
                    <span className="text-neutral-500">Stay Period</span>
                    <span className="font-semibold">
                      {data.checkInDate} → {data.checkOutDate}{data.nights ? ` (${data.nights}N)` : ""}
                    </span>
                  </div>
                )}
                <div className="border-t border-neutral-200 pt-2.5 flex justify-between gap-3 text-sm font-bold text-[#004767]">
                  <span>Total Bill Amount</span>
                  <span>{formatPaiseToINR(data.grandTotalPaise)}</span>
                </div>
                {Number(data.advancePaidPaise || 0) > 0 && (
                  <div className="flex justify-between gap-3 text-emerald-700 font-semibold">
                    <span>Advance Paid</span>
                    <span>- {formatPaiseToINR(Number(data.advancePaidPaise || 0))}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3 font-bold text-neutral-900">
                  <span>{data.isProforma ? "Estimated Balance" : "Receipt Amount"}</span>
                  <span>{formatPaiseToINR(data.totalReceiptPaise)}</span>
                </div>
              </div>

              {data.hash && (
                <div className="p-2.5 rounded-lg bg-neutral-100 border border-neutral-200 text-[10px] text-neutral-600 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-mono break-all">SHA-256: {data.hash}</span>
                </div>
              )}

              <div className="pt-1 text-center">
                <a
                  href={DEFAULT_GOOGLE_REVIEW_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block px-4 py-2 rounded-lg bg-[#004767] hover:bg-[#003650] text-white text-xs font-bold transition-colors"
                >
                  ⭐ Rate Your Stay on Google
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
