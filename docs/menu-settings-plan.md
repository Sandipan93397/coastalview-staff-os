# Coastal View Food Menu in Settings: Plan

Status: **PLAN ONLY. No code written yet. Waiting for "go".**

## 0. What I found in the repo (it changes the plan)

| Finding | Consequence |
|---|---|
| The database is not SQL. `apps/api/src/db/client.ts` is `MemoryDbClient`, which keeps everything in memory and persists to `apps/api/coastal_view.json`. There are no migrations (`db:migrate` points to a missing `migrate.ts`). | "Tables" become new collections in the same store. Collections are created empty on load if missing, so existing data files keep working. Seeds are TS or CSV scripts. |
| The current menu is a demo. `seed.ts` lines 396-421 hold 12 demo items (Masala Chai, Filter Coffee, and so on) with one `price_paise`, one `tax_percent` and an `is_veg` flag. There are no variants, options or diet E. | These are replaced. Demo items with no order history are removed. Any that have history are soft-deleted (inactive and hidden). |
| Hard-coded tax: `0.05` in `client.ts:1723` (POS order), `orders.router.ts:344` (cancel-item), `guest.router.ts:567` (guest estimate). `getEffectiveTaxRate` also falls back to `5`. | All of these are removed. Tax is resolved from the item's tax category through the existing tax engine, then snapshotted on the order line. |
| Menu already has `GET /orders/menu`, `GET /guest/menu`, `PATCH /orders/menu/:id/toggle-sold-out` (permission `menu:manage`, audit-logged), POS and guest order creation, KDS (`kitchen.router.ts`, `CookKDSPage.tsx`), invoices (`invoice-mapper.ts`) and PDF (`pdf-generator.service.ts`). | I extend these. I do not rebuild them. |
| Settings: `SettingsPage.tsx` has a tab list with a `restaurant` tab. `settings.router.ts` uses `checkSettingsAccess` (owner or manager only). Reception can only see hotel profile. | I add a "Restaurant Menu" tab. The server gets a separate view-only menu route group for reception. |
| `PermissionCode.MENU_MANAGE` exists, and `GstTaxCategory` and `computeGstTaxes` exist in `@coastal-view/shared`. | Reused. Tax categories are managed in the existing Tax & GST tab. I only add placeholders. |
| **The menu photos are NOT in `docs/reference/`.** It only has `coastal-view-reception.html` and `gst-invoice-a4.pdf`. The two photos exist only as chat uploads. | After "go" I copy them to `docs/reference/menu-1.jpg` and `menu-2.jpg`. I use them for the comparison. |

## 1. Decisions I will make unless you say otherwise

1. **Storage:** new collections in `MemoryDbClient` (JSON file), named exactly as in your data model: `menu_categories`, `menu_items`, `menu_variants`, `menu_item_options`, `menu_modifiers`, `menu_price_history`, `scheduled_price_changes`, `menu_notices`. The old `menuCategories` and `menuItems` records are migrated or replaced on load. I won't add Postgres.
2. **Hookah line:** the notice is stored as separate rows: (a) per-kg pricing line, (b) outside food, (c) contact, (d) "Drinks & hookah available". Row (d) is `enabled=false` with the TODO `CONFIRM WITH LAWYER: hookah and tobacco rules`. The guest portal **and** the printable PDF skip disabled notices. So the PDF will differ from the printed menu on that one line until you enable it.
3. **Photo key:** photos reuse the existing upload approach for room-items (`photo_url`). I'll check it and match it. Items start with no photo.
4. **Bar station:** `station` is stored (kitchen or bar) and shown on tickets. I will not build a separate bar screen. The KDS gets a station filter only.
5. **Variants vs base price:** items with variants have no base price. The ordering UI forces a variant choice, and the list shows "from ₹X". Items with free options have one price and a required option choice, so the option name goes on the ticket.
6. **Category time windows** (for example breakfast 7 to 11) are enforced on the server in IST. They apply to POS and the guest portal. Staff with POS access can override with a reason.
7. **Scheduled price changes:** applied by a 30-second server ticker plus a check on every menu read, so they never apply late. The clock is injectable, so tests use fake timers.
8. **Tax display:** one setting `menu_prices_tax_mode` = `exclusive` | `inclusive`. All of the menu stores the entered price. It is displayed as entered, with the GST % and the final price shown beside it in Settings. In inclusive mode the stored price is treated as the final price and the tax is backed out.

## 2. Seed and import

