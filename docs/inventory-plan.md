# Inventory Management Plan (Recipe-Based Stock & Automatic Sold-Out)

> **Status:** Awaiting your **"go"** before implementation begins.  
> **Checkpoint:** Current repository state committed to `master` at `d41ccd6`.

---

## 0. Reuse & Integration Boundaries (No Rebuilds)

We will integrate directly with existing modules and never rebuild them:

- **Menu & Variants:** `menuItems`, `menuVariants`, `menuItemOptions`, `menuModifiers` in `apps/api/src/db/client.ts` and `apps/api/src/modules/menu/menu-settings.router.ts`
- **Orders, KOTs & Status History:** `orders.router.ts`, `kitchen.service.ts`, `kots`, `orderStatusHistory`
- **POS / Waiter / KDS / Guest Portal:** `POSModal.tsx`, `WaiterPage.tsx`, `CookKDSPage.tsx`, `GuestPortalPage.tsx`, `GuestOrdersPage.tsx`, `guest.router.ts`, `waiter.router.ts`
- **Housekeeping & Room Items:** `roomItemCatalogue` and `housekeeping.router.ts`
- **Settings:** `settings.router.ts`, `SettingsPage.tsx`, `SettingsContext.tsx`
- **Expenses & P&L:** `expenses.router.ts`, `db.getMonthlyPnl()`, `ExpensesPage.tsx`
- **Notifications & Alarm Engine (Anti-Noise):** `alarm-rules.service.ts`, `alarms.router.ts`, `alarm-broadcaster.ts`, `routing.settings.ts`
- **Routing, Audit, Reports, Printing, WhatsApp, Offline Sync:** `routing.service.ts`, `audit.service.ts`, `reports.router.ts`, `pdf-generator.service.ts` + `template-a4.ts`, `whatsapp.provider.ts`, `OfflineSyncEngine.ts`

---

## 1. Navigation, Access Control & Mobile (360px)

### UI Entry Points
- **Dashboard Tile & Sidebar Item:** `"Inventory"` (`/inventory`) in `AppShell.tsx` and `DashboardPage.tsx`.
- **Responsive Design:** All tabs, modals, tables/cards, and the offline stock-count number pad are built mobile-first for **360px** viewports as well as desktop.

### Server-Enforced RBAC (`apps/api/src/middleware/auth.ts` + `packages/shared/src/index.ts`)
New permission codes in `PermissionCode`:
- `inventory:view`
- `inventory:stock:write` (receive stock, stock count, wastage, transfers)
- `inventory:manage` (items, units, suppliers, recipes, costs, overrides, settings)

| Role | Access |
|---|---|
| `owner`, `manager` | Full read/write across all inventory endpoints, recipes, costs, overrides, reports, settings |
| `cook` (`leadCook: true`) | View stock, receive deliveries, record wastage, perform stock counts. **403** on editing recipes, item costs, or inventory settings |
| `cook` (`leadCook: false`) | Same operational access **only if** `inventory_settings.allow_cook_stock_ops` is enabled; otherwise **403** |
| `reception` | **403** on inventory management endpoints (sees menu availability on POS/Guest Orders) |
| `waiter` | **403** on all `/api/v1/inventory/*` endpoints (sees availability & sold-out badges on menu only) |
| `housekeeping` | **403** on all `/api/v1/inventory/*` endpoints (except logging room-item delivery / `"used for cleaning"` through housekeeping endpoints) |

Host separation: `/api/v1/inventory` added to `STAFF_ONLY_PREFIXES` in `apps/api/src/app.ts` so the guest portal host can never reach staff inventory routes.

---

## 2. Items, Units & Starter Catalogue

### Integer Base Units (Zero Float Drift)
Every stock quantity is stored as an **integer** in the smallest base unit (`g`, `ml`, `piece`). Money is stored as **integer paise**. Conversions happen only at input/display boundaries:
- Weight (`base: g`): `1 kg = 1000 g`
- Volume (`base: ml`): `1 litre = 1000 ml`
- Count (`base: piece`): `1 dozen = 12 piece`; custom per-item purchase conversions (e.g., `1 tray = 30 piece`, `1 packet = 500 g`) stored in `unit_conversions`.

