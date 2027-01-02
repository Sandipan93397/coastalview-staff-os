import {
  calculateGroupedBillTax,
  GroupedBillTaxResult,
  GroupedTaxLineInput,
  PrintInvoiceData,
  TaxTreatment
} from "@coastal-view/shared";
import { db, InvoiceRecord, OrderRecord } from "../../db/client.js";

function getHotelPrintDetails() {
  return {
    name: db.getSettingValue<string>("hotel_name", "Hotel Coastal View Manage by Ani's"),
    tagline: db.getSettingValue<string>("property_tagline", "Coastal Hospitality, Effortless Operations"),
    address: db.getSettingValue<string>("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"),
    phones: db.getSettingValue<string>("contact_phone", "78120 27551, +91 96205 36361"),
    email: db.getSettingValue<string>("contact_email", "coastalviewbyanis@gmail.com"),
    gstin: db.getSettingValue<string>("gstin", "") || db.getSettingValue<string>("hotel_gstin", "19BDJPD6308M1Z9"),
    logoUrl: db.getSettingValue<string>("logo_url", "") || undefined,
    brandColor: db.getSettingValue<string>("invoice_brand_color", "#004767"),
    checkoutTime: db.getSettingValue<string>("checkout_time", "9:30 A.M.")
  };
}

export function resolveOrderLinesForTax(
  order: OrderRecord,
  options: { requireClassified?: boolean } = {}
): { lines: GroupedTaxLineInput[]; warnings: string[] } {
  const orderItems = db.getOrderItems(order.id).filter(i => !i.is_cancelled);
  const rules = db.getTaxTreatmentRuleSettings();
  const warnings: string[] = [];

  const grossItemsSum = orderItems.reduce(
    (sum, oi) => sum + (Number(oi.unit_price_paise || 0) * Math.max(1, Number(oi.quantity || 1))),
    0
  );
  const orderHasExclusiveTotals =
    Number(order.tax_paise || 0) > 0 &&
    Math.abs(Number(order.subtotal_paise || 0) - grossItemsSum) <= 5;

  const lines: GroupedTaxLineInput[] = orderItems.map(oi => {
    const anyOi = oi as any;
    const menuItem = db.findMenuItemById(oi.menu_item_id);
    const itemName = anyOi.item_name || anyOi.name || menuItem?.name || "Item";
    const treatment: TaxTreatment | null | undefined =
      anyOi.tax_treatment || (menuItem as any)?.tax_treatment || null;

    if (options.requireClassified && !treatment) {
      throw new Error(`UNCLASSIFIED_TAX_ITEM: '${itemName}' has no tax treatment configured.`);
    }

    const effectiveTreatment: TaxTreatment = treatment || "restaurant_service";
    const catId = anyOi.tax_category_id || menuItem?.tax_category_id || (
      effectiveTreatment === "goods_mrp"
        ? "goods_mrp_water"
        : effectiveTreatment === "exempt_nil"
        ? "exempt_nil"
        : effectiveTreatment === "non_gst_pass_through"
        ? "non_gst"
        : "restaurant_food"
    );

    const cat = db.getEffectiveTaxCategoryById(catId);
    const snapRate = typeof anyOi.tax_rate_percent === "number" ? anyOi.tax_rate_percent : undefined;
    const ratePercent =
      effectiveTreatment === "exempt_nil" || effectiveTreatment === "non_gst_pass_through"
        ? 0
        : snapRate !== undefined
        ? snapRate
        : cat
        ? cat.default_rate_percent
        : db.getEffectiveTaxRate(catId, oi.unit_price_paise);

    const mrpPaise = anyOi.mrp_paise ?? (menuItem as any)?.mrp_paise ?? null;
    if (effectiveTreatment === "goods_mrp" && mrpPaise && oi.unit_price_paise > mrpPaise) {
      warnings.push(
        `${itemName}: Selling ₹${(oi.unit_price_paise / 100).toFixed(2)} exceeds printed MRP ₹${(mrpPaise / 100).toFixed(2)} (TODO: CONFIRM WITH CA: legal metrology rules)`
      );
    }

    return {
      id: oi.id,
      description: itemName,
      taxTreatment: effectiveTreatment,
      taxCategoryId: catId,
      hsnSacCode: anyOi.hsn_sac_code || cat?.sac_code || "",
      ratePercent,
      unitPricePaise: oi.unit_price_paise,
      quantity: oi.quantity,
      isInclusive:
        effectiveTreatment === "goods_mrp"
          ? true
          : orderHasExclusiveTotals
          ? false
          : rules.guestPriceDisplayMode === "inclusive",
      mrpPaise,
      exemptReason: anyOi.exempt_reason || (menuItem as any)?.exempt_reason || null
    };
  });

  return { lines, warnings };
}

