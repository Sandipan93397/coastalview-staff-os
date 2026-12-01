import fs from "fs";
import path from "path";
import { MemoryDbClient } from "../../db/client.js";

export function generatePrintableMenuHtml(database: MemoryDbClient): string {
  const categories = database.getMenuCategories(false);
  const items = database.getMenuItems(false, false);
  const variants = database.getMenuVariants();
  const options = database.getMenuItemOptions();
  const notices = database.getMenuNotices().filter(n => n.enabled);

  // Logo base64
  let logoBase64 = "";
  const logoCandidates = [
    path.resolve(process.cwd(), "apps/web/public/coastal-view-logo.jpg"),
    path.resolve(process.cwd(), "../web/public/coastal-view-logo.jpg"),
    path.resolve(process.cwd(), "public/coastal-view-logo.jpg")
  ];
  for (const lp of logoCandidates) {
    if (fs.existsSync(lp)) {
      const buf = fs.readFileSync(lp);
      logoBase64 = `data:image/jpeg;base64,${buf.toString("base64")}`;
      break;
    }
  }

  const formatRupees = (paise: number) => {
    return "₹ " + (paise / 100).toLocaleString("en-IN");
  };

  const getDietBadge = (diet?: string) => {
    const d = (diet || "V").toUpperCase();
    if (d === "E") {
      return `<span class="diet-badge diet-egg" title="Egg">E</span>`;
    } else if (d === "N") {
      return `<span class="diet-badge diet-nonveg" title="Non-Veg">N</span>`;
    }
    return `<span class="diet-badge diet-veg" title="Vegetarian">V</span>`;
  };

  const categoriesHtml = categories.map(cat => {
    const catItems = items.filter(i => i.category_id === cat.id);
    if (catItems.length === 0) return "";

    const itemsHtml = catItems.map(item => {
      const itemVariants = variants.filter(v => v.item_id === item.id && v.is_active !== false);
      const itemOptions = options.filter(o => o.item_id === item.id && o.is_active !== false);

      let priceDisplay = "";
      if (itemVariants.length > 0) {
        priceDisplay = itemVariants.map(v => `${v.name} ${formatRupees(v.price_paise)}`).join(" / ");
      } else {
        priceDisplay = formatRupees(item.price_paise);
      }

      let optionsDisplay = "";
      if (itemOptions.length > 0) {
        optionsDisplay = `<div class="item-options">(${itemOptions.map(o => o.name).join(" / ")})</div>`;
      }

      let noteDisplay = "";
      if (item.note) {
        noteDisplay = `<div class="item-note">${item.note}</div>`;
      }

      return `
        <div class="menu-item-row">
          <div class="item-info">
            <div class="item-title-row">
              ${getDietBadge(item.diet)}
              <span class="item-name">${item.name}</span>
            </div>
            ${optionsDisplay}
            ${noteDisplay}
          </div>
          <div class="item-price">${priceDisplay}</div>
        </div>
      `;
    }).join("");

    return `
      <div class="menu-category-card">
        <div class="category-header">
          <h3>${cat.name.toUpperCase()}</h3>
        </div>
        <div class="category-items">
          ${itemsHtml}
        </div>
      </div>
    `;
  }).join("");

  const noticesHtml = notices.map(n => `<span>${n.text}</span>`).join(" &bull; ");

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Coastal View - Food Menu</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 10mm 12mm 10mm;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    }
    body {
      background: #fdfaf3;
      color: #1a2a3a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .menu-container {
      width: 100%;
      border: 2px solid #b89146;
      border-radius: 8px;
      padding: 16px 20px;
      background: #fff;
    }
    .menu-header {
      text-align: center;
      border-bottom: 2px double #b89146;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .header-logo {
      height: 52px;
      margin-bottom: 4px;
    }
    .header-title {
      font-size: 26px;
      font-weight: 800;
      color: #0b2545;
      letter-spacing: 2px;
      text-transform: uppercase;
    }
    .header-subtitle {
      font-size: 13px;
      color: #7b5919;
      font-weight: 600;
      letter-spacing: 3px;
      margin-top: 2px;
    }
    .categories-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      column-gap: 20px;
      row-gap: 16px;
    }
    .menu-category-card {
      border: 1px solid #d4c5a9;
      border-radius: 6px;
      overflow: hidden;
      background: #faf7f0;
      page-break-inside: avoid;
    }
    .category-header {
      background: linear-gradient(135deg, #0b2545 0%, #134074 100%);
      color: #f4d06f;
      padding: 6px 12px;
      text-align: center;
      border-bottom: 1px solid #b89146;
    }
    .category-header h3 {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 1.5px;
    }
    .category-items {
      padding: 8px 10px;
    }
    .menu-item-row {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      padding: 4px 0;
      border-bottom: 1px dotted #e2d9c8;
      font-size: 11.5px;
    }
    .menu-item-row:last-child {
      border-bottom: none;
    }
    .item-info {
      flex: 1;
      padding-right: 8px;
    }
    .item-title-row {
      display: flex;
      align-items: center;
      gap: 5px;
    }
    .item-name {
      font-weight: 600;
      color: #111;
    }
    .item-options {
      font-size: 10px;
      color: #555;
      margin-left: 17px;
      font-style: italic;
    }
    .item-note {
      font-size: 9.5px;
      color: #777;
      margin-left: 17px;
    }
    .item-price {
      font-weight: 700;
      color: #0b2545;
      white-space: nowrap;
    }
    .diet-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 12px;
      height: 12px;
      border-radius: 2px;
      font-size: 8px;
      font-weight: 800;
      line-height: 1;
      flex-shrink: 0;
    }
    .diet-veg {
      border: 1px solid #1e7e34;
      color: #1e7e34;
      background: #eafaf1;
    }
    .diet-egg {
      border: 1px solid #d39e00;
      color: #b38600;
      background: #fff9db;
    }
    .diet-nonveg {
      border: 1px solid #bd2130;
      color: #bd2130;
      background: #fdf0f0;
    }
    .menu-footer {
      margin-top: 16px;
      border-top: 2px double #b89146;
      padding-top: 10px;
      text-align: center;
      background: #0b2545;
      color: #f4d06f;
      border-radius: 4px;
      padding: 8px 12px;
      font-size: 10.5px;
      line-height: 1.5;
    }
    .footer-contact {
      margin-top: 4px;
      font-weight: 700;
      font-size: 11px;
      color: #fff;
    }
  </style>
</head>
<body>
  <div class="menu-container">
    <div class="menu-header">
      ${logoBase64 ? `<img src="${logoBase64}" class="header-logo" alt="Coastal View">` : ""}
      <div class="header-title">Coastal View</div>
      <div class="header-subtitle">MANAGE BY ANI'S &bull; FOOD MENU</div>
    </div>

    <div class="categories-grid">
      ${categoriesHtml}
    </div>

    <div class="menu-footer">
      <div>${noticesHtml}</div>
      <div class="footer-contact">&#9742; Contact : +91 7812027551</div>
    </div>
  </div>
</body>
</html>
  `;
}