### Item Fields (`inventory_items`)
- `name`, `category_id` (11 seeded categories: *Meat and fish, Vegetables, Dairy and eggs, Grains and pantry, Oil and spices, Beverages, Packaging, Cleaning, Room consumables, Linen, Other*)
- `stock_unit` (`kg | g | litre | ml | piece | packet | tray | dozen`), `base_unit` (`g | ml | piece`)
- `purchase_unit`, `purchase_conversion_base` (integer multiplier to base unit)
- `reorder_level_base`, `safety_stock_base`, `shelf_life_days`, `storage_place`, `default_supplier_id`, `is_active`
- `usable_yield_pct` (default `100`, used **only** for recipe costing, never alters stock deduction)
- `track_per_plate` (boolean, default `true`; when `false` for tiny items like salt/spices/gas, adds `inventory_settings.untracked_overhead_paise` per plate instead of ledger deduction)
- `requires_expiry` (boolean, enables batch & FEFO expiry tracking)

### Starter List (Zero Invented Recipe Quantities)
Seeded from `db/seeds/menu.csv` and `roomItemCatalogue` with **0 stock** and **no invented recipe quantities**:
- **Kitchen/Bar Ingredients:** Chicken (raw), Mutton, Pomfret, Parshe, Hilsa, Prawn, Crab, Katla, Ruhi, Bhetki, Vola, Amudi, Eggs, Paneer, Milk, Curd/Dahi, Butter, Ghee, Rice, Basmati Rice, Flour (Atta/Maida), Noodles/Chowmin, Maggi, Bread, Potato, Onion, Tomato, Brinjal/Begun, Cauliflower/Gobi, Okra/Bhindi, Green Peas/Matar, Mushroom, Baby Corn, Mixed Vegetables, Dal, Chana, Poppy Seeds (Posto), Peanuts, Cashew (Kaju), Papad, Cooking Oil, Salt, Sugar, Spices Mix, Tea Leaves, Coffee, Green Tea, Lemon, Soda/Cold Drink, Mocktail Syrups, Jam, Pickle/Aachar, Cooking Gas.
- **Room Consumables & Linen:** Towel, Soap, Shampoo, Water Bottle, Pillow, Blanket, Slippers, Toothbrush Kit.
- **Worked Example Seed (marked `CONFIRM`):**
  - Ingredient: `Chicken (raw)` (`stock_unit: kg`, `base_unit: g`).
  - Recipe: `Chilli Chicken` (`chicken-chilly-manchurian-garlic` / `dry-chilly-chicken-6-pc`) → `250 g` Chicken (raw) per plate — marked `CONFIRM`.

---

## 3. Recipes, Variants, Weight Items & Costing

- **Target Binding:** A recipe binds to `(menu_item_id, variant_id | null, option_id | null)`:
  - Item-level recipe when no variant/option override exists.
  - Variant-level recipe (e.g. `Sandwich Veg / Egg / Chicken`, `Chicken 4 pc Curry / Masala / Kadai Dopiyaji`).
  - Option-level recipe (e.g. `Pomfret Sorsa / Curry / Masala`).
- **Versioning & Snapshots:** `recipes` + `recipe_versions` (with `effective_from`). When an order is confirmed, each `order_items` row stores `recipe_version_id`, `recipe_snapshot` (ingredient IDs + base quantities), and `unit_cost_paise` so future recipe or price edits never rewrite historical consumption or P&L.
- **Items Sold by Weight (`by_weight: true`):** Deduct `ordered_weight_grams` directly from the linked ingredient instead of multiplying by plate count.
- **Composite Items & Sub-Recipes (Thalis / Combos):** A recipe line can reference either an `inventory_item_id` or a `sub_recipe_id` (e.g., *Plain Dal*, *Aloo Bhaja*, *Sabji*), resolved recursively (cycle-checked) into base ingredient quantities.
- **Missing Recipe Handling:**
  - Items with no active recipe are **never** auto-sold-out by stock.
  - Exposed via `"Recipe missing"` badge, `"Dishes with no recipe"` tab/list, and a **Guided Recipe Wizard** stepping through each unmapped menu item/variant.
  - **CSV Import/Export** for recipes with dry-run validation report (unknown items/ingredients, invalid units, duplicate lines).
- **Recipe Costing Display:** Shows cost per portion (adjusted by `usable_yield_pct` + untracked overhead), selling price, gross margin (`₹`), and food cost `%`.

---

## 4. Single Availability Function (Used Everywhere)

