import React, { useEffect, useState } from "react";
import { Card } from "../ui/Card";
import { Download } from "lucide-react";

interface Props {
  fromDate: string;
  toDate: string;
  onLocked?: () => void;
}

const fmtINR = (paise: number) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const TaxTreatmentReportPanel: React.FC<Props> = ({ fromDate, toDate, onLocked }) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reports/tax-treatment-summary?fromDate=${fromDate}&toDate=${toDate}`);
      if (res.status === 423) {
        setData(null);
        onLocked?.();
        return;
      }
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [fromDate, toDate]);

  return (
    <Card className="p-4 space-y-3 border-[#e1d8c6]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-[#14307a]">
            Accountant Tax-Treatment Breakdown & Reconciliation
          </h3>
          <p className="text-[11px] text-slate-600">
            Reconciles all Hotel GST Invoices + Standalone Restaurant Bills by Tax Treatment & Rate (Exempt / Nil-Rated / Non-GST separated).
          </p>
        </div>
        <a
          href={`/api/v1/reports/tax-treatment-summary/export-csv?fromDate=${fromDate}&toDate=${toDate}`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14307a] text-white text-xs font-bold"
        >
          <Download size={13} /> Export Tax-Treatment CSV
        </a>
      </div>

      {loading || !data ? (
        <div className="text-xs text-slate-500">Loading treatment breakdown...</div>
      ) : (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="p-2.5 rounded-xl bg-slate-50 border">
              <div className="text-[10px] text-slate-500 font-bold uppercase">Documents</div>
              <div className="font-extrabold text-sm">{data.documentsCount}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 border">
              <div className="text-[10px] text-slate-500 font-bold uppercase">Total Value</div>
              <div className="font-extrabold text-sm">{fmtINR(data.totalDocumentValuePaise)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-[10px] text-emerald-700 font-bold uppercase">Exempt Value</div>
              <div className="font-extrabold text-sm text-emerald-900">{fmtINR(data.exemptValuePaise)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
              <div className="text-[10px] text-amber-700 font-bold uppercase">Nil-Rated (0%)</div>
              <div className="font-extrabold text-sm text-amber-900">{fmtINR(data.nilRatedValuePaise)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-100 border">
              <div className="text-[10px] text-slate-600 font-bold uppercase">Non-GST Pass-Through</div>
              <div className="font-extrabold text-sm">{fmtINR(data.nonGstValuePaise)}</div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#14307a] text-white">
                  <th className="p-2">Tax Treatment</th>
                  <th className="p-2 text-right">Taxable Value</th>
                  <th className="p-2 text-right">CGST</th>
                  <th className="p-2 text-right">SGST</th>
                  <th className="p-2 text-right">IGST</th>
                  <th className="p-2 text-right">Total Tax</th>
                </tr>
              </thead>
              <tbody>
                {(data.byTreatment || []).map((t: any) => (
                  <tr key={t.treatment} className="border-b">
                    <td className="p-2 font-bold">{t.treatment}</td>
                    <td className="p-2 text-right font-mono">{fmtINR(t.taxablePaise)}</td>
                    <td className="p-2 text-right font-mono">{fmtINR(t.cgstPaise)}</td>
                    <td className="p-2 text-right font-mono">{fmtINR(t.sgstPaise)}</td>
                    <td className="p-2 text-right font-mono">{fmtINR(t.igstPaise)}</td>
                    <td className="p-2 text-right font-mono font-bold">{fmtINR(t.totalTaxPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {Array.isArray(data.taxSettingsChanges) && data.taxSettingsChanges.length > 0 && (
            <div className="pt-2 border-t">
              <div className="font-bold text-[#14307a] mb-1">Recent Tax Settings & Treatment Audit Changes</div>
              <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] text-slate-600">
                {data.taxSettingsChanges.slice(0, 10).map((c: any) => (
                  <div key={c.id} className="flex justify-between border-b pb-0.5">
                    <span>
                      <strong>{c.action}</strong> — {c.reason || "No reason"}
                    </span>
                    <span>{String(c.created_at || "").slice(0, 16)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
};
