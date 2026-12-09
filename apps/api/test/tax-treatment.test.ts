import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  calculateGroupedBillTax,
  formatGapFreeDocNumber,
  renderInvoice80mmHtml,
  renderInvoiceA4Html,
  renderInvoiceA5Html
} from "@coastal-view/shared";
import {
  buildRestaurantBillBundle,
  buildAccountantTaxTreatmentReport
} from "../src/modules/printing/tax-treatment-bill.service.js";

async function loginAs(email: string, password: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  return agent;
}

describe("Separate Bills by Tax Treatment", () => {
  beforeEach(async () => {
    await seedDatabase(undefined);
  });

  it("groups a mixed bill (food + mocktail + MRP water + loose exempt water) with inclusive goods math and exact totals", () => {
    const result = calculateGroupedBillTax({
      mode: "restaurant_bill",
      lines: [
        {
          description: "Chicken Biriyani",
          taxTreatment: "restaurant_service",
          hsnSacCode: "996331",
          ratePercent: 5,
          unitPricePaise: 25000, // ₹250.00 exclusive
          quantity: 1,
          isInclusive: false
        },
        {
          description: "Blue Lagoon (Mocktail)",
          taxTreatment: "restaurant_service",
          hsnSacCode: "996332",
          ratePercent: 5,
          unitPricePaise: 15000, // ₹150.00 exclusive
          quantity: 1,
          isInclusive: false
        },
        {
          description: "Packaged Water 1L (MRP)",
          taxTreatment: "goods_mrp",
          hsnSacCode: "2201",
          ratePercent: 18,
          unitPricePaise: 2000, // ₹20.00 inclusive
          quantity: 2, // ₹40.00 gross
          isInclusive: true,
          mrpPaise: 2000
        },
        {
          description: "Plain Loose Water",
          taxTreatment: "exempt_nil",
          hsnSacCode: "EXEMPT",
          ratePercent: 0,
          unitPricePaise: 1000, // ₹10.00
          quantity: 1,
          exemptReason: "Unpackaged drinking water"
        }
      ],
      roundingMode: "nearest_rupee"
    });

    expect(result.sections.map(s => s.sectionKey)).toEqual([
      "restaurant_service",
      "goods_mrp",
      "exempt_non_gst"
    ]);
    // Restaurant service: 25000 + 15000 = 40000 taxable, 5% = 2000 tax
    const restSec = result.sections.find(s => s.sectionKey === "restaurant_service")!;
    expect(restSec.subtotalTaxablePaise).toBe(40000);
    expect(restSec.totalTaxPaise).toBe(2000);

    // Goods MRP: 4000 inclusive @ 18% -> taxable = round(4000*100/118) = 3390, tax = 610
    const goodsSec = result.sections.find(s => s.sectionKey === "goods_mrp")!;
    expect(goodsSec.subtotalTaxablePaise).toBe(3390);
    expect(goodsSec.totalTaxPaise).toBe(610);

    // Exempt: 1000 @ 0%
    expect(result.exemptValuePaise).toBe(1000);

    // Unrounded = 40000 + 2000 + 4000 + 1000 = 47000 paise (₹470.00)
    expect(result.grandTotalPaise).toBe(47000);
    expect(result.warnings.length).toBe(0);
  });

  it("flags selling price above printed MRP and blocks unclassified items from tax invoice", () => {
    const mrpWarn = calculateGroupedBillTax({
      lines: [
        {
          description: "Bottled Soda",
          taxTreatment: "goods_mrp",
          ratePercent: 12,
          unitPricePaise: 3000,
          quantity: 1,
          mrpPaise: 2000
        }
      ]
    });
    expect(mrpWarn.warnings.some(w => w.includes("MRP_WARNING") && w.includes("CONFIRM WITH CA"))).toBe(true);

    expect(() =>
      calculateGroupedBillTax({
        lines: [
          {
            description: "Unclassified Special",
            taxTreatment: null,
            ratePercent: 5,
            unitPricePaise: 10000,
            quantity: 1
          }
        ]
      })
    ).toThrow(/UNCLASSIFIED_TAX_ITEM/);
  });

  it("applies service charge & discount only to allowed treatments and never taxes tips", () => {
    const res = calculateGroupedBillTax({
      mode: "restaurant_bill",
      lines: [
        {
          description: "Paneer Butter Masala",
          taxTreatment: "restaurant_service",
          ratePercent: 5,
          unitPricePaise: 20000,
          quantity: 1,
          isInclusive: false
        },
        {
          description: "Packaged Water",
          taxTreatment: "goods_mrp",
          ratePercent: 18,
          unitPricePaise: 2000,
          quantity: 1,
          isInclusive: true,
          mrpPaise: 2000
        }
      ],
      discountPaise: 2000,
      serviceChargePercent: 10,
      serviceChargeRatePercent: 5,
      tipPaise: 5000,
      settings: {
        discountAllowedTreatments: ["restaurant_service"],
        serviceChargeAllowedTreatments: ["restaurant_service"]
      }
    });

    // Discount only on restaurant_service -> 20000 - 2000 = 18000
    expect(res.lines[0].taxablePaise).toBe(18000);
    // Goods MRP untouched by discount
    expect(res.lines[1].discountPaise).toBe(0);
    // Service charge 10% of 18000 = 1800 (+ 5% tax = 90)
    expect(res.serviceChargePaise).toBe(1800);
    expect(res.serviceChargeTaxPaise).toBe(90);
    // Tip untaxed
    expect(res.tipPaise).toBe(5000);
  });

  it("generates gap-free <= 16 char separate bill numbers and renders grouped A4, A5, and 80mm bills", () => {
    const num1 = formatGapFreeDocNumber("CVG", "26-27", 1);
    const num2 = formatGapFreeDocNumber("CVG", "26-27", 2);
    expect(num1).toBe("CVG/26-27/00001");
    expect(num2).toBe("CVG/26-27/00002");
    expect(num1.length).toBeLessThanOrEqual(16);

    db.setSettingValue("tax_treatment_rules", {
      separateBillTreatments: ["goods_mrp"],
      separateBillSeriesPrefix: "CVG"
    });

    const foodItem = db.getMenuItems()[0];
    const orderId = "ord_test_split_" + Date.now();
    const now = new Date().toISOString();
    db.data.orders.push({
      id: orderId,
      order_number: "ORD-SPLIT-1",
      source: "waiter",
      target_type: "table",
      table_number: "T1",
      status: "served",
      payment_status: "paid",
      subtotal_paise: 12000,
      tax_paise: 500,
      total_paise: 12500,
      created_at: now,
      updated_at: now
    } as any);
    db.data.orderItems.push(
      {
        id: "oi_1_" + orderId,
        order_id: orderId,
        menu_item_id: foodItem.id,
        name: foodItem.name,
        quantity: 1,
        unit_price_paise: 10000,
        total_paise: 10000,
        tax_treatment: "restaurant_service",
        tax_rate_percent: 5,
        hsn_sac_code: "996331"
      } as any,
      {
        id: "oi_2_" + orderId,
        order_id: orderId,
        menu_item_id: "water_mrp",
        name: "Sealed Water Bottle 1L",
        quantity: 1,
        unit_price_paise: 2000,
        total_paise: 2000,
        tax_treatment: "goods_mrp",
        tax_rate_percent: 18,
        hsn_sac_code: "2201",
        mrp_paise: 2000
      } as any
    );

    const bundle = buildRestaurantBillBundle(db.findOrderById(orderId)!);
    expect(bundle.secondary).toBeDefined();
    expect(bundle.secondary!.invoiceNumber.length).toBeLessThanOrEqual(16);
    expect(bundle.primary.linkedDocumentNumbers).toContain(bundle.secondary!.invoiceNumber);

    const htmlA4 = renderInvoiceA4Html(bundle.primary);
    const htmlA5 = renderInvoiceA5Html(bundle.primary);
    const html80 = renderInvoice80mmHtml(bundle.primary);
    expect(htmlA4).toContain("Food and Drinks (restaurant service)");
    expect(htmlA5).toContain("Food and Drinks (restaurant service)");
    expect(html80).toContain("Food and Drinks (restaurant service)");
  });

  it("enforces Owner/Manager RBAC on tax treatment endpoints and reconciles reports", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const managerAgent = await loginAs("manager@coastalview.local", "Manager@123456");

    const wRes = await waiterAgent
      .post("/api/v1/settings/menu/tax-treatments/bulk-apply")
      .send({ categoryId: "cat_mocktail", taxTreatment: "restaurant_service", reason: "test" });
    expect(wRes.status).toBe(403);

    const mRes = await managerAgent
      .get("/api/v1/reports/tax-treatment-summary");
    expect(mRes.status).toBe(200);
    expect(mRes.body.success).toBe(true);

    const rep = buildAccountantTaxTreatmentReport();
    expect(rep).toHaveProperty("exemptValuePaise");
    expect(rep).toHaveProperty("nilRatedValuePaise");
    expect(rep).toHaveProperty("nonGstValuePaise");
  });

  it("appends Add More Items to the existing table order (2 Tea + 3 Tea = 5 Tea total)", async () => {
    const managerAgent = await loginAs("manager@coastalview.local", "Manager@123456");
    const teaItem = db.getMenuItems()[0];
    const table = db.getRestaurantTables()[0];
    expect(table).toBeDefined();

    const firstRes = await managerAgent.post("/api/v1/orders").send({
      targetType: "table",
      tableNumber: table.table_number,
      items: [{ menuItemId: teaItem.id, quantity: 2 }]
    });
    expect(firstRes.status).toBe(201);

    const secondRes = await managerAgent.post("/api/v1/orders").send({
      targetType: "table",
      tableNumber: table.table_number,
      items: [{ menuItemId: teaItem.id, quantity: 3 }]
    });
    expect(secondRes.status).toBe(201);

    const billRes = await managerAgent.get(`/api/v1/tables/${encodeURIComponent(table.table_number)}/bill-preview`);
    expect(billRes.status).toBe(200);
    const totalQty = (billRes.body.items || []).reduce((sum: number, i: any) => sum + Number(i.quantity || 0), 0);
    expect(totalQty).toBe(5);
  });

  it("starts a fresh bill after settlement even if an older orphaned pending order exists on the same table", async () => {
    const managerAgent = await loginAs("manager@coastalview.local", "Manager@123456");
    const teaItem = db.getMenuItems()[0];
    const table = db.getRestaurantTables()[0];

    // 1. Place 4 items & settle
    const r1 = await managerAgent.post("/api/v1/orders").send({
      targetType: "table",
      tableNumber: table.table_number,
      items: [{ menuItemId: teaItem.id, quantity: 4 }]
    });
    expect(r1.status).toBe(201);
    const firstOrderId = r1.body.order.id;

    // Simulate an older orphaned pending order on the same table (from before fix)
    db.data.orders.push({
      id: "ord_stale_orphan_" + Date.now(),
      order_number: "KOT-STALE-001",
      source: "waiter",
      target_type: "table",
      table_number: table.table_number,
      status: "placed",
      payment_status: "pending",
      subtotal_paise: 10000,
      tax_paise: 500,
      total_paise: 10500,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    } as any);

    const settleRes = await managerAgent.post(`/api/v1/orders/${firstOrderId}/settle`).send({ paymentMode: "cash" });
    expect(settleRes.status).toBe(200);

    // 2. Now table is FREE -> place a brand new order with 1 item
    const r2 = await managerAgent.post("/api/v1/orders").send({
      targetType: "table",
      tableNumber: table.table_number,
      items: [{ menuItemId: teaItem.id, quantity: 1 }]
    });
    expect(r2.status).toBe(201);
    expect(r2.body.order.id).not.toBe(firstOrderId);

    const billRes = await managerAgent.get(`/api/v1/tables/${encodeURIComponent(table.table_number)}/bill-preview`);
    expect(billRes.status).toBe(200);
    const totalQty = (billRes.body.items || []).reduce((sum: number, i: any) => sum + Number(i.quantity || 0), 0);
    expect(totalQty).toBe(1);
  });
});
