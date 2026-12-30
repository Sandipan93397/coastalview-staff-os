import React from "react";
import { formatPaiseToINR, SplitPaymentBreakdown } from "@coastal-view/shared";
import { CheckCircle2, AlertCircle } from "lucide-react";

export interface SplitPaymentDraft {
  cashRs: string;
  upiRs: string;
  cardRs: string;
}

export const EMPTY_SPLIT_DRAFT: SplitPaymentDraft = {
  cashRs: "",
  upiRs: "",
  cardRs: ""
};

export function parseSplitDraftPaise(draft: SplitPaymentDraft): SplitPaymentBreakdown & { cardPaise: number; totalPaise: number; validNumbers: boolean } {
  const toPaise = (raw: string): number => {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) return 0;
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return NaN;
    return Math.round(num * 100);
  };
  const cashPaise = toPaise(draft.cashRs);
  const upiPaise = toPaise(draft.upiRs);
  const cardPaise = toPaise(draft.cardRs);
  const validNumbers = Number.isFinite(cashPaise) && Number.isFinite(upiPaise) && Number.isFinite(cardPaise);
  return {
    cashPaise: Number.isFinite(cashPaise) ? cashPaise : 0,
    upiPaise: Number.isFinite(upiPaise) ? upiPaise : 0,
    cardPaise: Number.isFinite(cardPaise) ? cardPaise : 0,
    totalPaise: validNumbers ? cashPaise + upiPaise + cardPaise : -1,
    validNumbers
  };
}

export function isSplitDraftMatchingDue(draft: SplitPaymentDraft, balanceDuePaise: number): boolean {
  const parsed = parseSplitDraftPaise(draft);
  const target = Math.max(0, Math.round(Number(balanceDuePaise || 0)));
  return parsed.validNumbers && parsed.totalPaise === target;
}

interface SplitPaymentControlProps {
  balanceDuePaise: number;
  value: SplitPaymentDraft;
  onChange: (next: SplitPaymentDraft) => void;
  disabled?: boolean;
  compact?: boolean;
}

function formatPaiseInput(paise: number): string {
  const clamped = Math.max(0, Math.round(paise));
  if (clamped === 0) return "";
  return clamped % 100 === 0 ? String(clamped / 100) : (clamped / 100).toFixed(2);
}

export const SplitPaymentControl: React.FC<SplitPaymentControlProps> = ({
  balanceDuePaise,
  value,
  onChange,
  disabled = false,
  compact = false
}) => {
  const targetPaise = Math.max(0, Math.round(Number(balanceDuePaise || 0)));
  const parsed = parseSplitDraftPaise(value);
  const remainingPaise = parsed.validNumbers ? targetPaise - parsed.totalPaise : targetPaise;
  const isMatched = parsed.validNumbers && remainingPaise === 0;

  const fillRemainingInto = (field: keyof SplitPaymentDraft) => {
    if (!parsed.validNumbers || remainingPaise <= 0) return;
    const currentPaise =
      field === "cashRs" ? parsed.cashPaise : field === "upiRs" ? parsed.upiPaise : parsed.cardPaise;
    onChange({
      ...value,
      [field]: formatPaiseInput(currentPaise + remainingPaise)
    });
  };

  const applyHalfCashHalfUpi = () => {
    if (targetPaise <= 0) return;
    const cashHalf = Math.floor(targetPaise / 2);
    const upiHalf = targetPaise - cashHalf;
    onChange({
      cashRs: formatPaiseInput(cashHalf),
      upiRs: formatPaiseInput(upiHalf),
      cardRs: ""
    });
  };

  return (
    <div
      className={`rounded-xl border border-emerald-300 bg-emerald-50/60 ${
        compact ? "p-2.5 space-y-2" : "p-3 space-y-2.5"
      } text-xs`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-emerald-950">
          Split Payment Breakdown (Balance: {formatPaiseToINR(targetPaise)})
        </span>
        {targetPaise > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={applyHalfCashHalfUpi}
            className="px-2 py-0.5 rounded border border-emerald-300 bg-white hover:bg-emerald-100 text-[10px] font-bold text-emerald-900 cursor-pointer disabled:opacity-50"
          >
            50/50 Cash + UPI
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {(
          [
            { key: "cashRs", label: "Cash (₹)", placeholder: "Cash ₹" },
            { key: "upiRs", label: "UPI (₹)", placeholder: "UPI ₹" },
            { key: "cardRs", label: "Card (₹)", placeholder: "Card ₹" }
          ] as const
        ).map((item) => (
          <div key={item.key} className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-semibold text-emerald-950">{item.label}</label>
              {!disabled && parsed.validNumbers && remainingPaise > 0 && (
                <button
                  type="button"
                  onClick={() => fillRemainingInto(item.key)}
                  className="text-[10px] font-bold text-[#14307a] hover:underline cursor-pointer"
                >
                  Fill rest
                </button>
              )}
            </div>
            <input
              type="number"
              min="0"
              step="0.01"
              disabled={disabled}
              value={value[item.key]}
              onChange={(e) => onChange({ ...value, [item.key]: e.target.value })}
              placeholder={item.placeholder}
              className="w-full px-2.5 py-1.5 border border-emerald-300 rounded-lg bg-white text-xs font-mono font-semibold focus:outline-hidden focus:ring-1 focus:ring-emerald-600 disabled:bg-slate-100"
            />
          </div>
        ))}
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${
          !parsed.validNumbers || remainingPaise < 0
            ? "bg-red-100 text-red-900 border border-red-200"
            : isMatched
            ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
            : "bg-amber-100 text-amber-900 border border-amber-200"
        }`}
      >
        <span className="flex items-center gap-1.5">
          {isMatched ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              Split total matches balance due ({formatPaiseToINR(targetPaise)})
            </>
          ) : !parsed.validNumbers ? (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
              Enter valid non-negative rupee amounts
            </>
          ) : remainingPaise > 0 ? (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              Remaining to allocate: {formatPaiseToINR(remainingPaise)}
            </>
          ) : (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
              Exceeds balance due by {formatPaiseToINR(Math.abs(remainingPaise))}
            </>
          )}
        </span>
        {parsed.validNumbers && (
          <span className="font-mono">Entered: {formatPaiseToINR(parsed.totalPaise)}</span>
        )}
      </div>
    </div>
  );
};