One pure server function `computeMenuAvailability(db, now?)` is the **only** source of truth for POS, Waiter App, KDS, Guest Portal, and Order Validation (recomputed immediately after every stock event; no stale cache):

1. For each ingredient `i`:
   - `on_hand_base = SUM(stock_ledger.quantity_base WHERE item_id = i)`
   - `reserved_base = SUM(stock_reservations.quantity_base WHERE item_id = i AND status = 'active')`
   - `available_base = on_hand_base - reserved_base`
2. For each menu item / variant / option with an active recipe:
   - Resolve flattened ingredient lines `(ingredient_id, qty_per_portion_base)`.
   - `portions_available = MIN_over_ingredients( Math.max(0, Math.floor(available_base / qty_per_portion_base)) )`
   - Store `limiting_ingredient_id` & `limiting_ingredient_name` (the ingredient achieving the minimum).
3. **Shared Ingredient Effect:** Since all dishes read the same `available_base`, Chicken dishes fall together (`"Chicken: 1.5 kg = 6 plates across 4 dishes"`).
4. **Display & Enforcement Rules:**
   - `manual_sold_out === true` (set by manager/lead cook): **always wins**; clears only when staff manually re-enables.
   - `portions_available === 0` (when recipe exists): **automatic SOLD OUT** (`"Back soon"` in Guest Portal, blocked in POS/Waiter/Guest Portal unless manager override). Clears automatically when `available_base` rises enough for `>= 1` portion.
   - `0 < portions_available <= settings.portion_alert_level` (default `3`): Guest Portal shows `"Only a few left"` (**never** exact stock count); staff screens show exact `portions_available` and `"Limited by <ingredient>"`.

---

## 5. Append-Only Stock Ledger & Lifecycle Events

### Append-Only Ledger (`stock_ledger`)
- Rows are **never updated or deleted** (PostgreSQL `BEFORE UPDATE OR DELETE` trigger raises exception; JSON store exposes append-only methods only). Corrections are new signed rows with `reason` and `created_by`.
- `entry_type`: `opening | purchase | reservation | release | consumption | wastage | spoilage | return_to_supplier | transfer | adjustment | stock_count | staff_meal | complimentary | sample`.
- `location_id`: defaults to `"main_store"`, supports `"kitchen"` and transfers.

### When Stock Moves
1. **Guest Order Placed (Pending Approval):** Held/unconfirmed guest orders do **not** reserve stock yet.
2. **Order Confirmed / KOT Created (`POST /orders`, `POST /orders/:id/confirm`):**
   - Atomically checks & creates `stock_reservations` (`status = 'active'`) for all tracked recipe lines in the order (summing shared ingredients across all lines in the same order).
   - **Atomic Concurrency:** In PostgreSQL, `SELECT ... FOR UPDATE` on `inventory_items` rows (ordered by `item_id` to prevent deadlocks) inside a `SERIALIZABLE`/`READ COMMITTED` transaction; in JSON store, a synchronous critical section per transaction. Two concurrent orders for the last plate cannot both succeed: one gets the plate, the other gets `409 Conflict` with `{ code: "INSUFFICIENT_STOCK", shortItems: [...] }`.
   - **Partial Availability:** If 2 plates requested and 1 available, returns clear short-stock details (`availablePortions: 1, requestedPortions: 2`) so POS/Waiter/Manager can offer 1 or edit the order.
   - **Manager Override:** If `inventory_settings.allow_negative_override` is enabled and `overrideReason` is provided by `owner`/`manager`, reservation & consumption proceed, recording negative stock, logging to `audit_logs`, and surfacing on the **Negative Stock** report.
3. **Order Edited (`PATCH /orders/:id/edit`):** Computes delta between old active reservation and new lines; atomically reserves additional qty or releases excess qty.
4. **Cook Marks KOT `Preparing` or `Ready` (Settings: `consumption_moment`, default `"preparing"`):**
   - Converts active `stock_reservations` (`status = 'consumed'`) into negative `consumption` rows in `stock_ledger` (using FEFO batch selection if batch-tracked) and records `consumed_at` on the order/KOT.
