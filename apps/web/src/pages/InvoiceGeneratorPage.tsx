import React, { useMemo, useRef, useState } from "react";
import {
  Printer,
  Download,
  Share2,
  Send,
  Mail,
  Copy,
  Check,
  Plus,
  Trash2,
  FileText,
  Sparkles,
  Users,
  User,
  History,
  RotateCcw
} from "lucide-react";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { GstToggleControl } from "../components/ui/GstToggleControl";
import { useSettings } from "../context/SettingsContext";
import { dispatchClickToWhatsApp } from "../lib/whatsapp";

type BookingKind = "individual" | "group";
type PricingMode = "per_room" | "per_person" | "full_package";
type MealStatus = "included" | "not_included" | "extra";
type GstMode = "auto" | "5" | "12" | "18" | "0";
type DocTitleType =
  | "CONFIRMATION INVOICE"
  | "PROFORMA INVOICE"
  | "BOOKING QUOTATION"
  | "TAX INVOICE";

interface MealConfig {
  status: MealStatus;
  rateRupees: number;
  rateBasis: "per_person_day" | "flat";
}

interface ExtraLineItem {
  id: string;
  description: string;
  amountRupees: number;
}

interface SavedInvoiceSnapshot {
  id: string;
  invoiceNumber: string;
  createdAt: string;
  bookingKind: BookingKind;
  customerName: string;
  grandTotalRupees: number;
  payload: InvoiceFormState;
}

interface InvoiceFormState {
  bookingKind: BookingKind;
  docTitle: DocTitleType;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  groupName: string;
  isCompanyBilling: boolean;
  companyName: string;
  companyGstin: string;
  checkInDate: string;
  checkOutDate: string;
  roomsCount: number;
  roomDescription: string;
  adultsCount: number;
  childrenCount: number;
  pricingMode: PricingMode;
  baseRateRupees: number;
  breakfast: MealConfig;
  lunch: MealConfig;
  dinner: MealConfig;
  extras: ExtraLineItem[];
  discountRupees: number;
  advancePaidRupees: number;
  gstMode: GstMode;
  notes: string;
}

const STORAGE_KEY = "coastal_standalone_invoices_v1";

function generateInvoiceNumber(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `CV-CNF-${y}${m}${d}-${rand}`;
}

function calcNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 1;
  const start = new Date(checkIn).getTime();
  const end = new Date(checkOut).getTime();
  if (isNaN(start) || isNaN(end) || end <= start) return 1;
  return Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)));
}

function fmtINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(Number.isFinite(amount) ? amount : 0);
}

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createInitialForm(): InvoiceFormState {
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400000);
  return {
    bookingKind: "individual",
    docTitle: "CONFIRMATION INVOICE",
    invoiceNumber: generateInvoiceNumber(),
    invoiceDate: today.toISOString().slice(0, 10),
    customerName: "",
    customerPhone: "",
    customerEmail: "",
    customerAddress: "",
    groupName: "",
    isCompanyBilling: false,
    companyName: "",
    companyGstin: "",
    checkInDate: today.toISOString().slice(0, 10),
    checkOutDate: tomorrow.toISOString().slice(0, 10),
    roomsCount: 1,
    roomDescription: "Sea View Room",
    adultsCount: 2,
    childrenCount: 0,
    pricingMode: "per_room",
    baseRateRupees: 3500,
    breakfast: { status: "included", rateRupees: 250, rateBasis: "per_person_day" },
    lunch: { status: "not_included", rateRupees: 450, rateBasis: "per_person_day" },
    dinner: { status: "not_included", rateRupees: 500, rateBasis: "per_person_day" },
    extras: [],
    discountRupees: 0,
    advancePaidRupees: 0,
    gstMode: "auto",
    notes: "Booking confirmation & proforma estimate only. Subject to hotel check-in policy."
  };
}

