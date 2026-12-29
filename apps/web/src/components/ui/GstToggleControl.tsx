import React, { useEffect, useRef } from "react";
import { GstRateMode, ACCOMMODATION_GST_THRESHOLD_PAISE } from "@coastal-view/shared";

interface GstToggleControlProps {
  value: GstRateMode;
  onChange: (nextMode: GstRateMode) => void;
  perNightPaise?: number;
  label?: string;
  compact?: boolean;
  disabled?: boolean;
}

export const GstToggleControl: React.FC<GstToggleControlProps> = ({
  value,
  onChange,
  perNightPaise,
  label = "GST Tax Option",
  compact = false,
  disabled = false
}) => {
  const isWithoutGst = value === "0";
  const lastWithGstRef = useRef<GstRateMode>(value !== "0" ? value : "auto");

  useEffect(() => {
    if (value !== "0") {
      lastWithGstRef.current = value;
    }
  }, [value]);

  const autoLabel =
    typeof perNightPaise === "number" && perNightPaise > 0
      ? `Auto (${perNightPaise > ACCOMMODATION_GST_THRESHOLD_PAISE ? "18%" : "5%"})`
      : "Auto (<=₹7,000: 5% | >₹7,000: 18%)";

  return (
    <div
      className={`rounded-xl border ${
        isWithoutGst
          ? "bg-amber-50/80 border-amber-300"
          : "bg-blue-50/60 border-blue-200"
      } ${compact ? "p-2.5 space-y-2" : "p-3 space-y-2.5"} text-xs`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-bold text-[#14307a]">{label}</span>

        <div className="inline-flex rounded-lg border border-neutral-300 bg-white p-0.5 shadow-2xs">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(lastWithGstRef.current || "auto")}
            className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
              !isWithoutGst
                ? "bg-[#14307a] text-white shadow-xs"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            With GST
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange("0")}
            className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer disabled:opacity-50 ${
              isWithoutGst
                ? "bg-amber-600 text-white shadow-xs"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            Without GST
          </button>
        </div>
      </div>

      {!isWithoutGst ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-600">
            GST Slab Rule:
          </span>
          <select
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value as GstRateMode)}
            className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white text-[11px] font-semibold text-[#14307a] max-w-full"
          >
            <option value="auto">{autoLabel}</option>
            <option value="5">5% GST (2.5% CGST + 2.5% SGST)</option>
            <option value="12">12% GST (6% CGST + 6% SGST)</option>
            <option value="18">18% GST (9% CGST + 9% SGST)</option>
          </select>
        </div>
      ) : (
        <div className="text-[11px] font-semibold text-amber-900">
          0% Exempt — Bill &amp; final invoice will be generated <b>Without GST (₹0.00 tax)</b>.
        </div>
      )}
    </div>
  );
};
