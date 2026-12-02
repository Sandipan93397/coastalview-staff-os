import React from "react";
import { GuestOrderDTO, formatPaiseToINR } from "@coastal-view/shared";
import { Phone, RotateCcw, Star, Clock, CheckCircle2, PauseCircle, XCircle } from "lucide-react";
import { GuestCopy } from "./guestPortalCopy";

interface Props {
  order: GuestOrderDTO;
  copy: GuestCopy;
  receptionPhone: string;
  onReorder: (order: GuestOrderDTO) => void;
  onRate: (order: GuestOrderDTO) => void;
}

const ACTIVE_STEP_ORDER = [
  "received",
  "confirmed",
  "waiter_assigned",
  "preparing",
  "ready",
  "on_the_way",
  "delivered"
] as const;

function resolveStepIndex(order: GuestOrderDTO): number {
  const s = (order.status || "").toLowerCase();
  if (s === "delivered") return 6;
  if (s === "on_the_way" || s === "picked_up" || s === "dispatched") return 5;
  if (s === "ready") return 4;
  if (s === "preparing" || s === "cooking") return 3;
  if (order.assignedWaiterName || s === "waiter_assigned" || s === "accepted") return 2;
  if (s === "confirmed" || s === "placed" || order.approvalStatus === "approved") return 1;
  return 0;
}

export const OrderTrackerCard: React.FC<Props> = ({
  order,
  copy,
  receptionPhone,
  onReorder,
  onRate
}) => {
  const statusLower = (order.status || "").toLowerCase();
  const isCancelled = statusLower === "cancelled" || statusLower === "rejected";
  const isOnHold = statusLower === "on_hold";
  const isDelivered = statusLower === "delivered";
  const currentStepIdx = resolveStepIndex(order);

  const steps = [
    { key: "received", label: copy.steps.received },
    ...(isOnHold ? [{ key: "on_hold", label: copy.steps.onHold }] : []),
    { key: "confirmed", label: copy.steps.confirmed },
    { key: "waiter_assigned", label: copy.steps.waiterAssigned },
    { key: "preparing", label: copy.steps.preparing },
    { key: "ready", label: copy.steps.ready },
    { key: "on_the_way", label: copy.steps.onTheWay },
    { key: "delivered", label: copy.steps.delivered }
  ];

  const createdTime = new Date(order.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
  const updatedTime = new Date(order.updatedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  return (
    <article
      className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-4 space-y-4 transition-all duration-150 motion-reduce:transition-none"
      data-testid={`order-tracker-card-${order.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#122B4A] text-base">{order.orderNumber}</span>
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-[#F5EFE4] text-[#0E5A68]">
              Room {order.roomNumber}
            </span>
            {!isCancelled && !isDelivered && order.etaMinutes ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E]">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {copy.etaLabel(order.etaMinutes)}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-[#4B5E73] mt-1">
            {createdTime} · <span className="tabular-nums font-semibold text-[#122B4A]">{formatPaiseToINR(order.totalPaise)}</span>
          </p>
          {order.assignedWaiterName ? (
            <p className="text-xs font-medium text-[#0E5A68] mt-0.5">
              {copy.waiterLabel(order.assignedWaiterName)}
            </p>
          ) : null}
        </div>

        <a
          href={`tel:${receptionPhone.replace(/\s+/g, "")}`}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border border-[#D4C7B2] bg-[#FAF6EE] text-[#122B4A] text-xs font-semibold hover:bg-[#F1E8D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] shrink-0"
        >
          <Phone className="w-3.5 h-3.5 text-[#0E5A68]" aria-hidden="true" />
          <span>{copy.callReception}</span>
        </a>
      </div>

      {/* Hold or Cancel calm guest message */}
      {isOnHold && order.holdReason ? (
        <div className="rounded-xl bg-[#FEF3C7] border border-[#F59E0B]/40 p-3 flex items-start gap-2 text-xs text-[#78350F]">
          <PauseCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>{copy.holdPrefix}</strong> {order.holdReason}
          </span>
        </div>
      ) : null}

      {isCancelled ? (
        <div className="rounded-xl bg-[#FEE2E2] border border-[#EF4444]/30 p-3 flex items-start gap-2 text-xs text-[#7F1D1D]">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            <strong>{copy.steps.cancelled}:</strong>{" "}
            {order.cancelTellGuest || order.rejectionReason || copy.cancelPrefix}
          </span>
        </div>
      ) : (
        /* Vertical Stepper */
        <ol className="relative space-y-2.5 pl-1" aria-label="Order progress">
          {steps.map((step, idx) => {
            const activeIdxMatch =
              step.key === "on_hold"
                ? true
                : ACTIVE_STEP_ORDER.indexOf(step.key as any) <= currentStepIdx;
            const isCurrent =
              (isOnHold && step.key === "on_hold") ||
              (!isOnHold && ACTIVE_STEP_ORDER.indexOf(step.key as any) === currentStepIdx);

            return (
              <li key={step.key} className="flex items-center gap-3 text-sm">
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-bold border ${
                    step.key === "on_hold"
                      ? "bg-[#FEF3C7] border-[#D97706] text-[#92400E]"
                      : activeIdxMatch
                        ? "bg-[#0E5A68] border-[#0E5A68] text-white"
                        : "bg-[#FAF6EE] border-[#D4C7B2] text-[#64748B]"
                  }`}
                >
                  {activeIdxMatch && step.key !== "on_hold" ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    idx + 1
                  )}
                </span>
                <div className="flex-1 flex items-center justify-between gap-2 min-w-0">
                  <span
                    className={`truncate ${
                      isCurrent
                        ? "font-bold text-[#122B4A]"
                        : activeIdxMatch
                          ? "font-medium text-[#122B4A]"
                          : "text-[#64748B]"
                    }`}
                  >
                    {step.label}
                  </span>
                  {isCurrent ? (
                    <span className="text-[11px] font-medium text-[#0E5A68] tabular-nums shrink-0">
                      {updatedTime}
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {/* Items summary */}
      <ul className="border-t border-[#EFE7D8] pt-3 space-y-1 text-xs text-[#334155]">
        {order.items.map((it, i) => (
          <li key={i} className="flex justify-between gap-2">
            <span className="truncate">
              {it.quantity}× {it.name}
            </span>
            <span className="tabular-nums font-medium shrink-0">
              {formatPaiseToINR(it.totalPaise)}
            </span>
          </li>
        ))}
      </ul>

      {/* Actions: Re-order & Rate */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => onReorder(order)}
          className="inline-flex items-center gap-1.5 min-h-[48px] px-4 rounded-xl bg-[#FAF6EE] border border-[#D4C7B2] text-[#122B4A] text-sm font-semibold hover:bg-[#EFE7D8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E5A68] transition-colors duration-150"
        >
          <RotateCcw className="w-4 h-4 text-[#0E5A68]" aria-hidden="true" />
          <span>{copy.reorderBtn}</span>
        </button>

        {isDelivered && !order.guestRating ? (
          <button
            type="button"
            onClick={() => onRate(order)}
            className="inline-flex items-center gap-1.5 min-h-[48px] px-4 rounded-xl bg-[#D95D14] text-white text-sm font-semibold hover:bg-[#C04E0E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#122B4A] transition-colors duration-150"
          >
            <Star className="w-4 h-4" aria-hidden="true" />
            <span>{copy.rateOrderBtn}</span>
          </button>
        ) : order.guestRating ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#92400E] bg-[#FEF3C7] px-3 py-2 rounded-xl">
            <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            {copy.ratedLabel(order.guestRating)}
          </span>
        ) : null}
      </div>
    </article>
  );
};
