import React, { useEffect, useState } from "react";
import { formatPaiseToINR, formatTableLabel } from "@coastal-view/shared";
import { useSettings } from "../../context/SettingsContext";
import { Button } from "./Button";
import { Printer, BedDouble, CreditCard, Plus, Minus, Copy, X, Scissors, Eye, Save, Bell } from "lucide-react";

interface TableBillModalProps {
  isOpen: boolean;
  tableNumber: string | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onItemsSaved?: () => void;
  onAddMoreItems?: (tableNumber: string) => void;
}

export const TableBillModal: React.FC<TableBillModalProps> = ({
  isOpen,
  tableNumber,
  onClose,
  onSuccess,
  onItemsSaved,
  onAddMoreItems
}) => {
  const { displayName, hotelName, gstin } = useSettings();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);

  const [format, setFormat] = useState<"80mm" | "A5" | "A4">("80mm");
  const [mode, setMode] = useState<"print" | "room" | "settle">("print");

  // Extra features: discount & split
  const [discountRs, setDiscountRs] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [splitCount, setSplitCount] = useState(1);

  // Room attach
  const [selectedRoom, setSelectedRoom] = useState("");

  // Settle
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card" | "split">("cash");
  const [cashRs, setCashRs] = useState("");
  const [upiRs, setUpiRs] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [draftQuantities, setDraftQuantities] = useState<Record<string, number>>({});
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const loadPreview = async () => {
    if (!tableNumber) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/bill-preview`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load bill preview");
      setData(json);
      setDraftQuantities({});
      const roomsList = json.occupiedRooms || [];
      setSelectedRoom(prev => (roomsList.some((r: any) => r.roomNumber === prev) ? prev : (roomsList[0]?.roomNumber || "")));
      if (json.order?.discountPaise) {
        setDiscountRs(String(json.order.discountPaise / 100));
        setDiscountReason(json.order.discountReason || "");
      } else {
        setDiscountRs("0");
        setDiscountReason("");
      }
    } catch (e: any) {
      setError(e.message || "Error loading table bill");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && tableNumber) {
      setMode("print");
      setSplitCount(1);
      setPreviewHtml(null);
      setDraftQuantities({});
      setInlineNotice(null);
      setSelectedRoom("");
      loadPreview();
    } else if (!isOpen) {
      setSelectedRoom("");
      setDraftQuantities({});
    }
  }, [isOpen, tableNumber]);

  if (!isOpen || !tableNumber) return null;

  const order = data?.order;
  const items: any[] = data?.items || [];
  const occupiedRooms: any[] = data?.occupiedRooms || [];

  const getEffectiveQty = (it: any) =>
    draftQuantities[it.id] !== undefined ? draftQuantities[it.id] : Number(it.quantity || 1);

  const hasItemEdits = items.some(
    it => draftQuantities[it.id] !== undefined && draftQuantities[it.id] !== Number(it.quantity || 1)
  );
  const activeTotalQty = items.reduce((s, it) => s + getEffectiveQty(it), 0);

  const computeLiveTotals = () => {
    if (!hasItemEdits) {
      return {
        subtotalPaise: order?.subtotalPaise || 0,
        taxPaise: order?.taxPaise || 0
      };
    }
    let subtotalPaise = 0;
    let taxPaise = 0;
    for (const it of items) {
      const qty = getEffectiveQty(it);
      if (qty <= 0) continue;
      const unitRate = it.unitPricePaise ?? Math.round((it.totalPaise || 0) / Math.max(1, it.quantity || 1));
      const lineTotal = unitRate * qty;
      const treatment = it.taxTreatment || "restaurant_service";
      const rate = Number(it.taxPercent ?? 5);
      if (treatment === "exempt_nil" || treatment === "non_gst_pass_through" || rate === 0) {
        subtotalPaise += lineTotal;
      } else if (treatment === "goods_mrp") {
        const taxable = Math.round((lineTotal * 100) / (100 + rate));
        subtotalPaise += taxable;
        taxPaise += Math.max(0, lineTotal - taxable);
      } else {
        subtotalPaise += lineTotal;
        taxPaise += Math.round((lineTotal * rate) / 100);
      }
    }
    return { subtotalPaise, taxPaise };
  };

  const liveTotals = computeLiveTotals();
  const discountPaise = Math.max(0, Math.round(Number(discountRs || 0) * 100));
  const rawTotalPaise = liveTotals.subtotalPaise + liveTotals.taxPaise;
  const netTotalPaise = Math.max(0, (hasItemEdits ? rawTotalPaise : (rawTotalPaise > 0 ? rawTotalPaise : order?.totalPaise || 0)) - discountPaise);
  const perPersonPaise = splitCount > 1 ? Math.ceil(netTotalPaise / splitCount) : netTotalPaise;
  const cgstPaise = Math.floor(liveTotals.taxPaise / 2);
  const sgstPaise = liveTotals.taxPaise - cgstPaise;

  const adjustItemQty = (itemId: string, nextQty: number) => {
    const clamped = Math.max(0, Math.min(999, Math.floor(nextQty)));
    setInlineNotice(null);
    setDraftQuantities(prev => ({ ...prev, [itemId]: clamped }));
  };

  const saveItemEditsInternal = async (): Promise<boolean> => {
    if (!order || !hasItemEdits) return true;
    if (activeTotalQty <= 0) {
      setError("Order must keep at least 1 item.");
      return false;
    }
    const changedUpdates = items
      .filter(it => draftQuantities[it.id] !== undefined && draftQuantities[it.id] !== Number(it.quantity || 1))
      .map(it => ({ orderItemId: it.id, quantity: draftQuantities[it.id] }));
    if (changedUpdates.length === 0) return true;

    const res = await fetch(`/api/v1/orders/${order.id}/items`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ items: changedUpdates })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || "Failed to save item changes");
    }
    await loadPreview();
    onItemsSaved?.();
    return true;
  };

  const handleSaveItemEdits = async () => {
    if (!order || !hasItemEdits) return;
    setSubmitting(true);
    setError(null);
    setInlineNotice(null);
    try {
      await saveItemEditsInternal();
      setInlineNotice("Item changes saved and bill updated.");
    } catch (e: any) {
      setError(e.message || "Failed to save item changes");
    } finally {
      setSubmitting(false);
    }
  };

  const buildBillQuery = (extra?: Record<string, string>) => {
    const params = new URLSearchParams({
      format,
      discountPaise: String(discountPaise),
      splitCount: String(splitCount),
      ...(extra || {})
    });
    return params.toString();
  };

  const printHtmlViaIframe = (htmlContent: string) => {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // Fallback: show in-modal preview if browser/WebView blocks iframe print
        setPreviewHtml(htmlContent);
      } finally {
        setTimeout(() => iframe.remove(), 60_000);
      }
    };
    iframe.srcdoc = htmlContent;
    document.body.appendChild(iframe);
  };

  const handleOpenBillPdf = async () => {
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      await saveItemEditsInternal();
      const res = await fetch(`/api/v1/orders/${order.id}/bill-pdf?${buildBillQuery({ output: "html" })}`, {
        credentials: "include"
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.html) {
        throw new Error(json.error || `Failed to load bill preview (HTTP ${res.status})`);
      }
      setPreviewHtml(json.html);
    } catch (e: any) {
      setError(e.message || "Failed to load bill preview");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestBillOnly = async () => {
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      await saveItemEditsInternal();
      const reqRes = await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/request-bill`, {
        method: "POST",
        credentials: "include"
      });
      if (!reqRes.ok) {
        const errJson = await reqRes.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to request bill");
      }
      onSuccess(`Bill requested for ${formatTableLabel(tableNumber)} (${formatPaiseToINR(netTotalPaise)}).`);
      onClose();
    } catch (e: any) {
      setError(e.message || "Failed to request bill");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintBill = async () => {
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      await saveItemEditsInternal();
      const statusRes = await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "bill_requested" })
      });
      if (!statusRes.ok) {
        const sErr = await statusRes.json().catch(() => ({}));
        throw new Error(sErr.error || `Failed to update table status (HTTP ${statusRes.status})`);
      }
      const res = await fetch(`/api/v1/orders/${order.id}/bill-pdf?${buildBillQuery({ output: "html" })}`, {
        credentials: "include"
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.html) {
        throw new Error(json.error || `Failed to prepare bill for printing (HTTP ${res.status})`);
      }
      if ((window as any).CoastalStaffNative) {
        // Android WebView does not expose desktop OS print spooler on hidden iframes; show preview + allow download
        setPreviewHtml(json.html);
        onSuccess(`Bill ready (${format}) for ${formatTableLabel(tableNumber)}.`);
      } else {
        printHtmlViaIframe(json.html);
        onSuccess(`Print dialog opened (${format}) for ${formatTableLabel(tableNumber)}.`);
      }
      onItemsSaved?.();
    } catch (e: any) {
      setError(e.message || "Failed to print bill");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkBillRequestedAndDownload = async () => {
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      await saveItemEditsInternal();
      const statusRes = await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "bill_requested" })
      });
      if (!statusRes.ok) {
        const sErr = await statusRes.json().catch(() => ({}));
        throw new Error(sErr.error || `Failed to update table status (HTTP ${statusRes.status})`);
      }
      const pdfRes = await fetch(`/api/v1/orders/${order.id}/bill-pdf?${buildBillQuery()}`, {
        credentials: "include"
      });
      if (!pdfRes.ok) {
        const errData = await pdfRes.json().catch(() => ({}));
        throw new Error(errData.error || `Failed to download bill PDF (HTTP ${pdfRes.status})`);
      }
      const blob = await pdfRes.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bill-${order.orderNumber || tableNumber}-${format}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 10_000);
      onSuccess(`Bill requested & downloaded (${format}) for ${formatTableLabel(tableNumber)}.`);
      onClose();
    } catch (e: any) {
      setError(e.message || "Failed to download bill");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!order) return;
    const itemLines = items
      .map(i => {
        const qty = getEffectiveQty(i);
        if (qty <= 0) return null;
        const unitRate = i.unitPricePaise ?? Math.round((i.totalPaise || 0) / Math.max(1, i.quantity || 1));
        return `${qty}x ${i.itemName} - ${formatPaiseToINR(unitRate * qty)}`;
      })
      .filter(Boolean);
    const lines = [
      `*${displayName || hotelName || "Coastal View"}*`,
      `Table: ${formatTableLabel(tableNumber)} · ${order.orderNumber}`,
      ...itemLines,
      `Subtotal: ${formatPaiseToINR(liveTotals.subtotalPaise)}`,
      `GST: ${formatPaiseToINR(liveTotals.taxPaise)}`,
      discountPaise > 0 ? `Discount: -${formatPaiseToINR(discountPaise)}` : null,
      `*Total: ${formatPaiseToINR(netTotalPaise)}*`
    ].filter(Boolean);
    await navigator.clipboard?.writeText(lines.join("\n"));
    onSuccess(`Bill text copied for ${formatTableLabel(tableNumber)}.`);
  };

  const handleAttachToRoom = async () => {
    if (!order || !selectedRoom) return;
    setSubmitting(true);
    setError(null);
    try {
      await saveItemEditsInternal();
      const res = await fetch(`/api/v1/orders/${order.id}/attach-room`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomNumber: selectedRoom })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to attach to room");
      onSuccess(`${formatTableLabel(tableNumber)} bill (${formatPaiseToINR(netTotalPaise)}) attached to Room ${selectedRoom}. Table is now free.`);
      onClose();
    } catch (e: any) {
      setError(e.message || "Attach to room failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSettle = async () => {
    if (!order) return;
    if (discountPaise > 0 && !discountReason.trim()) {
      setError("Please enter a discount reason.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await saveItemEditsInternal();
      const res = await fetch(`/api/v1/orders/${order.id}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMode,
          discountPaise,
          discountReason,
          cashPaise: paymentMode === "split" ? Math.round(Number(cashRs || 0) * 100) : undefined,
          upiPaise: paymentMode === "split" ? Math.round(Number(upiRs || 0) * 100) : undefined
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Settlement failed");
      onSuccess(`${formatTableLabel(tableNumber)} settled (${paymentMode.toUpperCase()}) for ${formatPaiseToINR(json.totalPaise)}. Table is now free.`);
      onClose();
    } catch (e: any) {
      setError(e.message || "Settlement failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg sm:rounded-2xl rounded-t-2xl max-h-[92vh] flex flex-col shadow-2xl border border-[#e1d8c6] overflow-hidden">
        {/* Header */}
        <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">{formatTableLabel(tableNumber)} — KOT Bill</h2>
            <p className="text-[11px] text-white/80">
              {order ? `${order.orderNumber}${order.kotNumbers?.length ? ` · ${order.kotNumbers.join(", ")}` : ""} · ${order.waiterName}` : "Loading..."}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-3 text-xs">
          {error && <div className="bg-red-50 border border-red-300 text-red-900 px-3 py-2 rounded-lg font-semibold">{error}</div>}
          {inlineNotice && <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-3 py-2 rounded-lg font-semibold">{inlineNotice}</div>}
          {loading ? (
            <div className="py-8 text-center text-[#6b7468]">Loading KOT bill...</div>
          ) : !order ? (
            <div className="py-6 text-center space-y-2">
              <div className="text-[#6b7468]">No active open order on {formatTableLabel(tableNumber)}.</div>
              <Button
                size="sm"
                onClick={async () => {
                  const res = await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/status`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ status: "bill_requested" })
                  });
                  if (!res.ok) {
                    const errJson = await res.json().catch(() => ({}));
                    setError(errJson.error || "Failed to update table status");
                    return;
                  }
                  onSuccess(`${formatTableLabel(tableNumber)} marked bill_requested.`);
                  onClose();
                }}
              >
                Mark Bill Requested
              </Button>
            </div>
          ) : (
            <>
              {/* KOT Bill Preview Box */}
              <div className="border border-dashed border-[#c7bca7] rounded-xl p-3 bg-[#faf7f2] space-y-2">
                <div className="flex items-center justify-between border-b border-dashed border-[#d9d0c0] pb-2">
                  <div>
                    <div className="font-bold text-[#14307a]">{displayName || hotelName || "Coastal View"}</div>
                    {gstin && <div className="text-[10px] text-[#6b7468]">GSTIN: {gstin}</div>}
                  </div>
                  <div className="flex gap-1">
                    {(["80mm", "A5", "A4"] as const).map(f => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFormat(f)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                          format === f ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white text-[#14307a] border-[#e1d8c6]"
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>

                {items.length === 0 ? (
                  <div className="text-[#6b7468] py-2">No items in this order yet.</div>
                ) : (
                  <div className="max-h-60 overflow-y-auto divide-y divide-[#ede6d8]">
                    {items.map(it => {
                      const unitRate = it.unitPricePaise ?? Math.round(it.totalPaise / Math.max(1, it.quantity));
                      const qty = getEffectiveQty(it);
                      const origQty = Number(it.quantity || 1);
                      const isChanged = qty !== origQty;
                      const lineTotal = unitRate * qty;
                      return (
                        <div key={it.id} className="py-1.5 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`font-semibold text-[12px] leading-tight ${
                                qty === 0 ? "line-through text-rose-500" : "text-[#1b2a22]"
                              }`}
                            >
                              {it.itemName}
                              {qty === 0 && (
                                <span className="ml-1.5 text-[10px] no-underline font-bold">(Removed)</span>
                              )}
                            </span>
                            <span className="font-mono font-bold text-[12px] text-[#14307a] whitespace-nowrap shrink-0">
                              {formatPaiseToINR(lineTotal)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono text-[#6b7468]">
                              Rate: ₹{Math.round(unitRate / 100)} × {qty}
                            </span>
                            <div className="inline-flex items-center gap-1.5 bg-white border border-[#dfd5c3] rounded-lg px-1 py-0.5 shadow-2xs">
                              <button
                                type="button"
                                disabled={submitting || qty <= 0 || (qty === 1 && activeTotalQty <= 1)}
                                onClick={() => adjustItemQty(it.id, qty - 1)}
                                className="w-7 h-7 rounded-md bg-[#f3ece0] hover:bg-[#e5dbc8] disabled:opacity-35 font-bold flex items-center justify-center cursor-pointer text-[#14307a]"
                                aria-label={`Decrease ${it.itemName}`}
                                title={qty === 1 && activeTotalQty <= 1 ? "At least 1 item must remain" : "Minus 1"}
                              >
                                <Minus size={13} />
                              </button>
                              <span
                                className={`min-w-[24px] text-center font-mono text-xs font-bold ${
                                  qty === 0 ? "text-rose-600 line-through" : isChanged ? "text-[#14307a]" : "text-[#1b2a22]"
                                }`}
                              >
                                {qty}
                              </span>
                              <button
                                type="button"
                                disabled={submitting || qty >= 999}
                                onClick={() => adjustItemQty(it.id, qty + 1)}
                                className="w-7 h-7 rounded-md bg-[#14307a] hover:bg-[#0f245c] disabled:opacity-35 text-white font-bold flex items-center justify-center cursor-pointer"
                                aria-label={`Increase ${it.itemName}`}
                                title="Plus 1"
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {hasItemEdits && (
                  <div className="bg-amber-50 border border-amber-300 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-amber-900">
                      Edited quantities not saved yet
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDraftQuantities({})}
                        disabled={submitting}
                        className="px-2 py-1 rounded bg-white border border-neutral-300 text-[11px] font-semibold text-neutral-700 cursor-pointer"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveItemEdits}
                        disabled={submitting}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Save size={12} /> {submitting ? "Saving..." : "Save"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="border-t border-dashed border-[#d9d0c0] pt-2 space-y-0.5">
                  <div className="flex justify-between text-[#6b7468]">
                    <span>Subtotal</span>
                    <span>{formatPaiseToINR(liveTotals.subtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-[#6b7468]">
                    <span>CGST (2.5%)</span>
                    <span>{formatPaiseToINR(cgstPaise)}</span>
                  </div>
                  <div className="flex justify-between text-[#6b7468]">
                    <span>SGST (2.5%)</span>
                    <span>{formatPaiseToINR(sgstPaise)}</span>
                  </div>
                  {discountPaise > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Discount</span>
                      <span>-{formatPaiseToINR(discountPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-bold text-[#1b2a22] pt-1">
                    <span>Grand Total</span>
                    <span>{formatPaiseToINR(netTotalPaise)}</span>
                  </div>
                </div>
              </div>

              {/* Extra Tools: Add Items, Split Bill, Discount */}
              <div className="grid grid-cols-2 gap-2">
                {onAddMoreItems && (
                  <button
                    type="button"
                    onClick={() => { onClose(); onAddMoreItems(tableNumber); }}
                    className="flex items-center justify-center gap-1.5 border border-[#e1d8c6] rounded-lg py-1.5 font-semibold text-[#14307a] hover:bg-[#f3ece0] cursor-pointer"
                  >
                    <Plus size={14} /> Add More Items
                  </button>
                )}
                <div className="flex items-center justify-between border border-[#e1d8c6] rounded-lg px-2 py-1">
                  <span className="flex items-center gap-1 text-[#6b7468]"><Scissors size={13} /> Split</span>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setSplitCount(Math.max(1, splitCount - 1))} className="px-1.5 bg-[#f3ece0] rounded font-bold">-</button>
                    <span className="font-bold">{splitCount}</span>
                    <button type="button" onClick={() => setSplitCount(splitCount + 1)} className="px-1.5 bg-[#f3ece0] rounded font-bold">+</button>
                  </div>
                </div>
              </div>
              {splitCount > 1 && (
                <div className="bg-blue-50 border border-blue-200 text-blue-900 px-3 py-1.5 rounded-lg font-semibold flex justify-between">
                  <span>Split ({splitCount} guests)</span>
                  <span>{formatPaiseToINR(perPersonPaise)} / person</span>
                </div>
              )}

              {/* Action Mode Selector */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setMode("print")}
                  className={`py-2 rounded-lg font-semibold flex items-center justify-center gap-1 border cursor-pointer ${
                    mode === "print" ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white text-[#14307a] border-[#e1d8c6]"
                  }`}
                >
                  <Printer size={14} /> Print Bill
                </button>
                <button
                  type="button"
                  onClick={() => setMode("room")}
                  className={`py-2 rounded-lg font-semibold flex items-center justify-center gap-1 border cursor-pointer ${
                    mode === "room" ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white text-[#14307a] border-[#e1d8c6]"
                  }`}
                >
                  <BedDouble size={14} /> Attach Room
                </button>
                <button
                  type="button"
                  onClick={() => setMode("settle")}
                  className={`py-2 rounded-lg font-semibold flex items-center justify-center gap-1 border cursor-pointer ${
                    mode === "settle" ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white text-[#14307a] border-[#e1d8c6]"
                  }`}
                >
                  <CreditCard size={14} /> Settle
                </button>
              </div>

              {/* MODE 1: PRINT & DOWNLOAD */}
              {mode === "print" && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <Button className="bg-amber-600 hover:bg-amber-700 text-white" onClick={handleRequestBillOnly} disabled={submitting}>
                      <Bell size={14} className="mr-1.5 inline" />
                      Request Bill
                    </Button>
                    <Button variant="navy" onClick={handlePrintBill} disabled={submitting}>
                      <Printer size={14} className="mr-1.5 inline" />
                      Print ({format})
                    </Button>
                  </div>
                  <div className="flex gap-2">
                    <Button className="flex-1" onClick={handleMarkBillRequestedAndDownload} disabled={submitting}>
                      Download PDF ({format})
                    </Button>
                    <Button variant="secondary" onClick={handleOpenBillPdf} disabled={submitting} title="Preview formatted bill">
                      <Eye size={14} />
                    </Button>
                    <Button variant="secondary" onClick={handleCopyWhatsApp} title="Copy bill text for WhatsApp">
                      <Copy size={14} />
                    </Button>
                  </div>
                </div>
              )}

              {/* MODE 2: ATTACH TO ROOM */}
              {mode === "room" && (
                <div className="space-y-2 pt-1">
                  {occupiedRooms.length === 0 ? (
                    <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                      No occupied rooms right now. Settle directly instead.
                    </div>
                  ) : (
                    <>
                      <label className="block font-semibold text-[#1b2a22]">Select Occupied Room</label>
                      <select
                        value={selectedRoom}
                        onChange={e => setSelectedRoom(e.target.value)}
                        className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 bg-white"
                      >
                        {occupiedRooms.map(r => (
                          <option key={r.roomId} value={r.roomNumber}>
                            Room {r.roomNumber} — {r.guestName}
                          </option>
                        ))}
                      </select>
                      <Button className="w-full" onClick={handleAttachToRoom} disabled={submitting}>
                        Attach {formatPaiseToINR(netTotalPaise)} to Room {selectedRoom} &amp; Free Table
                      </Button>
                    </>
                  )}
                </div>
              )}

              {/* MODE 3: SETTLE */}
              {mode === "settle" && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">Discount (₹)</label>
                      <input type="number" min="0" value={discountRs} onChange={e => setDiscountRs(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Reason</label>
                      <input type="text" value={discountReason} onChange={e => setDiscountReason(e.target.value)} placeholder="If discount > 0" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(["cash", "upi", "card", "split"] as const).map(pm => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPaymentMode(pm)}
                        className={`py-1.5 rounded-lg font-semibold uppercase border cursor-pointer ${
                          paymentMode === pm ? "bg-emerald-700 text-white border-emerald-700" : "bg-white text-[#1b2a22] border-[#e1d8c6]"
                        }`}
                      >
                        {pm}
                      </button>
                    ))}
                  </div>
                  {paymentMode === "split" && (
                    <div className="grid grid-cols-2 gap-2">
                      <input type="number" placeholder="Cash (₹)" value={cashRs} onChange={e => setCashRs(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                      <input type="number" placeholder="UPI (₹)" value={upiRs} onChange={e => setUpiRs(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                    </div>
                  )}
                  <Button className="w-full" onClick={handleSettle} disabled={submitting}>
                    Settle {formatPaiseToINR(netTotalPaise)} &amp; Free Table
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* In-modal Print & Bill Preview Overlay (popup-blocker free) */}
      {previewHtml && (
        <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-2xl h-[86vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-[#e1d8c6]">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <div className="font-bold text-sm">
                Bill Preview · {formatTableLabel(tableNumber)} ({format})
              </div>
              <div className="flex items-center gap-2">
                {!(window as any).CoastalStaffNative && (
                  <Button
                    size="sm"
                    onClick={() => printHtmlViaIframe(previewHtml)}
                  >
                    <Printer size={14} className="mr-1 inline" /> Print Now
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleMarkBillRequestedAndDownload}
                >
                  Download PDF
                </Button>
                <button
                  type="button"
                  onClick={() => setPreviewHtml(null)}
                  className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                  aria-label="Close Preview"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <iframe
              title="KOT Bill Preview"
              srcDoc={previewHtml}
              className="flex-1 w-full bg-white border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
};
