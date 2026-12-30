import type { BillSectionGroup } from "../tax/tax-treatment.js";
import type { PrintInvoiceData } from "./invoice-types.js";
import { isWithoutGstInvoice } from "../tax/gst-rules.js";

function fmtParts(paise?: number | null): { rs: string; p: string } {
  if (paise === undefined || paise === null || isNaN(paise) || paise === 0) {
    return { rs: "—", p: "—" };
  }
  const isNeg = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const paiseRem = abs % 100;
  return {
    rs: (isNeg ? "-" : "") + rupees.toLocaleString("en-IN"),
    p: String(paiseRem).padStart(2, "0")
  };
}

function fmtRateInt(paise: number): string {
  if (paise === 0) return "0";
  return Math.floor(Math.abs(paise) / 100).toLocaleString("en-IN");
}

export function renderGroupedRowsTable(
  sections: BillSectionGroup[],
  gridBorder: string,
  sectionBg: string,
  compactMode = false,
  isA5 = false,
  hideGstDetails = false
): string {
  const pad = isA5 ? "4px 6px" : "6px 10px";
  const fontSz = isA5 ? "9.5px" : "11px";
  const subSz = isA5 ? "8px" : "9.5px";

  return sections
    .map(sec => {
      const headerRow = `
        <tr style="background: ${sectionBg};">
          <td colspan="5" style="padding: ${pad}; border-bottom: 1px solid ${gridBorder}; font-weight: 800; color: #0c3a68; font-size: ${fontSz}; text-transform: uppercase; letter-spacing: 0.04em;">
            ${sec.heading}
          </td>
        </tr>
      `;

      const itemRows = sec.items
        .map(it => {
          const rateStr = fmtRateInt(it.ratePercent >= 0 ? it.unitPricePaise : 0);
          const qtyStr = String(it.quantity).padStart(2, "0");
          const amtParts = fmtParts(it.taxablePaise);
          const hsnTag = !compactMode && !hideGstDetails && it.hsnSacCode ? `HSN/SAC: ${it.hsnSacCode}` : "";
          const mrpTag = !compactMode && it.mrpPaise ? `MRP: ₹${(it.mrpPaise / 100).toFixed(2)}` : "";
          const metaLine = [it.subtitle, hsnTag, mrpTag].filter(Boolean).join(" · ");
          return `
            <tr>
              <td style="padding: ${pad}; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; vertical-align: top;">
                <div style="font-weight: 700; color: #0f172a; font-size: ${fontSz}; line-height: 1.3;">${it.description}</div>
                ${metaLine ? `<div style="color: #475569; font-size: ${subSz}; margin-top: 1px;">${metaLine}</div>` : ""}
              </td>
              <td style="padding: ${pad}; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; vertical-align: middle; font-size: ${fontSz}; font-weight: 600;">
                ${rateStr}
              </td>
              <td style="padding: ${pad}; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: center; vertical-align: middle; font-size: ${fontSz}; font-weight: 600;">
                ${qtyStr}
              </td>
              <td style="padding: ${pad}; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; vertical-align: middle; font-size: ${fontSz}; font-weight: 600;">
                ${amtParts.rs}
              </td>
              <td style="padding: ${pad}; border-bottom: 1px solid ${gridBorder}; text-align: center; vertical-align: middle; font-size: ${fontSz}; font-weight: 600;">
                ${amtParts.p}
              </td>
            </tr>
          `;
        })
        .join("");

      const subParts = fmtParts(sec.subtotalTaxablePaise);
      const subRow = `
        <tr style="background: #f8fafc;">
          <td colspan="3" style="padding: ${pad}; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-weight: 700; font-size: ${subSz}; color: #334155;">
            Sub-total — ${sec.heading}
          </td>
          <td style="padding: ${pad}; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-weight: 700; font-size: ${fontSz};">
            ${subParts.rs}
          </td>
          <td style="padding: ${pad}; border-bottom: 1px solid ${gridBorder}; text-align: center; font-weight: 700; font-size: ${fontSz};">
            ${subParts.p}
          </td>
        </tr>
      `;

      const taxRows = compactMode
        ? ""
        : sec.taxByRate
            .filter(tb => tb.ratePercent > 0)
            .map(tb => {
              const cgstP = fmtParts(tb.cgstPaise);
              const sgstP = fmtParts(tb.sgstPaise);
              return `
                <tr>
                  <td colspan="3" style="padding: 3px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: ${subSz}; color: #475569;">
                    CGST @ ${tb.cgstPercent}% (${sec.heading})
                  </td>
                  <td style="padding: 3px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: ${subSz};">
                    ${cgstP.rs}
                  </td>
                  <td style="padding: 3px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: ${subSz};">
                    ${cgstP.p}
                  </td>
                </tr>
                <tr>
                  <td colspan="3" style="padding: 3px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: ${subSz}; color: #475569;">
                    SGST @ ${tb.sgstPercent}% (${sec.heading})
                  </td>
                  <td style="padding: 3px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: ${subSz};">
                    ${sgstP.rs}
                  </td>
                  <td style="padding: 3px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: ${subSz};">
                    ${sgstP.p}
                  </td>
                </tr>
              `;
            })
            .join("");

      return headerRow + itemRows + subRow + taxRows;
    })
    .join("");
}