5. **Cancelled / Voided Before Consumption:** Marks reservation `released` (available stock restored immediately).
6. **Cancelled After Consumption / Remake:** Records `wastage` ledger entry with reason & responsible staff; manager may optionally post an `adjustment` (`"food not made"`) to restore stock.
7. **Staff Meals & Complimentary:** Order flag (`order_type: "staff_meal" | "complimentary"`) requires reason & manager approval; deducts stock normally with ₹0 revenue.
8. **Room Consumables:** When housekeeping marks a room-item delivery (`towels`, `soap`, `water`, etc.) `DELIVERED`, deducts from `inventory_items` linked to `room_item_catalogue`. Housekeeping can also log `"used for cleaning"` from the housekeeping screen.

---

## 6. Purchases, Costing, Suppliers & Expenses Integration

- **Receive Stock (`purchase_receipts` + `purchase_lines`):**
  - Draft receipts can be edited; **posting** a receipt appends `purchase` rows to `stock_ledger` (with optional batch & expiry date, photo of bill in private vault), updates ingredient cost, and recomputes availability immediately.
  - Posted receipts are immutable; corrections create reversing/adjusting entries.
- **Costing Method:** Weighted Average Cost (default) or FIFO (`inventory_settings.costing_method`). Tracks `last_purchase_cost_paise` and `ingredient_price_history`; flags price jumps exceeding `inventory_settings.price_jump_alert_pct`.
- **Suppliers:** `suppliers` (name, phone, items, payment terms, balance owed, notes) + `supplier_payments`.
- **Needs Ordering List:** Built from `available <= reorder_level` + today's usage; one-tap WhatsApp/copy message via `whatsapp.provider.ts` (no auto-send) + A4 Purchase Order PDF via `template-a4.ts` / `pdf-generator.service.ts`.
- **Expenses & P&L Integration:** Posting a purchase receipt creates **one** linked `ExpenseRecord` (category `"Cost of Goods / Inventory"`, `source_purchase_receipt_id`) so `db.getMonthlyPnl()` includes COGS with **zero double counting**.

---

## 7. Alerts & Anti-Noise Rules

Integrates with `alarm-rules.service.ts` and `alarms.router.ts`:
- **No loud looping alarms** for stock by default (`deliveryMode: "chime_normal"` or `"silent"` unless `inventory_settings.ring_on_stockout` is turned on).
- **LOW STOCK:** Fires **once** when `available_base <= reorder_level_base` or `portions_available <= portion_alert_level`. Target: `manager` + `leadCook` (+ `owner` outside quiet hours). Re-arms only via **hysteresis** (`inventory_alerts.state` returns to `ok` only when stock rises strictly above the threshold).
- **OUT OF STOCK:** Fires **once** (`"Out of stock: <Ingredient>"`) listing all auto-sold-out dishes, with quick actions: **Mark restocked / Receive stock**, **Edit order** (for pending orders), **Snooze**. Waiters get a silent banner; guests see `"Back soon"`. Auto-clears & re-arms when restocked.
- **Grouped Alerts:** If multiple ingredients hit 0 in the same transaction/event, emits one grouped notification.
- **Other Alerts:** Expiry soon / expired batch, negative stock, unusual usage vs recipe prediction, large stock-count variance, price jump, ingredient with no supplier, dishes selling with no recipe.
- **Quiet Hours:** Non-urgent stock alerts respect `isOwnerInQuietHours()` for `owner`; `manager` and `leadCook` always receive out-of-stock alerts.

---

## 8. Stock Count, Wastage, Batches & Variance

- **Stock Count (`stock_counts`, `stock_count_lines`):**
  - Filter by all items or category; mobile-friendly large number pad, one item per screen.
  - **Offline-ready:** Queues count lines in browser (`OfflineSyncEngine.ts` + `idempotency_key`) and syncs once without duplicates.
  - Shows system expected qty vs counted qty & difference; differences above `inventory_settings.count_approval_threshold_paise` require `manager`/`owner` approval before posting `stock_count` adjustment rows.
- **Wastage & Spoilage (`wastage_records`):** Quick entry for raw ingredient or prepared dish (expands recipe to ingredients), reason (`spoiled | dropped | burnt | returned_by_guest | expired | other`), optional photo, and auto-computed cost.
- **Batches & Expiry (`stock_batches`):** FEFO consumption order; warns `expiry_warning_days` before expiry.
- **Variance Report:** Theoretical usage (`SUM(confirmed_sold_qty * recipe_qty)`) vs actual usage (`opening + purchases - closing_count`), showing gap in base units & ₹ with context (counts done, wastage logged, unmapped dishes)—objective data only, no person blame.

