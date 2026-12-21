import React, { useState } from "react";
import { formatPaiseToINR, formatTableLabel } from "@coastal-view/shared";
import { X, CheckSquare, Square, AlertTriangle, Split, DollarSign, ShieldAlert, Send } from "lucide-react";

interface ChecklistModalProps {
  order: any;
  checklist: string[];
  dark: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const RoomDeliveryChecklistModal: React.FC<ChecklistModalProps> = ({
  order,
  checklist,
  dark,
  onClose,
  onConfirm
}) => {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const cardBg = dark ? "bg-slate-800 text-slate-100 border-slate-700" : "bg-white text-[#122B4A] border-[#E6DCCB]";

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
      <div role="dialog" aria-modal="true" aria-label="Room Delivery Checklist" className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold">Room {order.roomNumber} · Checklist</h2>
            <p className="text-xs opacity-75">{order.orderNumber} · Charged to room bill</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="space-y-2">
          {checklist.map(item => {
            const isOn = Boolean(checked[item]);
            return (
              <button
                key={item}
                type="button"
                onClick={() => setChecked(p => ({ ...p, [item]: !p[item] }))}
                className={`w-full min-h-[48px] px-3.5 rounded-xl border flex items-center gap-3 text-left font-semibold text-sm ${
                  isOn ? "border-[#0E5A68] bg-[#0E5A68]/10" : "border-current/20"
                }`}
              >
                {isOn ? <CheckSquare className="w-5 h-5 text-[#0E5A68]" /> : <Square className="w-5 h-5 opacity-50" />}
                <span>{item}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onConfirm}
          className="w-full min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm"
        >
          Confirm Delivered
        </button>
      </div>
    </div>
  );
};

interface TableActionSheetProps {
  table: any;
  allTables: any[];
  activeOrder: any;
  canTakePayments: boolean;
  dark: boolean;
  onClose: () => void;
  onNewOrder: (tableNumber: string) => void;
  onRequestBill: (tableNumber: string) => void;
  onMarkCleaned: (tableNumber: string) => void;
  onMoveTable: (from: string, to: string) => void;
  onMergeTable: (src: string, dst: string) => void;
  onReserveTable: (tableNumber: string, guestLabel: string, time: string) => void;
  onSplitBill: (orderId: string, mode: "equal" | "seat" | "item", parts?: number) => Promise<any>;
  onRecordTip: (orderId: string, amountPaise: number) => void;
  onCollectPayment: (orderId: string, mode: string) => void;
  onRequestDiscountVoid: (orderId: string, type: "void" | "discount", reason: string) => void;
}

export const TableActionSheet: React.FC<TableActionSheetProps> = ({
  table,
  allTables,
  activeOrder,
  canTakePayments,
  dark,
  onClose,
  onNewOrder,
  onRequestBill,
  onMarkCleaned,
  onMoveTable,
  onMergeTable,
  onReserveTable,
  onSplitBill,
  onRecordTip,
  onCollectPayment,
  onRequestDiscountVoid
}) => {
  const [subMode, setSubMode] = useState<"menu" | "move" | "merge" | "reserve" | "split" | "tip" | "void">("menu");
  const [targetTbl, setTargetTbl] = useState("");
  const [resName, setResName] = useState("");
  const [resTime, setResTime] = useState("20:00");
  const [splitParts, setSplitParts] = useState(2);
  const [splitResult, setSplitResult] = useState<any[] | null>(null);
  const [tipRupees, setTipRupees] = useState("");
  const [voidReason, setVoidReason] = useState("");

  const cardBg = dark ? "bg-slate-800 text-slate-100 border-slate-700" : "bg-white text-[#122B4A] border-[#E6DCCB]";
  const freeTables = allTables.filter(t => t.tableNumber !== table.tableNumber && t.status === "free");
  const busyTables = allTables.filter(t => t.tableNumber !== table.tableNumber && t.currentOrderId);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
      <div role="dialog" aria-modal="true" aria-label={formatTableLabel(table.tableNumber)} className={`w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-extrabold">{formatTableLabel(table.tableNumber)} · {table.section}</h2>
            <p className="text-xs opacity-75">
              {table.currentOrderNumber ? `${table.currentOrderNumber} · ${formatPaiseToINR(table.totalPaise || 0)}` : `${table.capacity} seats · ${table.displayStatus}`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl">
            <X className="w-5 h-5" />
          </button>
        </div>

        {subMode === "menu" ? (
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={() => onNewOrder(table.tableNumber)} className="min-h-[48px] px-3 rounded-xl bg-[#D95D14] text-white font-bold text-sm col-span-2">
              + Add Items / New Order
            </button>
            {activeOrder ? (
              <>
                <button type="button" onClick={() => onRequestBill(table.tableNumber)} className="min-h-[48px] px-3 rounded-xl bg-[#0E5A68] text-white font-bold text-sm">
                  Request Bill
                </button>
                <button type="button" onClick={() => setSubMode("split")} className="min-h-[48px] px-3 rounded-xl border border-current/25 font-bold text-sm flex items-center justify-center gap-1.5">
                  <Split className="w-4 h-4" /> Split Bill
                </button>
                <button type="button" onClick={() => setSubMode("move")} className="min-h-[48px] px-3 rounded-xl border border-current/25 font-bold text-sm">
                  Move Table
                </button>
                <button type="button" onClick={() => setSubMode("merge")} className="min-h-[48px] px-3 rounded-xl border border-current/25 font-bold text-sm">
                  Merge Table
                </button>
                <button type="button" onClick={() => setSubMode("tip")} className="min-h-[48px] px-3 rounded-xl border border-current/25 font-bold text-sm flex items-center justify-center gap-1.5">
                  <DollarSign className="w-4 h-4" /> Record Tip
                </button>
                <button type="button" onClick={() => setSubMode("void")} className="min-h-[48px] px-3 rounded-xl border border-red-400/50 text-red-600 font-bold text-sm flex items-center justify-center gap-1">
                  <ShieldAlert className="w-4 h-4" /> Request Void
                </button>
                {canTakePayments ? (
                  <button type="button" onClick={() => onCollectPayment(activeOrder.id, "cash")} className="min-h-[48px] px-3 rounded-xl bg-emerald-700 text-white font-bold text-sm col-span-2">
                    Collect Payment ({formatPaiseToINR(activeOrder.totalPaise)})
                  </button>
                ) : null}
              </>
            ) : (
              <button type="button" onClick={() => setSubMode("reserve")} className="min-h-[48px] px-3 rounded-xl border border-current/25 font-bold text-sm">
                Reserve / Hold
              </button>
            )}
            <button type="button" onClick={() => onMarkCleaned(table.tableNumber)} className="min-h-[48px] px-3 rounded-xl border border-current/25 font-bold text-sm">
              Mark Cleaned (Free)
            </button>
          </div>
        ) : null}

        {subMode === "move" ? (
          <div className="space-y-3">
            <p className="text-sm font-bold">Move order to free table:</p>
            <select value={targetTbl} onChange={e => setTargetTbl(e.target.value)} className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900">
              <option value="">Select table...</option>
              {freeTables.map(t => <option key={t.tableNumber} value={t.tableNumber}>{formatTableLabel(t.tableNumber)} ({t.section})</option>)}
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSubMode("menu")} className="min-h-[48px] px-4 rounded-xl border font-bold text-sm">Back</button>
              <button type="button" disabled={!targetTbl} onClick={() => onMoveTable(table.tableNumber, targetTbl)} className="flex-1 min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm disabled:opacity-50">Confirm Move</button>
            </div>
          </div>
        ) : null}

        {subMode === "merge" ? (
          <div className="space-y-3">
            <p className="text-sm font-bold">Merge into another active table:</p>
            <select value={targetTbl} onChange={e => setTargetTbl(e.target.value)} className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900">
              <option value="">Select target table...</option>
              {busyTables.map(t => <option key={t.tableNumber} value={t.tableNumber}>{formatTableLabel(t.tableNumber)} ({t.currentOrderNumber})</option>)}
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSubMode("menu")} className="min-h-[48px] px-4 rounded-xl border font-bold text-sm">Back</button>
              <button type="button" disabled={!targetTbl} onClick={() => onMergeTable(table.tableNumber, targetTbl)} className="flex-1 min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm disabled:opacity-50">Confirm Merge</button>
            </div>
          </div>
        ) : null}

        {subMode === "reserve" ? (
          <div className="space-y-3">
            <input type="text" value={resName} onChange={e => setResName(e.target.value)} placeholder="Reservation name / party" className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <input type="time" value={resTime} onChange={e => setResTime(e.target.value)} className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setSubMode("menu")} className="min-h-[48px] px-4 rounded-xl border font-bold text-sm">Back</button>
              <button type="button" disabled={!resName.trim()} onClick={() => onReserveTable(table.tableNumber, resName, resTime)} className="flex-1 min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm">Save Hold</button>
            </div>
          </div>
        ) : null}

        {subMode === "split" && activeOrder ? (
          <div className="space-y-3">
            <div className="flex gap-2">
              <button type="button" onClick={async () => { const r = await onSplitBill(activeOrder.id, "equal", splitParts); setSplitResult(r.splits || []); }} className="flex-1 min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-xs">
                Split Equal ({splitParts})
              </button>
              <button type="button" onClick={async () => { const r = await onSplitBill(activeOrder.id, "seat"); setSplitResult(r.splits || []); }} className="flex-1 min-h-[48px] rounded-xl border font-bold text-xs">
                By Seat
              </button>
              <button type="button" onClick={async () => { const r = await onSplitBill(activeOrder.id, "item"); setSplitResult(r.splits || []); }} className="flex-1 min-h-[48px] rounded-xl border font-bold text-xs">
                By Item
              </button>
            </div>
            <input type="number" min={2} max={10} value={splitParts} onChange={e => setSplitParts(Number(e.target.value) || 2)} className="w-full min-h-[44px] rounded-xl border px-3 text-slate-900" />
            {splitResult ? (
              <ul className="space-y-1.5 text-sm border-t pt-2">
                {splitResult.map((s, idx) => (
                  <li key={idx} className="flex justify-between font-semibold">
                    <span>{s.label}</span>
                    <span className="tabular-nums">{formatPaiseToINR(s.totalPaise)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            <button type="button" onClick={() => setSubMode("menu")} className="w-full min-h-[48px] rounded-xl border font-bold text-sm">Back</button>
          </div>
        ) : null}

        {subMode === "tip" && activeOrder ? (
          <div className="space-y-3">
            <input type="number" min={0} value={tipRupees} onChange={e => setTipRupees(e.target.value)} placeholder="Tip amount in ₹" className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setSubMode("menu")} className="min-h-[48px] px-4 rounded-xl border font-bold text-sm">Back</button>
              <button type="button" onClick={() => { onRecordTip(activeOrder.id, Math.round((Number(tipRupees) || 0) * 100)); onClose(); }} className="flex-1 min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm">Save Tip</button>
            </div>
          </div>
        ) : null}

        {subMode === "void" && activeOrder ? (
          <div className="space-y-3">
            <p className="text-xs opacity-80">Waiters cannot void directly — this sends an approval request to the manager.</p>
            <input type="text" value={voidReason} onChange={e => setVoidReason(e.target.value)} placeholder="Reason for void/discount..." className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setSubMode("menu")} className="min-h-[48px] px-4 rounded-xl border font-bold text-sm">Back</button>
              <button type="button" disabled={!voidReason.trim()} onClick={() => { onRequestDiscountVoid(activeOrder.id, "void", voidReason); onClose(); }} className="flex-1 min-h-[48px] rounded-xl bg-red-600 text-white font-bold text-sm disabled:opacity-50">Send Request</button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

interface QuickCommModalProps {
  mode: "quick_msg" | "call_manager" | "handover" | "issue";
  templates: Array<{ key: string; target: string; text: string }>;
  targetOrder?: any;
  dark: boolean;
  onClose: () => void;
  onSendQuickMsg: (targetRole: string, templateKey: string, text: string) => void;
  onCallManager: (reason: string, emergency: boolean) => void;
  onSaveHandover: (tablesOnHold: string, vipNotes: string, pendingIssues: string) => void;
  onReportIssue: (orderId: string, issueType: string, reason: string) => void;
}

export const QuickCommModal: React.FC<QuickCommModalProps> = ({
  mode,
  templates,
  targetOrder,
  dark,
  onClose,
  onSendQuickMsg,
  onCallManager,
  onSaveHandover,
  onReportIssue
}) => {
  const [reason, setReason] = useState("");
  const [issueType, setIssueType] = useState("missing");
  const [tablesHold, setTablesHold] = useState("");
  const [vipNotes, setVipNotes] = useState("");
  const [pendingIssues, setPendingIssues] = useState("");
  const cardBg = dark ? "bg-slate-800 text-slate-100 border-slate-700" : "bg-white text-[#122B4A] border-[#E6DCCB]";

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
      <div role="dialog" aria-modal="true" className={`w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold">
            {mode === "quick_msg" ? "Quick Message (Templates)" : mode === "call_manager" ? "Call Manager" : mode === "handover" ? "Shift Handover Note" : `Order Issue · ${targetOrder?.orderNumber}`}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl">
            <X className="w-5 h-5" />
          </button>
        </div>

        {mode === "quick_msg" ? (
          <div className="space-y-2">
            {templates.map(t => (
              <button
                key={t.key}
                type="button"
                onClick={() => { onSendQuickMsg(t.target, t.key, t.text); onClose(); }}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-current/20 text-left flex items-center justify-between gap-2 text-sm font-semibold hover:bg-[#0E5A68]/10"
              >
                <span>{t.text}</span>
                <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-[#0E5A68]/15 text-[#0E5A68]">{t.target}</span>
              </button>
            ))}
          </div>
        ) : null}

        {mode === "call_manager" ? (
          <div className="space-y-3">
            <input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder="Short reason (optional)..." className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <div className="flex gap-2">
              <button type="button" onClick={() => { onCallManager(reason || "Need assistance", false); onClose(); }} className="flex-1 min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm flex items-center justify-center gap-1.5">
                <Send className="w-4 h-4" /> Call Manager
              </button>
              <button type="button" onClick={() => { onCallManager(reason || "Emergency assistance needed", true); onClose(); }} className="min-h-[48px] px-4 rounded-xl bg-red-600 text-white font-bold text-sm flex items-center justify-center gap-1">
                <AlertTriangle className="w-4 h-4" /> EMERGENCY
              </button>
            </div>
          </div>
        ) : null}

        {mode === "handover" ? (
          <div className="space-y-3">
            <input type="text" value={tablesHold} onChange={e => setTablesHold(e.target.value)} placeholder="Tables on hold (e.g. Table 4 @ 8pm)" className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <input type="text" value={vipNotes} onChange={e => setVipNotes(e.target.value)} placeholder="Special / dietary notes" className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <textarea value={pendingIssues} onChange={e => setPendingIssues(e.target.value)} rows={2} placeholder="Pending issues for next shift..." className="w-full rounded-xl border p-3 text-slate-900" />
            <button type="button" onClick={() => { onSaveHandover(tablesHold, vipNotes, pendingIssues); onClose(); }} className="w-full min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm">
              Save Handover Note
            </button>
          </div>
        ) : null}

        {mode === "issue" && targetOrder ? (
          <div className="space-y-3">
            <select value={issueType} onChange={e => setIssueType(e.target.value)} className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900">
              <option value="missing">Food missing</option>
              <option value="wrong_item">Wrong item</option>
              <option value="cold">Food arrived cold</option>
              <option value="delay">Long delay</option>
              <option value="remake">Remake requested</option>
            </select>
            <input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder="Describe issue for kitchen & manager..." className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <button type="button" disabled={!reason.trim()} onClick={() => { onReportIssue(targetOrder.id, issueType, reason); onClose(); }} className="w-full min-h-[48px] rounded-xl bg-red-600 text-white font-bold text-sm disabled:opacity-50">
              Send Issue Alert
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
};