export function renderGroupedExtrasNotice(data: PrintInvoiceData): string {
  const hideGstDetails = isWithoutGstInvoice(data);
  const parts: string[] = [];
  const exemptTotal = (data.exemptValuePaise || 0) + (data.nilRatedValuePaise || 0);
  if (!hideGstDetails && exemptTotal > 0) {
    parts.push(`Exempt / Nil-Rated Value: ₹${(exemptTotal / 100).toFixed(2)}`);
  }
  if (!hideGstDetails && (data.nonGstValuePaise || 0) > 0) {
    parts.push(`Non-GST Pass-Through Value: ₹${((data.nonGstValuePaise || 0) / 100).toFixed(2)}`);
  }
  if ((data.serviceChargePaise || 0) > 0) {
    parts.push(`Service Charge: ₹${((data.serviceChargePaise || 0) / 100).toFixed(2)}`);
  }
  if ((data.tipPaise || 0) > 0) {
    parts.push(`Tip (Untaxed): ₹${((data.tipPaise || 0) / 100).toFixed(2)}`);
  }
  if (data.linkedDocumentNumbers && data.linkedDocumentNumbers.length > 0) {
    parts.push(`Linked Document(s): ${data.linkedDocumentNumbers.join(", ")}`);
  }
  if (parts.length === 0) return "";
  return `<div style="margin-top: 6px; padding: 5px 8px; background: #f8fafc; border: 1px solid #cbd5e1; font-size: 9.5px; color: #334155;">${parts.join(" · ")}</div>`;
}

export function renderGroupedRows80mm(
  sections: BillSectionGroup[],
  compactMode = false,
  linkedDocumentNumbers?: string[],
  hideGstDetails = false
): string {
  const secHtml = sections
    .map(sec => {
      const itemsHtml = sec.items
        .map(it => {
          const rateRs = (it.unitPricePaise / 100).toFixed(2);
          const amtRs = (it.taxablePaise / 100).toFixed(2);
          return `
            <div style="margin-bottom: 4px; border-bottom: 1px dotted #ccc; padding-bottom: 2px;">
              <div style="font-weight: bold; font-size: 10.5px;">${it.description}</div>
              ${!compactMode && !hideGstDetails && it.hsnSacCode ? `<div style="font-size: 9px; color: #555;">HSN/SAC: ${it.hsnSacCode}</div>` : ""}
              <div style="display: flex; justify-content: space-between; font-size: 10px;">
                <span>${it.quantity} x ₹${rateRs}</span>
                <span style="font-weight: bold;">₹${amtRs}</span>
              </div>
            </div>
          `;
        })
        .join("");

      const secTaxHtml = compactMode
        ? ""
        : sec.taxByRate
            .filter(tb => tb.ratePercent > 0)
            .map(
              tb => `
                <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: #333;">
                  <span>CGST @ ${tb.cgstPercent}%</span><span>₹${(tb.cgstPaise / 100).toFixed(2)}</span>
                </div>
                <div style="display: flex; justify-content: space-between; font-size: 9.5px; color: #333;">
                  <span>SGST @ ${tb.sgstPercent}%</span><span>₹${(tb.sgstPaise / 100).toFixed(2)}</span>
                </div>
              `
            )
            .join("");

      return `
        <div style="margin-top: 6px; margin-bottom: 4px;">
          <div style="font-weight: bold; font-size: 10px; text-transform: uppercase; background: #eee; padding: 2px 4px; border-top: 1px solid #000; border-bottom: 1px solid #000;">
            ${sec.heading}
          </div>
          ${itemsHtml}
          <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: bold; margin-top: 2px;">
            <span>Section Subtotal</span>
            <span>₹${(sec.subtotalTaxablePaise / 100).toFixed(2)}</span>
          </div>
          ${secTaxHtml}
        </div>
      `;
    })
    .join("");

  const linkedNote =
    linkedDocumentNumbers && linkedDocumentNumbers.length > 0
      ? `<div style="font-size: 9.5px; margin-top: 4px; border-top: 1px dashed #000; padding-top: 3px;">Linked Bill: ${linkedDocumentNumbers.join(", ")}</div>`
      : "";

  return secHtml + linkedNote;
}