export const InvoiceGeneratorPage: React.FC = () => {
  const { hotelName, displayName, tagline, address, phones, email, gstin, checkoutTime, brandColor, logoUrl } =
    useSettings();

  const [form, setForm] = useState<InvoiceFormState>(() => createInitialForm());
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [savedList, setSavedList] = useState<SavedInvoiceSnapshot[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [showHistory, setShowHistory] = useState(false);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);

  const nights = useMemo(() => calcNights(form.checkInDate, form.checkOutDate), [form.checkInDate, form.checkOutDate]);
  const totalGuests = Math.max(1, Number(form.adultsCount || 0) + Number(form.childrenCount || 0));
  const roomsCount = Math.max(1, Number(form.roomsCount || 1));

  const calc = useMemo(() => {
    const lines: Array<{ title: string; subtitle: string; qty: string; rate: number; amount: number }> = [];

    // 1. Accommodation / Package Base
    let stayBase = 0;
    let stayLabel = "";
    let staySub = "";
    let qtyLabel = "";

    if (form.pricingMode === "per_room") {
      stayBase = Math.max(0, form.baseRateRupees) * roomsCount * nights;
      stayLabel = `${form.roomDescription || "Room Accommodation"} (${form.bookingKind === "group" ? "Group Plan" : "Individual Stay"})`;
      staySub = `${roomsCount} Room(s) × ${nights} Night(s) @ ${fmtINR(form.baseRateRupees)}/room/night`;
      qtyLabel = `${roomsCount} × ${nights}N`;
    } else if (form.pricingMode === "per_person") {
      stayBase = Math.max(0, form.baseRateRupees) * totalGuests * nights;
      stayLabel = `${form.roomDescription || "Stay"} — Per Person Plan`;
      staySub = `${totalGuests} Guest(s) (${form.adultsCount}A, ${form.childrenCount}C) × ${nights} Night(s) · ${roomsCount} Room(s)`;
      qtyLabel = `${totalGuests} Pax × ${nights}N`;
    } else {
      stayBase = Math.max(0, form.baseRateRupees);
      stayLabel = `${form.bookingKind === "group" ? "Group Full Package Booking" : "Full Stay Package"} — ${form.roomDescription || "Rooms"}`;
      staySub = `${roomsCount} Room(s) · ${totalGuests} Guest(s) · ${nights} Night(s)`;
      qtyLabel = "1 Package";
    }

    lines.push({
      title: stayLabel,
      subtitle: staySub,
      qty: qtyLabel,
      rate: form.baseRateRupees,
      amount: stayBase
    });

    // 2. Meals (Breakfast, Lunch, Dinner)
    const mealEntries: Array<{ key: "breakfast" | "lunch" | "dinner"; label: string; cfg: MealConfig }> = [
      { key: "breakfast", label: "Breakfast", cfg: form.breakfast },
      { key: "lunch", label: "Lunch", cfg: form.lunch },
      { key: "dinner", label: "Dinner", cfg: form.dinner }
    ];

    let mealsTotal = 0;
    for (const m of mealEntries) {
      if (m.cfg.status === "included") {
        lines.push({
          title: `${m.label} Plan`,
          subtitle: `Included for ${totalGuests} Guest(s) × ${nights} Day(s)`,
          qty: "Included",
          rate: 0,
          amount: 0
        });
      } else if (m.cfg.status === "extra") {
        const amt =
          m.cfg.rateBasis === "per_person_day"
            ? Math.max(0, m.cfg.rateRupees) * totalGuests * nights
            : Math.max(0, m.cfg.rateRupees);
        mealsTotal += amt;
        lines.push({
          title: `${m.label} Add-on`,
          subtitle:
            m.cfg.rateBasis === "per_person_day"
              ? `${totalGuests} Guest(s) × ${nights} Day(s) @ ${fmtINR(m.cfg.rateRupees)}/person`
              : "Fixed Package Meal Charge",
          qty: m.cfg.rateBasis === "per_person_day" ? `${totalGuests} × ${nights}` : "1",
          rate: m.cfg.rateRupees,
          amount: amt
        });
      }
    }

    // 3. Extra Items
    let extrasTotal = 0;
    for (const ex of form.extras) {
      const amt = Math.max(0, Number(ex.amountRupees || 0));
      extrasTotal += amt;
      if (ex.description.trim() || amt > 0) {
        lines.push({
          title: ex.description.trim() || "Additional Service",
          subtitle: "Custom add-on item",
          qty: "1",
          rate: amt,
          amount: amt
        });
      }
    }

    const grossSubtotal = stayBase + mealsTotal + extrasTotal;
    const discount = Math.min(grossSubtotal, Math.max(0, Number(form.discountRupees || 0)));
    const taxableAmount = Math.max(0, grossSubtotal - discount);

    // Effective per-room-per-night tariff to determine Auto GST (<= 7000 -> 5%, > 7000 -> 18%)
    const effectiveTariffPerRoomNight = stayBase / Math.max(1, roomsCount * nights);
    const gstPercent =
      form.gstMode === "auto"
        ? effectiveTariffPerRoomNight > 7000
          ? 18
          : 5
        : Number(form.gstMode);

    const totalGst = Math.round((taxableAmount * gstPercent) / 100);
    const cgst = Math.round((totalGst / 2) * 100) / 100;
    const sgst = Math.round((totalGst - cgst) * 100) / 100;
    const grandTotal = Math.round(taxableAmount + totalGst);
    const advancePaid = Math.max(0, Number(form.advancePaidRupees || 0));
    const balanceDue = Math.max(0, grandTotal - advancePaid);

    const mealBadges = mealEntries.map(m => ({
      label: m.label,
      status: m.cfg.status
    }));

    return {
      lines,
      grossSubtotal,
      discount,
      taxableAmount,
      effectiveTariffPerRoomNight,
      gstPercent,
      cgst,
      sgst,
      totalGst,
      grandTotal,
      advancePaid,
      balanceDue,
      mealBadges
    };
  }, [form, nights, roomsCount, totalGuests]);

  const hideGst = form.gstMode === "0";

  const invoiceHtml = useMemo(() => {
    const accent = brandColor || "#14307a";
    const resolvedDocTitle = hideGst && form.docTitle === "TAX INVOICE" ? "INVOICE" : form.docTitle;
    const fullLogoUrl = logoUrl
      ? logoUrl.startsWith("http") || logoUrl.startsWith("data:")
        ? logoUrl
        : `${window.location.origin}${logoUrl}`
      : "";

    const mealChipsHtml = calc.mealBadges
      .map(m => {
        const bg =
          m.status === "included"
            ? "#ecfdf5;color:#065f46;border:1px solid #a7f3d0"
            : m.status === "extra"
            ? "#eff6ff;color:#1e40af;border:1px solid #bfdbfe"
            : "#f8fafc;color:#64748b;border:1px solid #e2e8f0";
        const tag = m.status === "included" ? "Included" : m.status === "extra" ? "Add-on" : "Not Included";
        return `<span style="display:inline-block;padding:3px 9px;border-radius:999px;font-size:10px;font-weight:700;margin-right:6px;background:${bg}">${escapeHtml(m.label)}: ${tag}</span>`;
      })
      .join("");

    const rowsHtml = calc.lines
      .map(
        (ln, i) => `
        <tr style="border-bottom:1px solid #e7e2d8;${i % 2 === 1 ? "background:#fcfaf6;" : ""}">
          <td style="padding:10px 8px;vertical-align:top;">
            <div style="font-weight:700;color:#1e293b;font-size:12px;">${escapeHtml(ln.title)}</div>
            <div style="color:#64748b;font-size:10.5px;margin-top:2px;">${escapeHtml(ln.subtitle)}</div>
          </td>
          <td style="padding:10px 8px;text-align:center;font-size:11.5px;color:#334155;">${escapeHtml(ln.qty)}</td>
          <td style="padding:10px 8px;text-align:right;font-size:11.5px;color:#334155;">${ln.qty === "Included" ? "—" : escapeHtml(fmtINR(ln.rate))}</td>
          <td style="padding:10px 8px;text-align:right;font-weight:700;font-size:12px;color:#0f172a;">${ln.qty === "Included" ? "Included" : escapeHtml(fmtINR(ln.amount))}</td>
        </tr>`
      )
      .join("");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(form.invoiceNumber)} - ${escapeHtml(displayName)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #1e293b;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      max-width: 794px;
      margin: 0 auto;
      padding: 24px 28px;
      border: 1px solid #e2dccf;
      border-top: 6px solid ${accent};
      background: #ffffff;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <!-- Header -->
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #e7e2d8;padding-bottom:16px;margin-bottom:16px;gap:16px;">
      <div style="display:flex;align-items:flex-start;gap:12px;">
        ${fullLogoUrl ? `<img src="${escapeHtml(fullLogoUrl)}" alt="Logo" style="width:56px;height:56px;object-fit:contain;border-radius:10px;border:1px solid #e2dccf;padding:3px;" />` : ""}
        <div>
          <div style="font-size:20px;font-weight:800;color:${accent};letter-spacing:0.3px;">${escapeHtml(hotelName)}</div>
          <div style="font-size:11px;color:#64748b;font-style:italic;margin-top:2px;">${escapeHtml(tagline)}</div>
          <div style="font-size:11px;color:#475569;margin-top:5px;">${escapeHtml(address)}</div>
          <div style="font-size:11px;color:#475569;margin-top:2px;">Phone: ${escapeHtml(phones)} · Email: ${escapeHtml(email)}</div>
          ${!hideGst && gstin ? `<div style="font-size:11px;font-weight:700;color:#0f172a;margin-top:2px;">GSTIN: ${escapeHtml(gstin)}</div>` : ""}
        </div>
      </div>
      <div style="text-align:right;min-width:190px;">
        <div style="display:inline-block;background:${accent};color:#fff;padding:5px 12px;border-radius:6px;font-size:12px;font-weight:800;letter-spacing:0.8px;">
          ${escapeHtml(resolvedDocTitle)}
        </div>
        <div style="margin-top:8px;font-size:12px;font-weight:700;color:#0f172a;">#${escapeHtml(form.invoiceNumber)}</div>
        <div style="font-size:11px;color:#475569;margin-top:2px;">Date: ${escapeHtml(form.invoiceDate)}</div>
        <div style="font-size:10.5px;color:#475569;margin-top:2px;text-transform:uppercase;font-weight:700;">
          ${form.bookingKind === "group" ? "Group / Package Plan" : "Individual Booking"}
        </div>
      </div>
    </div>

    <!-- Guest & Stay Cards -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px;">
      <div style="background:#faf7f2;border:1px solid #e7e2d8;border-radius:10px;padding:12px;">
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;color:${accent};margin-bottom:6px;">Billed To</div>
        ${
          form.isCompanyBilling && form.companyName
            ? `<div style="font-size:13px;font-weight:800;color:#0f172a;">${escapeHtml(form.companyName)}</div>
               ${!hideGst && form.companyGstin ? `<div style="font-size:11px;font-weight:700;color:#334155;margin-top:2px;">GSTIN: ${escapeHtml(form.companyGstin)}</div>` : ""}
               <div style="font-size:11.5px;color:#334155;margin-top:3px;">Attn: ${escapeHtml(form.customerName || "Guest")}</div>`
            : `<div style="font-size:13px;font-weight:800;color:#0f172a;">${escapeHtml(form.customerName || "Valued Guest")}</div>`
        }
        ${form.groupName ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Group: <strong>${escapeHtml(form.groupName)}</strong></div>` : ""}
        ${form.customerPhone ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Phone: ${escapeHtml(form.customerPhone)}</div>` : ""}
        ${form.customerEmail ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Email: ${escapeHtml(form.customerEmail)}</div>` : ""}
        ${form.customerAddress ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(form.customerAddress)}</div>` : ""}
      </div>

      <div style="background:#faf7f2;border:1px solid #e7e2d8;border-radius:10px;padding:12px;">
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;color:${accent};margin-bottom:6px;">Stay & Plan Summary</div>
        <div style="font-size:11.5px;color:#1e293b;"><strong>Check-In:</strong> ${escapeHtml(form.checkInDate)} &nbsp;→&nbsp; <strong>Check-Out:</strong> ${escapeHtml(form.checkOutDate)}</div>
        <div style="font-size:11.5px;color:#1e293b;margin-top:4px;"><strong>Duration:</strong> ${nights} Night(s) · <strong>Rooms:</strong> ${roomsCount} (${escapeHtml(form.roomDescription || "Standard")})</div>
        <div style="font-size:11.5px;color:#1e293b;margin-top:4px;"><strong>Guests:</strong> ${totalGuests} (${form.adultsCount} Adults, ${form.childrenCount} Children)</div>
        <div style="font-size:10.5px;color:#64748b;margin-top:4px;">Standard Check-Out Time: ${escapeHtml(checkoutTime)}</div>
      </div>
    </div>

    <!-- Meal Inclusion Strip -->
    <div style="margin-bottom:14px;padding:8px 10px;background:#ffffff;border:1px dashed #cbd5e1;border-radius:8px;">
      <span style="font-size:10.5px;font-weight:800;color:#334155;margin-right:8px;">MEAL PLAN:</span>
      ${mealChipsHtml}
    </div>

    <!-- Line Items Table -->
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px;">
      <thead>
        <tr style="background:${accent};color:#ffffff;">
          <th style="padding:9px 8px;text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;">Description</th>
          <th style="padding:9px 8px;text-align:center;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;">Qty / Plan</th>
          <th style="padding:9px 8px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;">Rate</th>
          <th style="padding:9px 8px;text-align:right;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <!-- Totals & Tax Summary -->
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:20px;margin-top:8px;">
      <div style="flex:1;font-size:10.5px;color:#475569;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;">
        <div style="font-weight:800;color:#0f172a;margin-bottom:4px;">${hideGst ? "Booking Notes" : "GST & Booking Notes"}</div>
        ${
          hideGst
            ? `<div style="color:#334155;">Standard hospitality invoice (Without GST).</div>`
            : `<div>• GST Slab Applied: <strong>${calc.gstPercent}%</strong> (${calc.gstPercent > 0 ? `CGST ${calc.gstPercent / 2}% + SGST ${calc.gstPercent / 2}%` : "Exempt"})</div>
               <div style="margin-top:2px;">• Effective Room Tariff: <strong>${escapeHtml(fmtINR(calc.effectiveTariffPerRoomNight))}/room/night</strong> ${form.gstMode === "auto" ? (calc.effectiveTariffPerRoomNight > 7000 ? "(> ₹7,000 → 18% GST)" : "(≤ ₹7,000 → 5% GST)") : "(Manual Override)"}</div>`
        }
        ${form.notes ? `<div style="margin-top:6px;color:#334155;">${escapeHtml(form.notes)}</div>` : ""}
      </div>

      <div style="width:270px;border:1px solid #e2dccf;border-radius:10px;padding:12px;background:#faf7f2;">
        <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:5px;">
          <span>Subtotal</span>
          <strong>${escapeHtml(fmtINR(calc.grossSubtotal))}</strong>
        </div>
        ${
          calc.discount > 0
            ? `<div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:5px;color:#059669;">
                <span>Discount</span>
                <strong>- ${escapeHtml(fmtINR(calc.discount))}</strong>
              </div>`
            : ""
        }
        ${
          !hideGst
            ? `<div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:5px;">
                 <span>Taxable Value</span>
                 <strong>${escapeHtml(fmtINR(calc.taxableAmount))}</strong>
               </div>
               <div style="display:flex;justify-content:space-between;font-size:11px;color:#475569;margin-bottom:3px;">
                 <span>CGST (${calc.gstPercent / 2}%)</span>
                 <span>${escapeHtml(fmtINR(calc.cgst))}</span>
               </div>
               <div style="display:flex;justify-content:space-between;font-size:11px;color:#475569;margin-bottom:7px;">
                 <span>SGST (${calc.gstPercent / 2}%)</span>
                 <span>${escapeHtml(fmtINR(calc.sgst))}</span>
               </div>`
            : ""
        }
        <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;color:${accent};border-top:2px solid #cbd5e1;padding-top:7px;">
          <span>Grand Total</span>
          <span>${escapeHtml(fmtINR(calc.grandTotal))}</span>
        </div>
        ${
          calc.advancePaid > 0
            ? `<div style="display:flex;justify-content:space-between;font-size:11.5px;color:#059669;margin-top:6px;">
                <span>Advance Paid</span>
                <strong>${escapeHtml(fmtINR(calc.advancePaid))}</strong>
              </div>
              <div style="display:flex;justify-content:space-between;font-size:12.5px;font-weight:800;color:#b45309;margin-top:3px;">
                <span>Balance Due</span>
                <span>${escapeHtml(fmtINR(calc.balanceDue))}</span>
              </div>`
            : ""
        }
      </div>
    </div>

    <!-- Footer -->
    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:24px;padding-top:12px;border-top:1px solid #e7e2d8;font-size:10.5px;color:#64748b;">
      <div>
        Thank you for choosing <strong>${escapeHtml(displayName)}</strong>!<br/>
        This is a computer-generated ${escapeHtml(resolvedDocTitle.toLowerCase())}.
      </div>
      <div style="text-align:right;">
        <div style="height:28px;"></div>
        <div style="border-top:1px solid #94a3b8;padding-top:3px;font-weight:700;color:#334155;">Authorized Signatory</div>
      </div>
    </div>
  </div>
</body>
</html>`;
  }, [form, hideGst, calc, nights, roomsCount, totalGuests, hotelName, displayName, tagline, address, phones, email, gstin, checkoutTime, brandColor, logoUrl]);

  const buildShareText = () => {
    const shareDocTitle = hideGst && form.docTitle === "TAX INVOICE" ? "INVOICE" : form.docTitle;
    const mealText = calc.mealBadges
      .map(m => `${m.label}: ${m.status === "included" ? "Included" : m.status === "extra" ? "Add-on" : "No"}`)
      .join(" | ");
    return [
      `*${displayName} — ${shareDocTitle}*`,
      `Invoice #: ${form.invoiceNumber} (${form.invoiceDate})`,
      `Guest: ${form.customerName || "Valued Guest"}${form.groupName ? ` (${form.groupName})` : ""}`,
      `Stay: ${form.checkInDate} to ${form.checkOutDate} (${nights} Night${nights > 1 ? "s" : ""})`,
      `Rooms & Guests: ${roomsCount} Room(s) (${form.roomDescription}) · ${totalGuests} Guest(s)`,
      `Meals: ${mealText}`,
      ...(hideGst
        ? [`Sub-total: ${fmtINR(calc.taxableAmount)}`]
        : [`Taxable Amount: ${fmtINR(calc.taxableAmount)}`, `GST (${calc.gstPercent}%): ${fmtINR(calc.totalGst)}`]),
      `*Grand Total: ${fmtINR(calc.grandTotal)}*`,
      calc.advancePaid > 0 ? `Advance Paid: ${fmtINR(calc.advancePaid)} | Balance Due: ${fmtINR(calc.balanceDue)}` : "",
      `Contact: ${phones}`
    ]
      .filter(Boolean)
      .join("\n");
  };

  const handleSaveSnapshot = () => {
    const snap: SavedInvoiceSnapshot = {
      id: `snap_${Date.now()}`,
      invoiceNumber: form.invoiceNumber,
      createdAt: new Date().toISOString(),
      bookingKind: form.bookingKind,
      customerName: form.customerName || form.companyName || "Guest",
      grandTotalRupees: calc.grandTotal,
      payload: form
    };
    const next = [snap, ...savedList.filter(s => s.invoiceNumber !== form.invoiceNumber)].slice(0, 20);
    setSavedList(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {}
    setStatusMsg(`Invoice ${form.invoiceNumber} saved locally (does NOT affect hotel revenue).`);
    setTimeout(() => setStatusMsg(null), 3500);
  };

  const handlePrint = () => {
    handleSaveSnapshot();
    const win = window.open("", "_blank", "width=900,height=780");
    if (win) {
      win.document.open();
      win.document.write(invoiceHtml);
      win.document.close();
      setTimeout(() => {
        win.focus();
        win.print();
      }, 300);
    } else if (previewIframeRef.current?.contentWindow) {
      previewIframeRef.current.contentWindow.focus();
      previewIframeRef.current.contentWindow.print();
    }
  };

  const handleDownloadPdf = async () => {
    handleSaveSnapshot();
    setDownloadingPdf(true);
    try {
      const res = await fetch("/api/v1/printing/render-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          html: invoiceHtml,
          filename: `${form.invoiceNumber || "CoastalView-Confirmation"}.pdf`,
          format: "A4"
        })
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${form.invoiceNumber || "CoastalView-Confirmation"}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setStatusMsg("PDF downloaded!");
        setTimeout(() => setStatusMsg(null), 3000);
        return;
      }
      // Fallback to print-to-PDF if headless Chromium is unavailable on host
      handlePrint();
    } catch {
      handlePrint();
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadHtml = () => {
    handleSaveSnapshot();
    const blob = new Blob([invoiceHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${form.invoiceNumber || "CoastalView-Confirmation"}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleWhatsAppShare = () => {
    handleSaveSnapshot();
    const messageText = buildShareText();
    void dispatchClickToWhatsApp({
      recipientMobile: form.customerPhone || "",
      recipientName: form.customerName || "Guest",
      templateKey: "invoice",
      placeholders: {
        invoice_number: form.invoiceNumber,
        amount: String(Math.round(calc.grandTotal || 0))
      },
      messageText
    });
  };

  const handleEmailSend = () => {
    handleSaveSnapshot();
    const subject = encodeURIComponent(`${displayName} - ${form.docTitle} (${form.invoiceNumber})`);
    const body = encodeURIComponent(buildShareText().replace(/\*/g, ""));
    window.location.href = `mailto:${encodeURIComponent(form.customerEmail || "")}?subject=${subject}&body=${body}`;
  };

  const handleNativeShare = async () => {
    handleSaveSnapshot();
    const text = buildShareText().replace(/\*/g, "");
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${displayName} - ${form.invoiceNumber}`,
          text
        });
        return;
      } catch {}
    }
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopyText = async () => {
    await navigator.clipboard.writeText(buildShareText().replace(/\*/g, ""));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-gradient-to-r from-[#14307a] to-[#1e40af] text-white p-4 rounded-2xl shadow-md">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-300" />
            <h1 className="text-lg font-extrabold tracking-tight">Invoice Generator (Confirmation & Proforma)</h1>
          </div>
          <p className="text-xs text-blue-100 mt-1">
            Standalone invoice studio — creates <strong>no check-in, no reservation, and zero effect on Revenue / P&L</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistory(!showHistory)}
            className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold flex items-center gap-1.5"
          >
            <History className="w-3.5 h-3.5" /> Recent ({savedList.length})
          </button>
          <button
            type="button"
            onClick={() => setForm(createInitialForm())}
            className="px-3 py-1.5 rounded-xl bg-white text-[#14307a] hover:bg-blue-50 text-xs font-bold flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> New Invoice
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-bold">
          {statusMsg}
        </div>
      )}

      {showHistory && (
        <Card className="p-3 bg-slate-50 border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-700">Recent Standalone Invoices (Browser History Only)</span>
            {savedList.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSavedList([]);
                  localStorage.removeItem(STORAGE_KEY);
                }}
                className="text-[11px] font-bold text-rose-600 hover:underline"
              >
                Clear History
              </button>
            )}
          </div>
          {savedList.length === 0 ? (
            <div className="text-xs text-slate-500">No saved standalone invoices yet.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {savedList.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setForm(item.payload);
                    setShowHistory(false);
                  }}
                  className="text-left p-2.5 bg-white border border-slate-200 hover:border-blue-400 rounded-xl text-xs"
                >
                  <div className="font-bold text-[#14307a]">{item.invoiceNumber}</div>
                  <div className="text-slate-700 truncate">{item.customerName}</div>
                  <div className="text-[11px] text-slate-500 flex justify-between mt-1">
                    <span className="uppercase">{item.bookingKind}</span>
                    <strong className="text-emerald-700">{fmtINR(item.grandTotalRupees)}</strong>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT: Builder Form */}
        <div className="xl:col-span-5 space-y-3">
          <Card className="p-4 space-y-3">
            {/* Mode Tabs: Individual vs Group */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setForm({ ...form, bookingKind: "individual" })}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition ${
                  form.bookingKind === "individual"
                    ? "bg-[#14307a] text-white border-[#14307a]"
                    : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                }`}
              >
                <User className="w-4 h-4" /> Individual Invoice
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, bookingKind: "group", roomsCount: Math.max(2, form.roomsCount) })}
                className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition ${
                  form.bookingKind === "group"
                    ? "bg-[#14307a] text-white border-[#14307a]"
                    : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                }`}
              >
                <Users className="w-4 h-4" /> Group / Package Invoice
              </button>
            </div>

            {/* Document Header Info */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Invoice Type</label>
                <select
                  value={form.docTitle}
                  onChange={e => setForm({ ...form, docTitle: e.target.value as DocTitleType })}
                  className="w-full p-2 text-xs border border-slate-300 rounded-xl bg-white"
                >
                  <option value="CONFIRMATION INVOICE">Confirmation Invoice</option>
                  <option value="PROFORMA INVOICE">Proforma Invoice</option>
                  <option value="BOOKING QUOTATION">Booking Quotation</option>
                  <option value="TAX INVOICE">Tax Invoice (Estimate)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Invoice No.</label>
                <input
                  type="text"
                  value={form.invoiceNumber}
                  onChange={e => setForm({ ...form, invoiceNumber: e.target.value })}
                  className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Date</label>
                <input
                  type="date"
                  value={form.invoiceDate}
                  onChange={e => setForm({ ...form, invoiceDate: e.target.value })}
                  className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                />
              </div>
            </div>

            {/* Guest / Group Details */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-xs font-extrabold text-[#14307a]">Guest / Billing Details</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder={form.bookingKind === "group" ? "Lead Guest / Contact Name *" : "Guest Name *"}
                  value={form.customerName}
                  onChange={e => setForm({ ...form, customerName: e.target.value })}
                  className="p-2 text-xs border border-slate-300 rounded-xl"
                />
                <input
                  type="tel"
                  placeholder="Phone / WhatsApp (e.g. 9876543210)"
                  value={form.customerPhone}
                  onChange={e => setForm({ ...form, customerPhone: e.target.value })}
                  className="p-2 text-xs border border-slate-300 rounded-xl"
                />
                <input
                  type="email"
                  placeholder="Email Address"
                  value={form.customerEmail}
                  onChange={e => setForm({ ...form, customerEmail: e.target.value })}
                  className="p-2 text-xs border border-slate-300 rounded-xl"
                />
                {form.bookingKind === "group" ? (
                  <input
                    type="text"
                    placeholder="Group / Tour Name"
                    value={form.groupName}
                    onChange={e => setForm({ ...form, groupName: e.target.value })}
                    className="p-2 text-xs border border-slate-300 rounded-xl"
                  />
                ) : (
                  <input
                    type="text"
                    placeholder="Guest Address / City"
                    value={form.customerAddress}
                    onChange={e => setForm({ ...form, customerAddress: e.target.value })}
                    className="p-2 text-xs border border-slate-300 rounded-xl"
                  />
                )}
              </div>
              {form.bookingKind === "group" && (
                <input
                  type="text"
                  placeholder="Billing Address"
                  value={form.customerAddress}
                  onChange={e => setForm({ ...form, customerAddress: e.target.value })}
                  className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                />
              )}
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isCompanyBilling}
                  onChange={e => setForm({ ...form, isCompanyBilling: e.target.checked })}
                />
                {hideGst ? "Add Company / Billing Organization" : "Add Company Name & GSTIN (B2B Bill)"}
              </label>
              {form.isCompanyBilling && (
                <div className={`grid grid-cols-1 ${hideGst ? "" : "sm:grid-cols-2"} gap-2`}>
                  <input
                    type="text"
                    placeholder="Company Name"
                    value={form.companyName}
                    onChange={e => setForm({ ...form, companyName: e.target.value })}
                    className="p-2 text-xs border border-slate-300 rounded-xl"
                  />
                  {!hideGst && (
                    <input
                      type="text"
                      placeholder="Customer GSTIN"
                      value={form.companyGstin}
                      onChange={e => setForm({ ...form, companyGstin: e.target.value.toUpperCase() })}
                      className="p-2 text-xs border border-slate-300 rounded-xl"
                    />
                  )}
                </div>
              )}
            </div>

            {/* Stay, Rooms, Guests & Pricing Mode */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-xs font-extrabold text-[#14307a]">Rooms, Guests & Plan</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Check-In</label>
                  <input
                    type="date"
                    value={form.checkInDate}
                    onChange={e => setForm({ ...form, checkInDate: e.target.value })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Check-Out</label>
                  <input
                    type="date"
                    value={form.checkOutDate}
                    onChange={e => setForm({ ...form, checkOutDate: e.target.value })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Rooms</label>
                  <input
                    type="number"
                    min={1}
                    value={form.roomsCount}
                    onChange={e => setForm({ ...form, roomsCount: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Room Type</label>
                  <input
                    type="text"
                    value={form.roomDescription}
                    onChange={e => setForm({ ...form, roomDescription: e.target.value })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                    placeholder="Sea View Room"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Adults</label>
                  <input
                    type="number"
                    min={1}
                    value={form.adultsCount}
                    onChange={e => setForm({ ...form, adultsCount: Math.max(1, Number(e.target.value) || 1) })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Children</label>
                  <input
                    type="number"
                    min={0}
                    value={form.childrenCount}
                    onChange={e => setForm({ ...form, childrenCount: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Pricing Basis</label>
                  <select
                    value={form.pricingMode}
                    onChange={e => setForm({ ...form, pricingMode: e.target.value as PricingMode })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="per_room">Per Room / Night</option>
                    <option value="per_person">Per Person / Night</option>
                    <option value="full_package">Full Package (Total)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                    {form.pricingMode === "per_room"
                      ? "Rate / Room (₹)"
                      : form.pricingMode === "per_person"
                      ? "Rate / Person (₹)"
                      : "Package Total (₹)"}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.baseRateRupees}
                    onChange={e => setForm({ ...form, baseRateRupees: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl font-bold"
                  />
                </div>
              </div>
            </div>

            {/* Meals Included / Add-on */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-xs font-extrabold text-[#14307a]">Meals Plan (Breakfast · Lunch · Dinner)</div>
              {(["breakfast", "lunch", "dinner"] as const).map(mealKey => {
                const meal = form[mealKey];
                const label = mealKey.charAt(0).toUpperCase() + mealKey.slice(1);
                return (
                  <div key={mealKey} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2 rounded-xl border border-slate-200">
                    <div className="col-span-3 text-xs font-bold text-slate-800">{label}</div>
                    <div className="col-span-4">
                      <select
                        value={meal.status}
                        onChange={e =>
                          setForm({
                            ...form,
                            [mealKey]: { ...meal, status: e.target.value as MealStatus }
                          })
                        }
                        className="w-full p-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="included">Included</option>
                        <option value="not_included">Not Included</option>
                        <option value="extra">Add-on Charge</option>
                      </select>
                    </div>
                    {meal.status === "extra" ? (
                      <>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min={0}
                            value={meal.rateRupees}
                            onChange={e =>
                              setForm({
                                ...form,
                                [mealKey]: { ...meal, rateRupees: Math.max(0, Number(e.target.value) || 0) }
                              })
                            }
                            className="w-full p-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                            placeholder="₹"
                          />
                        </div>
                        <div className="col-span-3">
                          <select
                            value={meal.rateBasis}
                            onChange={e =>
                              setForm({
                                ...form,
                                [mealKey]: { ...meal, rateBasis: e.target.value as "per_person_day" | "flat" }
                              })
                            }
                            className="w-full p-1.5 text-[11px] border border-slate-300 rounded-lg bg-white"
                          >
                            <option value="per_person_day">/person/day</option>
                            <option value="flat">Flat total</option>
                          </select>
                        </div>
                      </>
                    ) : (
                      <div className="col-span-5 text-[11px] text-slate-500">
                        {meal.status === "included" ? "Shown as Included (₹0 extra)" : "Excluded from invoice"}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Extra Items */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#14307a]">Extra Items / Services</span>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      extras: [...form.extras, { id: `ex_${Date.now()}`, description: "", amountRupees: 0 }]
                    })
                  }
                  className="text-xs font-bold text-blue-700 hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Item
                </button>
              </div>
              {form.extras.map((ex, idx) => (
                <div key={ex.id} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    placeholder="Item description (e.g. Extra Bed, Cab)"
                    value={ex.description}
                    onChange={e => {
                      const next = [...form.extras];
                      next[idx] = { ...ex, description: e.target.value };
                      setForm({ ...form, extras: next });
                    }}
                    className="col-span-7 p-2 text-xs border border-slate-300 rounded-xl"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="₹"
                    value={ex.amountRupees}
                    onChange={e => {
                      const next = [...form.extras];
                      next[idx] = { ...ex, amountRupees: Math.max(0, Number(e.target.value) || 0) };
                      setForm({ ...form, extras: next });
                    }}
                    className="col-span-4 p-2 text-xs border border-slate-300 rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, extras: form.extras.filter(x => x.id !== ex.id) })}
                    className="col-span-1 text-rose-600 flex justify-center"
                    title="Remove"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* GST Rule, Discount & Advance */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <GstToggleControl
                value={form.gstMode}
                onChange={val => setForm({ ...form, gstMode: val as GstMode })}
                label="Invoice GST Option (With GST / Without GST)"
                compact
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Discount (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.discountRupees}
                    onChange={e => setForm({ ...form, discountRupees: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Advance Paid (₹)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.advancePaidRupees}
                    onChange={e => setForm({ ...form, advancePaidRupees: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full p-2 text-xs border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between">
                <span>
                  Active GST: <strong>{calc.gstPercent}%</strong> (Room tariff:{" "}
                  <strong>{fmtINR(calc.effectiveTariffPerRoomNight)}/room/night</strong>)
                </span>
                <span className="font-extrabold text-[#14307a] text-xs">Total: {fmtINR(calc.grandTotal)}</span>
              </div>

              <input
                type="text"
                placeholder="Footer notes / Terms"
                value={form.notes}
                onChange={e => setForm({ ...form, notes: e.target.value })}
                className="w-full p-2 text-xs border border-slate-300 rounded-xl"
              />
            </div>

            <Button type="button" variant="primary" className="w-full" onClick={handleSaveSnapshot}>
              <FileText className="w-4 h-4 mr-1.5" /> Generate & Save Invoice Snapshot
            </Button>
          </Card>
        </div>

        {/* RIGHT: Live Preview & Share/Download/Print Actions */}
        <div className="xl:col-span-7 space-y-3">
          <Card className="p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200">
              <div className="text-xs font-extrabold text-[#14307a]">Live A4 Invoice Preview</div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" onClick={handlePrint}>
                  <Printer className="w-3.5 h-3.5 mr-1" /> Print
                </Button>
                <Button size="sm" variant="navy" onClick={handleDownloadPdf} disabled={downloadingPdf}>
                  <Download className="w-3.5 h-3.5 mr-1" /> {downloadingPdf ? "Generating..." : "Download PDF"}
                </Button>
                <Button size="sm" variant="secondary" onClick={handleDownloadHtml}>
                  <Download className="w-3.5 h-3.5 mr-1" /> HTML
                </Button>
                <Button size="sm" variant="secondary" onClick={handleWhatsAppShare}>
                  <Send className="w-3.5 h-3.5 mr-1" /> WhatsApp
                </Button>
                <Button size="sm" variant="secondary" onClick={handleEmailSend}>
                  <Mail className="w-3.5 h-3.5 mr-1" /> Email
                </Button>
                <Button size="sm" variant="secondary" onClick={handleNativeShare}>
                  <Share2 className="w-3.5 h-3.5 mr-1" /> Share
                </Button>
                <Button size="sm" variant="muted" onClick={handleCopyText}>
                  {copied ? <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                  {copied ? "Copied!" : "Copy"}
                </Button>
              </div>
            </div>

            <div className="bg-slate-100 rounded-xl p-2 border border-slate-200">
              <iframe
                ref={previewIframeRef}
                title="Invoice Preview"
                srcDoc={invoiceHtml}
                className="w-full h-[760px] bg-white rounded-lg border border-slate-200"
              />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