- `db/seeds/menu.csv`: one row per item, variant or option, with columns:
  `row_type (item|variant|option), item_code, category, name, name_hi, diet, price_paise, note, tax_category, station, needs_confirm, confirm_reason, by_weight`
  - `item_code` is a stable slug (`tea`, `sandwich`, `chicken-4-pc`, and so on). Slugs are generated from the printed name and kept even if the name is later edited.
  - Prices are written as integer paise (Tea = 3000).
- `apps/api/src/db/import-menu.ts` (`npm run menu:import -w @coastal-view/api [-- --force-prices] [-- --dry-run]`):
  - Upserts by `code`. A second run creates nothing. An existing item is **skipped**, so its price, name and flags are never overwritten.
  - `--force-prices` is the only way to overwrite prices. When used, it writes `menu_price_history` rows with reason "seed force".
  - Prints: categories created, items created, items skipped, items flagged CONFIRM.
- **Rows flagged `needs_confirm` (amber badge in Settings):**
  - Chilly Manchurian (8 pc.), diet tag.
  - Vola Fish Fry: variants "Price A" 250 and "Price B" 300, meaning unknown.
  - Baby Corn Chilly 220 and Mashroom Chilly 280, read as two items.
- **Tax categories:** seed placeholders `Food (restaurant)` and `Beverages`, each marked `CONFIRM WITH CA`. The rate is not in code. It comes from the existing tax-category records and slab config, which I'll check before deciding how to seed it. The 5% there today was set by a previous stage.
- `by_weight` is false for every item. The Fish & Chicken per-kg line is a notice only.
- The "Printed menu" categories each get a default tax category and a station. Unclear ones default to `Food`/kitchen. Mocktail defaults to `Beverages`, and I'll mark its station as **bar** only if you want it. I'll default to kitchen.
- Sandwich and Maggie get variants. So do Chowmin, Chicken (4 pc.) and Vola. Everything with a "(a/b/c)" list that shares one price gets free options.

## 3. API (all server-enforced)

New module `apps/api/src/modules/menu/` mounted at `/api/settings/menu`.

| Access | Routes |
|---|---|
| owner, manager | full read/write: categories, items, variants, options, modifiers, notices, bulk price preview/apply/undo, schedule/cancel, CSV validate/import/export, tax mode |
| reception | `GET` only (view). Every write returns 403. |
| waiter, cook, housekeeping | 403 on every route. (Cook and manager keep the existing kitchen sold-out toggle, using the existing `menu:manage` check.) |

- Price changes go through one function: `applyPriceChanges(batch, reason, effectiveAt)`. It is atomic, with all-or-nothing in-memory staging before save. It writes `menu_price_history` and `logAudit`.
- Undo batch is allowed only while no newer history row exists for any item in the batch. It writes inverse history and an audit row.
- CSV import: parse, validate everything (unknown category, bad price, duplicate name, bad diet), return a report. `dry_run=true` returns a preview. Apply refuses if any row is invalid.
- Order paths (POS, waiter, guest) read the menu from the DB, resolve the variant, option and tax, and **snapshot** name, variant, option, unit price, tax % and tax category on the order line. This extends `OrderItemRecord`. Folio lines and invoices already copy from the order line, and I'll verify that.
- Guest order submit re-checks prices. On a mismatch the server responds `409 { code: "PRICE_CHANGED", items, newTotal }`. The portal shows the new total and asks for a confirm, then resubmits with `acceptPriceVersion`. Sold-out or hidden items in a stale cart get the same correction flow.
- Sold-out: checked on every order path and filtered out of menu reads, so the item shows "Back soon" and can't be added.

## 4. UI (reusing the existing pages and UI kit)

- **Settings > Restaurant Menu** tab, with sub-views: Categories, Items, Prices (table with inline edit and Save/Cancel, unsaved-change prompt), Bulk change, Scheduled changes, Import/Export, Notices, Tax display.
- Filters: search, category, diet, sold out, hidden, price range, changed recently.
- Every price field shows the GST % and the with-tax price.
- Drag-to-reorder for categories and items. Delete only when empty, otherwise deactivate.
- Mobile (360px): tables turn into cards.
- Reception sees the same tab read-only. Fields are disabled and no save buttons are shown.
- POS (`POSModal`/`WaiterPage`): reads the new menu, shows diet badges and the variant/option picker.
- Guest portal menu tab: same, plus the price-changed confirmation, "Back soon" state, and the hookah notice hidden unless enabled.
- KDS (`CookKDSPage`): tickets show name, variant, option and note. A sold-out quick toggle uses the existing route.
- Invoices and bills: `invoice-mapper.ts` carries name, variant, quantity, rate and tax from the snapshot.
- Reports: the POS analytics group by name and category from the snapshot (to be checked).
- **Printable menu** page and `GET /api/menu/print.pdf` (A4), using the existing PDF generator and `coastal-view-logo.jpg`.
- Diet badge component: square with the letter V (green), E (yellow), N (red).
- Money is formatted with the shared `formatPaiseToINR` and Indian grouping (₹1,23,456), verified.