---

## 9. Reports, Dashboard Cards & Screens

- **Inventory Page Tabs:** `Stock` | `Dishes` (portions available, limiting ingredient, no-recipe list, auto-sold-out list) | `Receive Stock` | `Purchases & Suppliers` | `Recipes` (including Guided Wizard & CSV import/export) | `Stock Count` | `Wastage` | `Alerts & Settings` | `Reports`
- **Dashboard Summary Cards:** Low Stock Count, Out of Stock Count, Total Stock Value (₹), Today's Food Cost (₹), Today's Wastage (₹).
- **Reports (CSV & A4 PDF Export):** Stock on Hand & Value, Consumption by Ingredient & Dish, Purchases by Supplier, Food Cost % & Gross Margin per Dish, Best/Worst Sellers vs Margin, Wastage by Reason, Variance, Expiry, Negative Stock, Price History, Supplier Balances.

---

## 10. Data Model (JSON Store + PostgreSQL Migration)

New PostgreSQL migration `db/migrations/007_inventory_management.sql` + matching `DatabaseState` collections in `apps/api/src/db/client.ts`:
- `inventory_categories`, `inventory_items`, `unit_conversions`
- `recipes`, `recipe_versions`, `recipe_lines`
- `stock_ledger` (append-only trigger, `CHECK` constraints)
- `stock_reservations`, `stock_batches`
- `suppliers`, `purchase_receipts`, `purchase_lines`, `supplier_payments`
- `stock_counts`, `stock_count_lines`, `wastage_records`
- `inventory_alerts` (hysteresis state), `inventory_settings`
- Extensions to existing tables: `order_items` (`recipe_version_id`, `recipe_snapshot`, `unit_cost_paise`), `room_item_catalogue` (`inventory_item_id`, `qty_per_unit_base`).

---

## 11. Verification Plan (Vitest + Playwright)

1. **Worked Example Acceptance Test:** 2 kg Chicken bought → 8 plates Chilli Chicken (and all chicken dishes) available → 8 single-plate confirmed orders → chicken = 0, available = 0, 1 `"Out of stock: Chicken"` alert, auto-sold-out in POS/Waiter/KDS/Guest Portal → 9th order blocked → manager override succeeds with reason & logs negative stock → 1 kg more bought → 4 plates available, sold-out clears, alert re-arms.
2. **Concurrency Test:** 2 simultaneous orders for last 1 plate (only 1 succeeds) + 20 parallel orders (zero oversell) + multi-line order sharing Chicken checked in total.
3. **Lifecycle & Units Tests:** Held/cancelled guest order releases reservation; edited order adjusts delta; Preparing vs Ready consumption; remake wastage; staff meal ₹0 revenue; integer conversion property test (1000+ orders, zero float drift); Weighted Average & FIFO costing; weight-based dish; variant/option recipes; room item delivery deduction.
4. **Alerts, Ledger & RBAC Tests:** Low-stock hysteresis; grouped out-of-stock; quiet hours; append-only SQL trigger test; P&L reconciliation; offline count idempotency; all endpoints tested against all 6 roles (`owner`, `manager`, `reception`, `waiter`, `cook`, `housekeeping`).
5. **Playwright E2E (360px & Desktop):** Receive 2 kg chicken → set recipe → place 8 orders across POS & Guest Portal → verify auto-sold-out & alert → receive more stock → verify restoration.

---

## Decisions to Confirm Before/During Build (Defaults Proposed)

1. **Consumption Moment:** Default **`Preparing`** (when cook starts preparing KOT), configurable to `Ready` in Inventory Settings.
2. **Portion Alert Level:** Default **`3` portions** (shows `"Only a few left"` to guests, alerts staff).
3. **Costing Method:** Default **`Weighted Average`** (FIFO available as a Settings toggle).
4. **Cook Stock Permissions:** Default **Lead Cook only** can receive stock, log wastage, and run stock counts; regular cooks require toggling `"Allow all cooks to manage stock"` in Settings.
5. **Worked Example Recipe Mapping:** Confirm whether `250 g Chicken (raw)` should seed on **both** `Chilli Chicken` menu items (`Chicken Chilly/Manchurian/Garlic` and `Dry Chilly Chicken (6 pc.)`) or a specific one (seeded with `CONFIRM` tag).