export function buildRestaurantBillBundle(
  order: OrderRecord,
  options: {
    compactMode?: boolean;
    requireClassified?: boolean;
    language?: "en" | "hi" | "both";
    serviceChargePaise?: number;
    tipPaise?: number;
    discountPaise?: number;
    splitCount?: number;
    roundingMode?: "none" | "nearest_rupee";
  } = {}
): {
  primary: PrintInvoiceData;
  secondary?: PrintInvoiceData;
  taxResult: GroupedBillTaxResult;
  warnings: string[];
} {
  const rules = db.getTaxTreatmentRuleSettings();
  const { lines, warnings } = resolveOrderLinesForTax(order, { requireClassified: options.requireClassified });
  const discountPaise =
    options.discountPaise !== undefined
      ? Math.max(0, Math.round(options.discountPaise))
      : Number((order as any).discount_paise || 0);
  const serviceChargePaise = options.serviceChargePaise ?? Number((order as any).service_charge_paise || 0);
  const tipPaise = options.tipPaise ?? Number((order as any).tip_paise || 0);
  const splitCount = options.splitCount && options.splitCount > 1 ? Math.floor(options.splitCount) : undefined;
  const kots = (db.data.kots || [])
    .filter((k: any) => k.order_id === order.id)
    .map((k: any) => String(k.kot_number || ""))
    .filter(Boolean);

  const distinctTreatments = Array.from(new Set(lines.map(l => l.taxTreatment!)));
  const splitTreatments = (rules.separateBillTreatments || []).filter(t => distinctTreatments.includes(t));
  const shouldSplit = splitTreatments.length > 0 && distinctTreatments.length > splitTreatments.length;

  const fullCalc = calculateGroupedBillTax({
    lines,
    discountPaise,
    serviceChargePaise,
    tipPaise,
    settings: rules,
    mode: "restaurant_bill",
    roundingMode: options.roundingMode || "nearest_rupee"
  });

  const hotel = getHotelPrintDetails();
  const destLabel = order.table_number
    ? `Table ${order.table_number}`
    : order.room_number
    ? `Room ${order.room_number}`
    : "Takeaway";
  const primaryBillNo = (order as any).bill_number || `RB-${order.id.slice(-8).toUpperCase()}`;
  const dateStr = new Date(order.created_at || Date.now()).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });

  const makePrintDoc = (
    billNo: string,
    calc: GroupedBillTaxResult,
    linkedNums?: string[],
    titleOverride?: string
  ): PrintInvoiceData => ({
    id: order.id,
    documentType: "restaurant_bill",
    documentTitle: titleOverride || "RESTAURANT BILL",
    invoiceNumber: billNo,
    invoiceDate: dateStr,
    hotel,
    customer: {
      name: order.guest_name || destLabel,
      address: destLabel
    },
    tableNumber: order.table_number || undefined,
    items: calc.lines.map(l => ({
      id: l.id,
      description: l.description,
      subtitle: l.subtitle,
      ratePaise: l.unitPricePaise,
      quantity: l.quantity,
      amountPaise: l.taxablePaise,
      taxRatePercent: l.ratePercent,
      hsnSacCode: l.hsnSacCode,
      taxTreatment: l.taxTreatment,
      mrpPaise: l.mrpPaise,
      exemptReason: l.exemptReason,
      category: "restaurant"
    })),
    subtotalPaise: calc.subtotalTaxablePaise,
    taxBreakdown: calc.taxSummaryByRate.map(t => ({
      ratePercent: t.ratePercent,
      cgstPercent: t.cgstPercent,
      sgstPercent: t.sgstPercent,
      cgstPaise: t.cgstPaise,
      sgstPaise: t.sgstPaise,
      taxableAmountPaise: t.taxablePaise,
      totalTaxPaise: t.totalTaxPaise
    })),
    roundOffPaise: calc.roundOffPaise,
    totalReceiptPaise: calc.grandTotalPaise,
    paymentMode: String(order.payment_status || "").startsWith("paid")
      ? `PAID${order.payment_mode ? ` (${String(order.payment_mode).toUpperCase()})` : ""}`
      : order.payment_status === "charged_to_room"
      ? "ROOM BILL"
      : "PENDING",
    language: options.language || "en",
    compactMode: Boolean(options.compactMode),
    groupedSections: calc.sections,
    linkedDocumentNumbers: linkedNums,
    exemptValuePaise: calc.exemptValuePaise,
    nilRatedValuePaise: calc.nilRatedValuePaise,
    nonGstValuePaise: calc.nonGstValuePaise,
    serviceChargePaise: calc.serviceChargePaise,
    tipPaise: calc.tipPaise,
    discountPaise: calc.discountPaise,
    kotNumbers: kots,
    splitCount
  });

  if (!shouldSplit) {
    return {
      primary: makePrintDoc(primaryBillNo, fullCalc),
      taxResult: fullCalc,
      warnings: [...warnings, ...fullCalc.warnings]
    };
  }

  // Split into primary (restaurant service/other) and secondary (separate-bill treatment e.g. goods_mrp)
  const secondaryLines = lines.filter(l => splitTreatments.includes(l.taxTreatment!));
  const primaryLines = lines.filter(l => !splitTreatments.includes(l.taxTreatment!));

  const secondaryCalc = calculateGroupedBillTax({
    lines: secondaryLines,
    discountPaise: 0,
    serviceChargePaise: 0,
    tipPaise: 0,
    settings: rules,
    mode: "restaurant_bill"
  });

  const primaryCalc = calculateGroupedBillTax({
    lines: primaryLines,
    discountPaise,
    serviceChargePaise,
    tipPaise,
    settings: rules,
    mode: "restaurant_bill"
  });

  const existingLinked = (order as any).linked_goods_bill_number as string | undefined;
  const secondaryBillNo = existingLinked || db.getNextSeparateBillNumber(rules.separateBillSeriesPrefix);
  if (!existingLinked) {
    (order as any).linked_goods_bill_number = secondaryBillNo;
    (order as any).bill_number = primaryBillNo;
    db.save();
  }

  return {
    primary: makePrintDoc(primaryBillNo, primaryCalc, [secondaryBillNo], "RESTAURANT BILL"),
    secondary: makePrintDoc(secondaryBillNo, secondaryCalc, [primaryBillNo], "PACKAGED GOODS BILL"),
    taxResult: fullCalc,
    warnings: [...warnings, ...fullCalc.warnings]
  };
}