## 5. Tests (vitest + supertest, in `apps/api/test/menu-settings.test.ts`)

All of your listed tests, mapped:

1. Import: every category and item, prices match the CSV, variants and options attached, second run changes nothing.
2. Photo spot checks: Tea 30, Sandwich 80/100/120, Chicken 250/280/300, Chicken Biriyani 250, Elish / Mutton Thali 550, Fresh Lime Soda 60.
3. Price edit changes POS and guest menu immediately, and does not change an issued invoice or an open order.
4. Scheduled change applies on time with fake timers, and can be cancelled.
5. Bulk: preview is accurate, apply is atomic (forced mid-failure leaves nothing), undo works, and history and audit rows exist.
6. CSV: invalid rows are rejected with a report and nothing is applied.
7. Sold-out can't be ordered in POS or the portal, and a stale cart gets the confirmation.
8. Integer paise and Indian grouping.
9. RBAC: reception GET 200 and writes 403. Waiter, cook and housekeeping get 403.
10. Printable menu matches the DB after a price change.
11. 360px layout: **needs a decision, see below.**

I will also update the existing tests that assume the old demo menu (`stage3-pos`, `stage5-guest-portal`, others found by running the full suite first) and run the whole suite before and after, so regressions are visible.

## 6. Files expected to change

- New: `db/seeds/menu.csv`, `apps/api/src/db/import-menu.ts`, `apps/api/src/modules/menu/*` (router, service, csv, pricing), `apps/web/src/pages/settings/RestaurantMenuTab.tsx` (+ subcomponents), `DietBadge.tsx`, printable menu page, `apps/api/test/menu-settings.test.ts`, `docs/reference/menu-1.jpg` and `menu-2.jpg`.
- Edited: `db/client.ts` (collections, order-line snapshot, remove 0.05), `db/seed.ts` (remove demo menu), `orders.router.ts`, `guest.router.ts`, `kitchen.router.ts`, `invoice-mapper.ts`, `app.ts`, `SettingsPage.tsx`, `POSModal.tsx`, `WaiterPage.tsx`, `GuestPortalPage.tsx`, `CookKDSPage.tsx`, `packages/shared/src/index.ts` (DTOs), the existing tests listed above.

## 7. Questions I need answered (my defaults in bold)

1. **Remove the 12 demo menu items** (soft-delete those with history). Yes or no?
2. Hide the hookah line from the **PDF as well as the portal** until enabled?
3. Bar station: **store it only, no separate bar screen**?
4. 360px test: the web app may have no browser test tooling. **I'll add a light jsdom/component test that checks the card layout renders below the breakpoint**, instead of a real browser run. OK?
5. Mocktail category: **kitchen station** by default, or bar?
6. Printable PDF: OK to **reuse the existing PDF generator** (I'll check what it uses before relying on it)?

## 8. Photo comparison

After the import I compare every item and price against `menu-1.jpg` and `menu-2.jpg` and report each difference. Reading the photos before coding, I did not see any price mismatch with your list. I read the two Vola prices as 250 / 300 and Baby Corn / Mashroom as 220 / 280. The full check comes after the import.

**Reply "go" to start, or tell me what to change.**

## 9. Decisions confirmed by the owner (supersede the defaults above)

1. Demo menu: remove all 12 demo items. Soft-delete any with order history; delete the rest fully. Print the list of removed items in the report. Never touch real menu items or old bills.
2. Hookah line: hidden from the guest portal and the printable PDF until enabled. New setting "Show menu footer notice: hookah line" (off by default), with the TODO "CONFIRM WITH LAWYER: hookah and tobacco rules". The report must note that the PDF differs from the printed menu by that one line.
3. Station (kitchen or bar) is stored on items only. No bar screen. The data supports adding one later.
4. Mocktail category defaults to the kitchen station. It can be changed in Settings.
5. 360px: a light component test now. Add a TODO to run a real-browser 360px phone-size test of the Settings menu tables before launch.
6. Still open, no answer needed unless it matters: reusing the existing PDF generator (I will check what it uses first).
