import React, { useEffect, useState } from "react";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { AlertTriangle, CheckCircle2, Layers, ShieldCheck, Wand2 } from "lucide-react";

interface Props {
  isOwnerOrManager: boolean;
}

export const TaxTreatmentWizardTab: React.FC<Props> = ({ isOwnerOrManager }) => {
  const [categories, setCategories] = useState<any[]>([]);
  const [menuCategories, setMenuCategories] = useState<any[]>([]);
  const [unclassified, setUnclassified] = useState<any>({
    items: [],
    variants: [],
    options: [],
    roomItems: [],
    services: [],
    totalUnclassified: 0
  });
  const [rules, setRules] = useState<any>({
    discountAllowedTreatments: ["restaurant_service", "goods_mrp"],
    serviceChargeAllowedTreatments: ["restaurant_service"],
    serviceChargePercent: 0,
    separateBillTreatments: [],
    separateBillSeriesPrefix: "CVG",
    allowNonGstPassThrough: false,
    guestPriceDisplayMode: "inclusive"
  });

  // Bulk Wizard state
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [itemSearch, setItemSearch] = useState("");
  const [itemSavingId, setItemSavingId] = useState<string | null>(null);
  const [selectedMenuCatId, setSelectedMenuCatId] = useState("");
  const [bulkTreatment, setBulkTreatment] = useState("restaurant_service");
  const [bulkTaxCatId, setBulkTaxCatId] = useState("restaurant_food");
  const [bulkMrpRupees, setBulkMrpRupees] = useState("");
  const [bulkExemptReason, setBulkExemptReason] = useState("");
  const [bulkReason, setBulkReason] = useState("");
  const [previewRows, setPreviewRows] = useState<any[]>([]);
  const [previewWarnings, setPreviewWarnings] = useState<string[]>([]);

  // 2FA & Rule Save state
  const [ruleReason, setRuleReason] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadAll = async () => {
    try {
      const [tcRes, mcRes, miRes, uncRes, rRes] = await Promise.all([
        fetch("/api/v1/settings/tax-categories"),
        fetch("/api/v1/settings/menu/categories"),
        fetch("/api/v1/settings/menu/items"),
        fetch("/api/v1/settings/menu/tax-treatments/unclassified"),
        fetch("/api/v1/settings/tax-treatment-rules")
      ]);
      if (tcRes.ok) {
        const d = await tcRes.json();
        setCategories(d.active || d.categories || []);
      }
      if (mcRes.ok) {
        const d = await mcRes.json();
        const cats = d.categories || [];
        setMenuCategories(cats);
        if (cats[0]?.id && !selectedMenuCatId) setSelectedMenuCatId(cats[0].id);
      }
      if (miRes.ok) {
        const d = await miRes.json();
        setMenuItems(d.items || []);
      }
      if (uncRes.ok) {
        setUnclassified(await uncRes.json());
      }
      if (rRes.ok) {
        const d = await rRes.json();
        if (d.rules) setRules(d.rules);
      }
    } catch {}
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handlePreviewBulk = async () => {
    setMsg(null);
    const res = await fetch("/api/v1/settings/menu/tax-treatments/bulk-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId: selectedMenuCatId,
        taxTreatment: bulkTreatment,
        taxCategoryId: bulkTaxCatId,
        mrpPaise: bulkMrpRupees ? Math.round(Number(bulkMrpRupees) * 100) : undefined,
        exemptReason: bulkExemptReason || undefined
      })
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Preview failed" });
      return;
    }
    setPreviewRows(data.preview || []);
    setPreviewWarnings(data.warnings || []);
  };

  const handleApplyBulk = async () => {
    setMsg(null);
    const res = await fetch("/api/v1/settings/menu/tax-treatments/bulk-apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId: selectedMenuCatId,
        taxTreatment: bulkTreatment,
        taxCategoryId: bulkTaxCatId,
        mrpPaise: bulkMrpRupees ? Math.round(Number(bulkMrpRupees) * 100) : undefined,
        exemptReason: bulkExemptReason || undefined,
        reason: bulkReason
      })
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Bulk apply failed" });
      return;
    }
    setPreviewRows([]);
    setBulkReason("");
    setMsg({ type: "ok", text: `Updated ${data.updatedCount} item(s) cleanly.` });
    loadAll();
  };

  const handleSaveRules = async () => {
    setMsg(null);
    const res = await fetch("/api/v1/settings/tax-treatment-rules", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rules,
        reason: ruleReason,
        totpCode
      })
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg({ type: "err", text: data.error || "Failed to save rules" });
      return;
    }
    setRuleReason("");
    setTotpCode("");
    setMsg({ type: "ok", text: "Tax treatment & separate-bill rules saved (audit-logged)." });
  };

  const handleSingleItemTreatment = async (itemId: string, itemName: string, nextTreatment: string) => {
    setItemSavingId(itemId);
    setMsg(null);
    const taxCategoryId =
      nextTreatment === "goods_mrp"
        ? "goods_mrp_water"
        : nextTreatment === "exempt_nil"
        ? "exempt_nil"
        : nextTreatment === "non_gst_pass_through"
        ? "non_gst"
        : "restaurant_food";
    try {
      const res = await fetch("/api/v1/settings/menu/tax-treatments/item", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "menu_item",
          id: itemId,
          taxTreatment: nextTreatment,
          taxCategoryId,
          exemptReason: nextTreatment === "exempt_nil" ? "Marked non-taxable in Settings" : undefined,
          reason: `Updated ${itemName} to ${nextTreatment} from Tax & GST Settings`
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update item");
      setMenuItems(prev =>
        prev.map(it =>
          it.id === itemId
            ? { ...it, taxTreatment: nextTreatment, tax_treatment: nextTreatment, taxCategoryId }
            : it
        )
      );
      setMsg({
        type: "ok",
        text: data.mrpWarning
          ? `${itemName} updated (${data.mrpWarning})`
          : `${itemName} updated to ${nextTreatment}.`
      });
      loadAll();
    } catch (err: any) {
      setMsg({ type: "err", text: err.message || "Update failed" });
    } finally {
      setItemSavingId(null);
    }
  };

  const toggleSeparateGoods = (checked: boolean) => {
    const next = checked
      ? Array.from(new Set([...(rules.separateBillTreatments || []), "goods_mrp"]))
      : (rules.separateBillTreatments || []).filter((x: string) => x !== "goods_mrp");
    setRules({ ...rules, separateBillTreatments: next });
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div
          className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
            msg.type === "ok"
              ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
              : "bg-rose-50 border border-rose-200 text-rose-800"
          }`}
        >
          {msg.type === "ok" ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <span>{msg.text}</span>
        </div>
      )}

      {/* 1. Unclassified Items Alert */}
      <Card className="p-4 space-y-2 border-amber-200 bg-amber-50/40">
        <div className="flex items-center justify-between">
          <div className="font-extrabold text-sm text-[#14307a] flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-600" />
            Items With No Tax Treatment Set ({unclassified.totalUnclassified || 0})
          </div>
          <Button size="sm" variant="secondary" onClick={loadAll}>
            Refresh
          </Button>
        </div>
        {unclassified.totalUnclassified === 0 ? (
          <div className="text-xs text-emerald-700 font-semibold">
            All active menu items, variants, options, room items, and services have a tax treatment assigned.
          </div>
        ) : (
          <div className="text-xs text-amber-900">
            Unclassified items cannot be sold on a Tax Invoice until classified. Use the Bulk Classification Wizard below.
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(unclassified.items || []).slice(0, 12).map((it: any) => (
                <span key={it.id} className="px-2 py-0.5 rounded bg-white border border-amber-300 font-semibold">
                  {it.name}
                </span>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* 2. Bulk Classification Wizard */}
      <Card className="p-4 space-y-3">
        <div className="font-extrabold text-sm text-[#14307a] flex items-center gap-2">
          <Wand2 size={16} /> Tax Treatment Classification Wizard (Bulk by Category)
        </div>
        <p className="text-xs text-slate-600">
          Suggested defaults (CONFIRM WITH CA): Mocktails & Food = <strong>Restaurant Service</strong>; Sealed Bottled Water / Canned Drinks = <strong>Goods at Printed Price (MRP)</strong>; Loose Unpackaged Water = <strong>Exempt / Nil-Rated</strong>.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <div>
            <label className="font-bold text-slate-700 block mb-1">Menu Category</label>
            <select
              value={selectedMenuCatId}
              onChange={e => setSelectedMenuCatId(e.target.value)}
              className="w-full p-2 border rounded-xl bg-white"
            >
              {menuCategories.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-bold text-slate-700 block mb-1">Tax Treatment</label>
            <select
              value={bulkTreatment}
              onChange={e => setBulkTreatment(e.target.value)}
              className="w-full p-2 border rounded-xl bg-white font-semibold"
            >
              <option value="restaurant_service">Restaurant Service</option>
              <option value="goods_mrp">Goods at Printed Price (MRP)</option>
              <option value="exempt_nil">Exempt / Nil-Rated</option>
              <option value="non_gst_pass_through">Non-GST Pass-Through</option>
            </select>
          </div>
          <div>
            <label className="font-bold text-slate-700 block mb-1">Tax Category (HSN/SAC)</label>
            <select
              value={bulkTaxCatId}
              onChange={e => setBulkTaxCatId(e.target.value)}
              className="w-full p-2 border rounded-xl bg-white"
            >
              {categories.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.default_rate_percent}% · {c.sac_code})
                </option>
              ))}
            </select>
          </div>
          {bulkTreatment === "goods_mrp" ? (
            <div>
              <label className="font-bold text-slate-700 block mb-1">Printed MRP (₹)</label>
              <input
                type="number"
                min={0}
                value={bulkMrpRupees}
                onChange={e => setBulkMrpRupees(e.target.value)}
                placeholder="e.g. 20"
                className="w-full p-2 border rounded-xl"
              />
            </div>
          ) : bulkTreatment === "exempt_nil" ? (
            <div>
              <label className="font-bold text-slate-700 block mb-1">Exempt Reason *</label>
              <input
                type="text"
                value={bulkExemptReason}
                onChange={e => setBulkExemptReason(e.target.value)}
                placeholder="e.g. Plain loose water"
                className="w-full p-2 border rounded-xl"
              />
            </div>
          ) : (
            <div className="flex items-end">
              <Button type="button" variant="secondary" onClick={handlePreviewBulk} className="w-full">
                Preview Items
              </Button>
            </div>
          )}
        </div>

        {(bulkTreatment === "goods_mrp" || bulkTreatment === "exempt_nil") && (
          <div className="flex justify-end">
            <Button type="button" variant="secondary" size="sm" onClick={handlePreviewBulk}>
              Preview Items
            </Button>
          </div>
        )}

        {previewWarnings.length > 0 && (
          <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 space-y-1">
            {previewWarnings.map((w, i) => (
              <div key={i} className="font-bold">
                ⚠ {w}
              </div>
            ))}
          </div>
        )}

        {previewRows.length > 0 && (
          <div className="space-y-2 pt-2 border-t">
            <div className="text-xs font-bold text-slate-700">Preview: {previewRows.length} item(s) will be updated</div>
            <div className="max-h-40 overflow-y-auto border rounded-xl bg-slate-50 p-2 text-xs space-y-1">
              {previewRows.map(r => (
                <div key={r.id} className="flex justify-between">
                  <span>{r.name}</span>
                  <span className="font-mono">
                    {r.currentTreatment || "unclassified"} → <strong>{r.nextTreatment}</strong>
                  </span>
                </div>
              ))}
            </div>
            {isOwnerOrManager && (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="Written reason for audit log (required)..."
                  value={bulkReason}
                  onChange={e => setBulkReason(e.target.value)}
                  className="flex-1 p-2 text-xs border rounded-xl"
                />
                <Button type="button" variant="primary" onClick={handleApplyBulk}>
                  Apply to {previewRows.length} Items
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* 3. Individual Item Taxability (Taxable vs Non-Taxable) */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-extrabold text-sm text-[#14307a]">
              Individual Item Taxability (Taxable vs Non-Taxable)
            </div>
            <div className="text-[11px] text-slate-600">
              Search any menu item and switch it between <strong>Taxable</strong> (Restaurant Service / Goods MRP) and <strong>Non-Taxable</strong> (Exempt / Non-GST).
            </div>
          </div>
          <input
            type="text"
            placeholder="Search item (e.g. Water, Tea, Mocktail)..."
            value={itemSearch}
            onChange={e => setItemSearch(e.target.value)}
            className="p-2 text-xs border rounded-xl w-full sm:w-64"
          />
        </div>
        <div className="max-h-64 overflow-y-auto border rounded-xl">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 text-slate-700 sticky top-0">
              <tr>
                <th className="p-2">Item Name</th>
                <th className="p-2">Price</th>
                <th className="p-2">Status</th>
                <th className="p-2">Tax Treatment</th>
              </tr>
            </thead>
            <tbody>
              {menuItems
                .filter((m: any) => !itemSearch.trim() || String(m.name || "").toLowerCase().includes(itemSearch.trim().toLowerCase()))
                .slice(0, 40)
                .map((m: any) => {
                  const cur = m.taxTreatment || m.tax_treatment || "restaurant_service";
                  const pricePaise = m.pricePaise ?? m.price_paise ?? 0;
                  const isNonTaxable = cur === "exempt_nil" || cur === "non_gst_pass_through";
                  return (
                    <tr key={m.id} className="border-t bg-white">
                      <td className="p-2 font-semibold">{m.name}</td>
                      <td className="p-2 font-mono">₹{(pricePaise / 100).toFixed(2)}</td>
                      <td className="p-2">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isNonTaxable ? "bg-emerald-100 text-emerald-800" : "bg-blue-100 text-blue-800"
                          }`}
                        >
                          {isNonTaxable ? "Non-Taxable (0%)" : "Taxable (GST)"}
                        </span>
                      </td>
                      <td className="p-2">
                        <select
                          disabled={!isOwnerOrManager || itemSavingId === m.id}
                          value={cur}
                          onChange={e => handleSingleItemTreatment(m.id, m.name, e.target.value)}
                          className="p-1.5 border rounded-lg bg-white text-xs font-semibold"
                        >
                          <option value="restaurant_service">Taxable — Restaurant Service</option>
                          <option value="goods_mrp">Taxable — Packaged Goods (MRP)</option>
                          <option value="exempt_nil">Non-Taxable — Exempt / Nil-Rated (0%)</option>
                          <option value="non_gst_pass_through">Non-Taxable — Non-GST Pass-Through (0%)</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 4. Separate Bill Switch & Billing Rules */}
      <Card className="p-4 space-y-3">
        <div className="font-extrabold text-sm text-[#14307a] flex items-center gap-2">
          <Layers size={16} /> Separate Bill, Discounts, Service Charge & Guest Display Rules
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="flex items-center gap-2 p-2.5 border rounded-xl bg-slate-50 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={(rules.separateBillTreatments || []).includes("goods_mrp")}
              onChange={e => toggleSeparateGoods(e.target.checked)}
            />
            Issue packaged goods (MRP) on a separate linked bill (Default: OFF)
          </label>
          <div className="p-2.5 border rounded-xl bg-slate-50 flex items-center justify-between gap-2">
            <span className="font-semibold">Separate Bill Prefix (≤16 chars FY no.):</span>
            <input
              type="text"
              maxLength={4}
              value={rules.separateBillSeriesPrefix || "CVG"}
              onChange={e => setRules({ ...rules, separateBillSeriesPrefix: e.target.value.toUpperCase() })}
              className="w-24 p-1.5 border rounded-lg bg-white font-mono text-center"
            />
          </div>
          <label className="flex items-center gap-2 p-2.5 border rounded-xl bg-slate-50 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(rules.allowNonGstPassThrough)}
              onChange={e => setRules({ ...rules, allowNonGstPassThrough: e.target.checked })}
            />
            Allow Non-GST Pass-Through items (Default: OFF)
          </label>
          <div className="p-2.5 border rounded-xl bg-slate-50 flex items-center justify-between gap-2">
            <span className="font-semibold">Guest / POS Price Display:</span>
            <select
              value={rules.guestPriceDisplayMode || "inclusive"}
              onChange={e => setRules({ ...rules, guestPriceDisplayMode: e.target.value })}
              className="p-1.5 border rounded-lg bg-white"
            >
              <option value="inclusive">Tax Inclusive</option>
              <option value="exclusive">Tax Exclusive</option>
            </select>
          </div>
        </div>

        {isOwnerOrManager && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t text-xs">
            <input
              type="text"
              placeholder="Written reason (min 5 chars)..."
              value={ruleReason}
              onChange={e => setRuleReason(e.target.value)}
              className="p-2 border rounded-xl"
            />
            <input
              type="text"
              placeholder="2FA TOTP Code"
              value={totpCode}
              onChange={e => setTotpCode(e.target.value)}
              className="p-2 border rounded-xl font-mono"
            />
            <Button type="button" variant="primary" onClick={handleSaveRules}>
              <ShieldCheck size={14} className="mr-1" /> Save Rules (2FA + Audit)
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
};