export function attachGroupedSectionsToInvoicePrintData(
  invoice: InvoiceRecord,
  printData: PrintInvoiceData,
  compactMode = false
): { printData: PrintInvoiceData; taxResult: GroupedBillTaxResult } {
  const rules = db.getTaxTreatmentRuleSettings();
  const lines: GroupedTaxLineInput[] = (invoice.items || []).map((it: any) => {
    const desc = String(it.description || "");
    let treatment: TaxTreatment = it.taxTreatment;
    let sectionHint: "accommodation" | "services_extras" | undefined;

    if (!treatment) {
      if (it.category === "room" || /accommodation|room\s+\d+|stay|extra bed|early|late/i.test(desc)) {
        treatment = "restaurant_service";
        sectionHint = "accommodation";
      } else if (it.category === "service" || it.category === "extra") {
        treatment = "restaurant_service";
        sectionHint = "services_extras";
      } else {
        treatment = "restaurant_service";
      }
    } else if (it.category === "room") {
      sectionHint = "accommodation";
    } else if (it.category === "service" || it.category === "extra") {
      sectionHint = "services_extras";
    }

    return {
      id: it.id,
      description: desc,
      subtitle: it.subtext || it.subtitle,
      sectionHint,
      taxTreatment: treatment,
      hsnSacCode: it.hsnSacCode || it.sacCode || "",
      ratePercent: Number(it.taxRatePercent ?? 0),
      unitPricePaise: Number(it.ratePaise ?? 0),
      quantity: Number(it.quantity ?? 1),
      isInclusive: Boolean(it.isInclusive),
      mrpPaise: it.mrpPaise ?? null,
      exemptReason: it.exemptReason ?? null
    };
  });

  const taxResult = calculateGroupedBillTax({
    lines,
    discountPaise: Number((invoice as any).discount_paise || 0),
    serviceChargePaise: Number((invoice as any).service_charge_paise || 0),
    tipPaise: Number((invoice as any).tip_paise || 0),
    settings: rules,
    mode: "hotel_invoice"
  });

  printData.groupedSections = taxResult.sections;
  printData.compactMode = compactMode;
  printData.exemptValuePaise = taxResult.exemptValuePaise;
  printData.nilRatedValuePaise = taxResult.nilRatedValuePaise;
  printData.nonGstValuePaise = taxResult.nonGstValuePaise;
  printData.serviceChargePaise = taxResult.serviceChargePaise;
  printData.tipPaise = taxResult.tipPaise;

  return { printData, taxResult };
}

