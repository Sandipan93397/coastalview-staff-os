import React, { useEffect, useState } from "react";
import { formatPaiseToINR, formatTableLabel } from "@coastal-view/shared";
import { useSettings } from "../../context/SettingsContext";
import { Button } from "./Button";
import { Printer, BedDouble, CreditCard, Plus, Copy, X, Scissors, Eye } from "lucide-react";

interface TableBillModalProps {
  isOpen: boolean;
  tableNumber: string | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onAddMoreItems?: (tableNumber: string) => void;
}

export const TableBillModal: React.FC<TableBillModalProps> = ({
  isOpen,
  tableNumber,
  onClose,
  onSuccess,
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

  const loadPreview = async () => {
    if (!tableNumber) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/bill-preview`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load bill preview");
      setData(json);
      if (json.occupiedRooms?.length > 0 && !selectedRoom) {
        setSelectedRoom(json.occupiedRooms[0].roomNumber);
      }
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
      loadPreview();
    }
  }, [isOpen, tableNumber]);

  if (!isOpen || !tableNumber) return null;

  const order = data?.order;
  const items: any[] = data?.items || [];
  const occupiedRooms: any[] = data?.occupiedRooms || [];

  const discountPaise = Math.max(0, Math.round(Number(discountRs || 0) * 100));
  const rawTotalPaise = (order?.subtotalPaise || 0) + (order?.taxPaise || 0);
  const netTotalPaise = Math.max(0, (rawTotalPaise > 0 ? rawTotalPaise : order?.totalPaise || 0) - discountPaise);
  const perPersonPaise = splitCount > 1 ? Math.ceil(netTotalPaise / splitCount) : netTotalPaise;
  const cgstPaise = Math.floor((order?.taxPaise || 0) / 2);
  const sgstPaise = (order?.taxPaise || 0) - cgstPaise;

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

  const handlePrintBill = async () => {
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "bill_requested" })
      });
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
        onSuccess(`Bill ready (${format}) for Table ${tableNumber}.`);
      } else {
        printHtmlViaIframe(json.html);
        onSuccess(`Print dialog opened (${format}) for Table ${tableNumber}.`);
      }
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
      await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "bill_requested" })
      });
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
    const lines = [
      `*${displayName || hotelName || "Coastal View"}*`,
      `Table: ${formatTableLabel(tableNumber)} · ${order.orderNumber}`,
      ...items.map(i => `${i.quantity}x ${i.itemName} - ${formatPaiseToINR(i.totalPaise)}`),
      `Subtotal: ${formatPaiseToINR(order.subtotalPaise)}`,
      `GST: ${formatPaiseToINR(order.taxPaise)}`,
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
          {loading ? (
            <div className="py-8 text-center text-[#6b7468]">Loading KOT bill...</div>
          ) : !order ? (
            <div className="py-6 text-center space-y-2">
              <div className="text-[#6b7468]">No active open order on {formatTableLabel(tableNumber)}.</div>
              <Button
                size="sm"
                onClick={async () => {
                  await fetch(`/api/v1/tables/${encodeURIComponent(tableNumber)}/status`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ status: "bill_requested" })
                  });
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
                  <div className="max-h-44 overflow-y-auto">
                    <div className="grid grid-cols-12 text-[10px] font-bold text-[#6b7468] border-b border-[#e5decb] pb-1 mb-1">
                      <span className="col-span-6">ITEM</span>
                      <span className="col-span-2 text-center">QTY</span>
                      <span className="col-span-2 text-right">RATE</span>
                      <span className="col-span-2 text-right">AMT</span>
                    </div>
                    <div className="space-y-1">
                      {items.map(it => {
                        const unitRate = it.unitPricePaise ?? Math.round(it.totalPaise / Math.max(1, it.quantity));
                        return (
                          <div key={it.id} className="grid grid-cols-12 items-center gap-1">
                            <span className="col-span-6 truncate font-medium">{it.itemName}</span>
                            <span className="col-span-2 text-center font-mono">{it.quantity}</span>
                            <span className="col-span-2 text-right font-mono text-[#6b7468]">
                              {Math.round(unitRate / 100)}
                            </span>
                            <span className="col-span-2 text-right font-mono font-semibold whitespace-nowrap">
                              {formatPaiseToINR(it.totalPaise)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="border-t border-dashed border-[#d9d0c0] pt-2 space-y-0.5">
                  <div className="flex justify-between text-[#6b7468]">
                    <span>Subtotal</span>
                    <span>{formatPaiseToINR(order.subtotalPaise)}</span>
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
                  <div className="flex gap-2">
                    <Button variant="navy" className="flex-1" onClick={handlePrintBill} disabled={submitting}>
                      <Printer size={14} className="mr-1.5 inline" />
                      Print ({format})
                    </Button>
                    <Button className="flex-1" onClick={handleMarkBillRequestedAndDownload} disabled={submitting}>
                      Download ({format})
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