export function buildAccountantTaxTreatmentReport(fromDate?: string, toDate?: string) {
  const inRange = (iso?: string) => {
    if (!iso) return false;
    const ms = new Date(iso).getTime();
    const d = Number.isNaN(ms)
      ? iso.slice(0, 10)
      : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ms));
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const invoices = db
    .getInvoices()
    .filter(inv =>
      inv.status !== "cancelled" &&
      inv.status !== "voided" &&
      !db.isInvoiceExcludedFromReports(inv) &&
      inRange(inv.issued_at || inv.created_at)
    );
  const orders = db
    .getOrders()
    .filter(o =>
      o.status !== "cancelled" &&
      !(o as any).is_merged &&
      !o.stay_id &&
      !db.isOrderExcludedFromReports(o) &&
      inRange(o.created_at)
    );

  const byTreatment = new Map<
    string,
    { treatment: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalTaxPaise: number; grossPaise: number; count: number }
  >();
  const byRate = new Map<
    number,
    { ratePercent: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalTaxPaise: number }
  >();

  let exemptValuePaise = 0;
  let nilRatedValuePaise = 0;
  let nonGstValuePaise = 0;
  let totalDocumentValuePaise = 0;

  const addLine = (
    treatment: string,
    ratePercent: number,
    taxable: number,
    cgst: number,
    sgst: number,
    igst: number
  ) => {
    const totTax = cgst + sgst + igst;
    const tRec = byTreatment.get(treatment) || {
      treatment,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      grossPaise: 0,
      count: 0
    };
    tRec.taxablePaise += taxable;
    tRec.cgstPaise += cgst;
    tRec.sgstPaise += sgst;
    tRec.igstPaise += igst;
    tRec.totalTaxPaise += totTax;
    tRec.grossPaise += taxable + totTax;
    tRec.count += 1;
    byTreatment.set(treatment, tRec);

    const rRec = byRate.get(ratePercent) || {
      ratePercent,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0
    };
    rRec.taxablePaise += taxable;
    rRec.cgstPaise += cgst;
    rRec.sgstPaise += sgst;
    rRec.igstPaise += igst;
    rRec.totalTaxPaise += totTax;
    byRate.set(ratePercent, rRec);

    if (treatment === "exempt_nil") exemptValuePaise += taxable;
    else if (treatment === "non_gst_pass_through") nonGstValuePaise += taxable;
    else if (ratePercent === 0) nilRatedValuePaise += taxable;
  };

  for (const inv of invoices) {
    totalDocumentValuePaise += Number(inv.total_receipt_paise ?? inv.total_amount_paise ?? (inv as any).total_paise ?? 0);
    const { taxResult } = attachGroupedSectionsToInvoicePrintData(inv, {
      documentType: "tax_invoice",
      invoiceNumber: inv.invoice_number,
      invoiceDate: inv.issued_at || "",
      hotel: getHotelPrintDetails(),
      customer: { name: "Guest" },
      items: [],
      subtotalPaise: inv.subtotal_paise || 0,
      taxBreakdown: [],
      totalReceiptPaise: inv.total_amount_paise || 0
    });
    for (const l of taxResult.lines) {
      addLine(l.taxTreatment, l.ratePercent, l.taxablePaise, l.cgstPaise, l.sgstPaise, l.igstPaise);
    }
  }

  for (const ord of orders) {
    const { taxResult } = buildRestaurantBillBundle(ord);
    totalDocumentValuePaise += taxResult.grandTotalPaise;
    for (const l of taxResult.lines) {
      addLine(l.taxTreatment, l.ratePercent, l.taxablePaise, l.cgstPaise, l.sgstPaise, l.igstPaise);
    }
  }

  const taxSettingsChanges = (db.data.auditLogs || [])
    .filter((a: any) =>
      String(a.action || "").includes("tax") ||
      String(a.action || "").includes("gst") ||
      String(a.entity_type || "").includes("tax")
    )
    .slice(-50)
    .reverse();

  return {
    fromDate: fromDate || null,
    toDate: toDate || null,
    documentsCount: invoices.length + orders.length,
    invoicesCount: invoices.length,
    standaloneRestaurantBillsCount: orders.length,
    totalDocumentValuePaise,
    exemptValuePaise,
    nilRatedValuePaise,
    nonGstValuePaise,
    byTreatment: Array.from(byTreatment.values()),
    byRate: Array.from(byRate.values()).sort((a, b) => a.ratePercent - b.ratePercent),
    taxSettingsChanges
  };
}
