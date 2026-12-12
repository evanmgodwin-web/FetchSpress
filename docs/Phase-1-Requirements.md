# Catalogue and purchase order management — Phase 1

## Goal and scope

Give a small product business one place to maintain its catalogue, compare supplier costs, track purchase orders, and record payments made outside the app. Pilot with BitLounger. Use the Airtable Orders – Overview as a workflow reference: All orders, Pending, In Production, Shipped and Delivered views, with order date, status, supplier, subtotal, balance and documents visible. Build an original interface. Add Canceled as a status filter. Airtable's Track Cycle Time column is deferred.

Ship a responsive web app for the pilot. Design the backend for multiple business workspaces and future native clients. Defer app-store releases, subscription checkout, inventory on hand, partial receipts, Shopify and email integrations, purchase order sending, tax/duties, accounting sync and supplier payment processing.

## Platform

Use Claude Code to implement in a Git repository you control. Use TypeScript, Next.js for the web app and versioned server endpoints, Vercel for web deployment, and Supabase for Postgres, Auth and private Storage. Replit Agent is a viable faster-start alternative for authoring and preview. Give it the same schema and API requirements and keep a Git copy and SQL migrations. Avoid making Replit-specific services prerequisites for the data model or runtime if you intend to deploy elsewhere.

For native iOS and Android, use Expo/React Native against the same authenticated API. Begin with order lookup, status changes, and camera/document upload. Keep full order entry on desktop and responsive web during the pilot. Add one subscription per workspace via Stripe Checkout and Customer Portal when paid web access launches. Store entitlement state server-side and update it using verified, idempotently processed Stripe events. Keep SaaS billing separate from purchase-order payment records. Verify Apple and Google rules for the intended distribution, storefronts and purchase flow before implementing native billing or purchase links.

References: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [Replit mobile](https://replit.com/mobile-apps), [Expo submission](https://docs.expo.dev/submit/introduction/), [Stripe subscription events](https://docs.stripe.com/billing/subscriptions/webhooks), [Apple App Review](https://developer.apple.com/app-store/review/guidelines/), [Google Play payments policy](https://support.google.com/googleplay/android-developer/answer/10281818).

## Data model

Use UUID primary keys. Include workspace ID on business records and enforce same-workspace relations with composite foreign keys. Use database constraints as well as form validation.

| Entity | Fields and rules |
| --- | --- |
| Workspaces and memberships | Workspace name, currency, timezone, user membership and role. Support Owner and Member. Owner manages members and settings. Both can manage catalogue and orders. Bootstrap the pilot with one workspace. |
| Suppliers | Company name required. Address, primary contact name, phone, WhatsApp, email, contact photo and notes optional. Store phone and WhatsApp as strings. Archive suppliers with history. |
| Brands and systems | Workspace-managed lookup values with no duplicate names within their scope. A system belongs to a brand and a selected system must match that brand. Seed Nintendo, Sega and Sony as editable examples. |
| Products | Name and SKU required. Primary image, brand, system, dimensions, GTIN, MSRP, notes and attachments. Enforce case-insensitive SKU uniqueness per workspace. Store GTIN as text to retain leading zeroes and validate its format and check digit when supplied. If dimensions are supplied, require all three positive values, support mm/cm/in with mm default, preserve entry unit and normalize to mm for comparisons. Document the orientation as length × width × height. |
| Supplier products | Unique product/supplier pair with required nonnegative current unit cost. Store all costs in workspace currency for Phase 1. Allow archive/reactivation. |
| Orders | Internal immutable order number unique per workspace, optional supplier invoice number, required order date, required production days (whole business days, 1 to 365), supplier, status, optional documents, and zero or more freight charges (each with an amount and an optional Express or Ocean Freight method). The system records the date the order's status became Delivered and derives cycle time from it. Status defaults to In Production. Allowed statuses are Pending, In Production, Shipped, Delivered and Canceled. |
| Order lines | Order, product, required positive integer quantity, required nonnegative unit cost snapshot. Unique order/product. Keep the product name and SKU as snapshots so historic orders remain readable after catalogue edits. |
| Payments | Order, type (Deposit, Balance or Shipping), positive amount, date and optional confirmation number. Shipping requires Express or Ocean Freight. Store creator and timestamps and retain voided records with reason. |
| Files | Private storage object, original name, content type, size, uploader and parent record. Support product images, supplier contact photos, product attachments and order documents. |
| Audit events | Actor, time, record, action and relevant previous/new values for submitted order price or quantity changes, freight adjustments, cost updates and payment voids. |

## Screens and workflows

### Suppliers

List, search, create, edit and archive suppliers. On detail show contact info, supplier order history with date, order number, status and total, and a linked price list from supplier-product records showing SKU, product name and current cost. Preserve the ability to view an archived supplier from historical orders.

### Catalogue

List and search by item name, SKU and GTIN. Filter by brand, system and supplier. On create/edit, select an existing supplier or create one inline, then enter a unit cost before saving the relationship. Show every linked supplier with its own cost. Supplier and product views read the same price record.

Product detail shows all fields, attachments, supplier prices and linked order history. Display latest qualifying order date, line quantity, supplier and linked internal order number. Define latest as greatest order date, then latest creation time, then ID. Exclude Canceled orders. Display gross product margin as (MSRP − latest order unit cost) ÷ MSRP × 100. Exclude freight and display unavailable when MSRP is blank or zero or there is no qualifying order. Example: MSRP $20 and latest unit cost $8 yields 60%.

### Purchase orders

The Orders list defaults to All orders and provides status tabs/filters, search by internal order or invoice number, supplier and date filters, and links to order details. Show order date, order number, cycle time, status, supplier, product subtotal, grand total, outstanding balance and documents. Cycle time is the number of days between the order date and the date the status changed to Delivered, counts up daily (to today in the workspace time zone) while the order is open, freezes when the status becomes Delivered, and is blank for Canceled orders. Use compact cards on phones.

1. **Order details.** Select supplier, date and status and optionally enter invoice number and upload documents. Require at least one line on save. Supplier can change before the first save, with explicit acknowledgement that changing supplier clears line costs and any pending price updates. Keep supplier fixed after creation.
2. **Products.** Use a searchable catalogue selector. Prioritize products already linked to the supplier. Default to the supplier-specific cost. If no relationship exists, allow manual cost entry. Disable already-selected products and reject duplicates server-side. Support multiple lines without a product-count cap in the UI. Require cost and quantity per line. When a default price changes, ask “Update this supplier’s catalogue cost for this product?” Default to order-only. For unlinked products, offer to save the entered cost and create the supplier relationship. Commit all opted-in price updates in the same transaction as the successful order save. Historical order snapshots stay fixed when catalogue prices change.
3. **Payments.** Show subtotal, shipping, grand total, paid to date and remaining balance. Record deposits, balance payments and freight payments manually. Allow multiple payments of each type. Require amount and date. Require shipping method for Shipping only. Payment submissions and order creation must be safe to retry without duplicate records. Correct a mistaken payment by voiding it and entering a replacement, with an audit record. Prevent changes to order lines after the first active payment in Phase 1. Allow status updates and supporting document uploads afterward. Canceling preserves the order and its payment history.

### Finances (forecast)
A Finances section forecasts what is owed and when. It has two tabs.
- **Projection:** rollup tiles (balances due in the next 30 days, past due, completing soon, due after 30 days), a
  "Coming due" breakdown by week, and an Upcoming payments table with one row per order that still has an unpaid
  product balance: due date, order, supplier, production days, how soon, and the outstanding balance.
- **Payments:** every recorded payment across orders, newest first, with a paid-in-last-30-days total.
The dashboard (Home) shows a "Coming up" card listing orders scheduled to complete soon and the 30-day balance rollup.
Rules are in change-log decisions 22 to 27.

### Financial rules

Use one configured currency per workspace in Phase 1, default USD for the pilot. Store monetary values as fixed-precision decimals. Allow up to four decimal places on merchandise unit costs, round quantity × unit cost to the currency's minor unit per line, then sum. Calculate financial totals server-side from their source records.

- Product subtotal = sum of extended line costs.
- Active shipping payments = sum of Shipping payments excluding voids.
- Shipping charge = sum of the freight charges entered on the order. An order can carry several, for example part shipped Express and the rest by Ocean Freight. When no freight charge is entered, infer the freight charge from active shipping payments, which matches the requested Airtable-style entry workflow. Label the inferred amount as such. Once any freight charge is entered, the entered charges replace the inferred amount, and existing payments still count once.
- Grand total = product subtotal + shipping charge.
- Total paid = sum of all active payment types.
- Net balance = grand total − total paid. Show a credit explicitly when net balance is negative. When freight has neither a charge nor a payment, flag freight as unrecorded unless the user explicitly records a zero freight charge.
- With $1,000 merchandise, a $300 deposit and $120 freight already charged, remaining is $820. A $120 Shipping payment brings it to $700. If no freight charge was entered first, recording the same $120 shipping payment increases both total and paid by $120, so outstanding remains $700. This distinguishes recording new freight from paying an existing charge.
- If actual shipping payments exceed the entered freight charges, show the discrepancy (in total and by freight method) and allow audited freight charge changes. Voiding a payment immediately recalculates balances and any inferred freight.

## Application and data guarantees

- Authenticate all business endpoints. Derive membership from the signed-in user and enforce it on every operation, including order history queries, search, links, exports and file access. Use Supabase RLS and private buckets with short-lived authorized download links. Keep service secrets server-side.
- Expose versioned API endpoints for catalogue, supplier prices, orders, payments and file upload/download. Keep business rules in shared backend logic. Generate totals and history on the server. Paginate lists.
- Use atomic order mutations and concurrency checks to avoid overwriting another user's edit or an intervening supplier price update. Use request idempotency keys for creates and a unique constraint on order number. Generate numbers server-side. Record explicit dates as dates and audit times in UTC.
- Validate uploaded type and size server-side. Authorize parent record before issuing an upload or download. Use separate development and production environments. Use SQL migrations, test seed data and a documented local setup. Keep production supplier files private.
- Plan a pilot Airtable import only if exports are supplied. Map supplier/product IDs, supplier-product prices, order lines, historical unit costs, payments and attachments. Run a dry run, report duplicates and missing relationships, reconcile counts and totals, and preserve source IDs to make repeated imports safe. Flag missing historical costs for review instead of filling them with the current catalogue price.

## Build sequence and acceptance tests

1. Build workspace authentication, schema, migrations and authorization. Verify a user from one workspace cannot read or edit another workspace's records or open its files, even by URL.
2. Build suppliers and catalogue. Verify one SKU can have two supplier prices, supplier-detail and product-detail values agree, and inline supplier creation behaves like selection. Verify dimensions and GTIN round-trip with their units and leading zeroes.
3. Build orders. Verify the selected supplier's price populates, a manually edited cost is order-only by default, explicit opt-in updates future defaults, duplicate lines are rejected, and a failed save leaves catalogue prices untouched. Verify order history and margin use snapshot cost, and canceled orders do not become latest.
4. Build payment entry and balances. Verify both freight scenarios above, split payments, payment voids, zero quoted freight, overpayment credits, and duplicate submission handling.
5. Run the pilot on desktop and phone. Verify catalogue search, order entry, supplier contact access, invoice/document upload, status changes and payment entry. Seed one realistic order with multiple products. Provide deployment and migration instructions.
6. After the pilot, implement web subscription entitlements and native mobile in separate releases. Validate the mobile app against the same API without introducing a second source of truth.

## Implementation handoff

Give this document to Claude Code or Replit Agent. Ask it to produce a schema and implementation plan first, then implement one acceptance-test milestone at a time. Start with the workspace model, SQL migrations, authorization and seed data. Use the facts in this document as the source of truth for the new app. Track schema, business rule and scope changes in this file before implementing them.


## Change log (schema, business-rule and scope decisions)

### 2026-12-03 — Milestone 1 (workspace model, schema, RLS, seed)

Scope: database only (Supabase Auth integration, Postgres schema and migrations, RLS, private storage bucket and read
policy, seed data, SQL acceptance script). No Next.js scaffold, API endpoints or UI yet.

Decisions where the spec was ambiguous or conflicting:

1. **Money precision.** Payments, quoted shipping and MSRP are `money_amt` (2 decimals); merchandise unit costs are
   `unit_cost_amt` (4 decimals). Extra precision is rejected, not rounded. This assumes a 2-decimal currency, so
   zero- and three-decimal currencies (e.g. JPY, KWD) are unsupported in Phase 1. The workspace currency is locked
   after creation so existing amounts cannot be silently relabelled.
2. **"Submitted" orders.** No draft status exists. Line price/quantity changes and removals are audited for any order
   that existed before the current transaction; lines written in the order-creating transaction are not.
3. **Line lock.** Lines are locked while the order has at least one active payment. Voiding every payment unlocks them.
4. **Order numbers.** `PO-00001` style, per workspace, always generated by a trigger (clients cannot supply one) and
   immutable. The Airtable import will need a separate source-ID column.
5. **Freight.** `orders.quoted_shipping_charge` is nullable: NULL = not entered (infer from shipping payments),
   0 = explicit zero. `payments.freight_method` is required for Shipping payments and forbidden otherwise.
   `orders.freight_method` is the optional quoted method.
6. **Files.** Exactly one parent per file (product, supplier or order) via composite FKs. A product's primary image
   and a supplier's contact photo must be files belonging to that product/supplier. `storage_path` must start with the
   workspace ID. Max 25 MiB. Clients cannot write to storage; uploads use server-issued signed URLs after the API has
   authorised the parent record and inserted the `files` row. A storage object is readable only if a `files` row exists
   in a workspace the user belongs to.
7. **Deletes.** No client deletes on suppliers, supplier prices, orders, payments, files or audit events. Brands,
   systems and products can be deleted by members when nothing references them.
8. **Workspace creation** is service-role only (`private.provision_workspace`). Owners manage members by inserting
   `workspace_members` rows for existing user IDs; an invitation flow is deferred. At least one Owner is always kept.
9. **Audit actor.** `auth.uid()`, or the `app.actor_id` setting when the server uses the service role.
10. **Idempotency.** `idempotency_key` columns with partial unique indexes on orders and payments; the API returns the
    existing record on conflict. Order and payment creates are the only keyed endpoints in Phase 1.
11. **Concurrency.** Mutable tables carry `row_version`, always `old + 1` after an update; the API should update
    `where id = ? and row_version = ?`.
12. **Not included in milestone 1:** trigram/full-text search indexes, derived totals and balances, margin, API
    routes, UI.

### 2026-12-03 (evening) — Multiple freight charges and cycle time

Requested changes: an order can carry more than one freight charge, and the Orders list shows a calculated cycle time.
This replaces decision 5 above for the order-level freight fields.

13. **Freight charges are a child table.** `public.order_freight_charges` (id, workspace_id, order_id, optional method,
    amount >= 0, timestamps) replaces `orders.quoted_shipping_charge` and `orders.freight_method`, which are dropped
    after existing values are copied into charge rows. Shipping charge on an order = the sum of its charges. With no
    charge rows, it is inferred from active shipping payments as before. A single charge of 0 is the explicit
    "no freight charge" record. Adding, changing and removing a charge is audited (`freight_charge_added`,
    `freight_adjustment`, `freight_charge_removed`, recorded against the order). Charges are editable at any time,
    including after payments, because they do not change order lines.
14. **Discrepancy by method.** The order screen compares charged and paid shipping per method, so an Express
    overpayment is visible even if the Ocean Freight charge is still unpaid. The balance rules are unchanged.
15. **Cycle time.** `orders.delivered_on` (date) is set by a trigger when status changes to Delivered, using the
    workspace time zone, and cleared if the status moves away from Delivered. Clients cannot write it. A generated
    column `orders.cycle_time_days = delivered_on - order_date` supplies the number, which is NULL until delivered.
    Moving a delivered order out of Delivered and back sets a new date. Orders delivered before this change have no
    delivery date until their status is changed again.
16. **Running cycle time.** While an order is open (not Delivered, not Canceled) the displayed cycle time is
    `today (workspace time zone) - order_date`, computed at read time and never stored, so it needs no daily job.
    On Delivered it freezes at the stored `cycle_time_days`. Canceled orders show blank. Average cycle time counts
    delivered orders only. The stored column stays NULL until delivery; the app computes the running value.
17. **Use for margin (supplier price flag).** Margin cost comes from the latest non-canceled order's unit cost, and that
    order's supplier price is flagged "Use for margin" automatically. With no qualifying order, a product's only
    active supplier is flagged by default; with several, the user ticks one, and margin shows unavailable until one is
    ticked. At most one active supplier price per product is flagged. Archiving a flagged price clears the flag.
    Schema: `supplier_products.use_for_margin` (migration 20261208000100). A partial unique index allows one active
    flagged price per product, a check forbids flagging an archived price, and a trigger flags a product's first
    active price by default, swaps the flag atomically when another price is flagged, clears it on archive, and
    audits changes as `margin_flag_change`. The rule that a qualifying order's snapshot cost overrides the flag is
    applied when margin is read, not stored. The prototype stores that override by moving the flag; the database
    does not, which is deliberate so order activity never rewrites catalogue data.
18. **Home dashboard (prototype addition, not yet in the schema).** A Home page opens the app: summary tiles and a
    "Daily summary" of order insights (largest balance, longest-open order, unrecorded freight, supplier share,
    delivered average). The prototype writes these with fixed rules and refreshes them once per workspace day. A live
    AI summary would need the backend and is out of Phase 1 unless added to scope.
19. **Product images (prototype addition, not yet in the schema).** A product can have one image (JPEG, PNG, WebP or
    GIF, up to 10 MB), shown in the Catalogue list, as a card grid option and on the product page. Production needs a
    private storage object plus `products.image_file_id`, served by signed URL like other files. The prototype holds
    the image inline.
20. **Product cost chart (prototype addition).** The product page charts unit cost from non-canceled orders over a
    selectable range. It reads existing order lines, so it needs no new table.
21. **Documents at order creation (prototype addition).** Files can be attached while creating an order and are saved
    under its Documents. In production the order must be created first, then files uploaded through signed upload
    URLs, so the new-order form needs a pending-file step.

### 2026-12-09 — Production days and the Finances forecast
22. **Production days (required).** Every order has `production_days`, a whole number of business days from 1 to 365,
    required when adding an order and editable until the order is Delivered or Canceled. It is audited
    (`production_days_change`). Existing orders were backfilled with 30 and should be reviewed.
23. **Estimated ready date.** `production_ends_on` = order date plus production days in business days (generated
    column). Day 1 is the first business day after the order date.
24. **Business days skip weekends only.** Holidays are not modeled; a per-workspace holiday calendar is a later
    option. A start date on a weekend counts from the next business day.
25. **Completing-soon signal.** An order in Pending or In Production is "completing soon" when its estimated ready
    date is 5 or fewer business days away, including today. After that date it shows "Past ready date" until its status
    moves on. Shipped, Delivered and Canceled orders never signal. Shown on the Orders list, the order page, Home and
    Finances.
26. **Projected balance and due date.** Projected balance = product subtotal minus active deposit and balance
    payments. Freight and shipping payments are excluded, because their timing is not tied to production. The
    projected due date is the estimated ready date. Orders with no unpaid product balance, and Canceled orders, are
    omitted. A balance whose due date has passed is "past due" and stays listed (including on Shipped and Delivered
    orders). Provided by the `projected_payments` view (security invoker, so RLS applies).
27. **30-day rollup.** "Due in the next 30 days" sums projected balances due from today through today plus 30 days.
    Past-due balances are shown separately and are not included in that figure. Balances later than 30 days are
    shown as "Due after 30 days".

Confirmed by Evan (2026-12-09): the production clock starts on the order date; the completing-soon signal fires on the
5th business day before the estimated ready date; the rollup and projection use product balances only (freight excluded).

### 2026-12-09 (night) — Finances chart
28. **Coming due chart.** The Projection tab ends with a full-width "Coming due" chart in the same style as the product
    page's Purchase trends: bars of projected balances by week or by month, over 30 days, 60 days, 90 days, 6 months or
    all upcoming. Past-due balances show as a first bar in red. Balances beyond the chosen period are noted under the
    chart. The Completing soon list sits beside Upcoming payments, above the chart.

29. **Sign-up and login portal.** Signed-out visitors see a portal, not the app. The default view is Login (email and password, or Continue with Google), with Forgot password and "Looking to sign up?" links. Sign-up takes email and password (at least 8 characters, one letter and one number) plus acceptance of terms, then sends a confirmation email (link valid 24 hours). Unverified accounts cannot log in and can request a resend (30 second spacing). Production: Supabase Auth, email and password with "Confirm email" on, Google OAuth provider, custom SMTP, redirect URLs for each environment. Prototype: auth is simulated in memory and messages appear in a "Demo inbox"; no password or email leaves the page.
30. **Account-enumeration safety.** Login errors say only "email or password is not correct". Sign-up with an existing address and forgot-password for an unknown address show the same screen as success; the existing owner gets an email instead. After 5 failed logins an address is locked for 1 minute (production: Supabase rate limits plus CAPTCHA at the edge).
31. **Password reset.** Forgot password emails a single-use link valid 60 minutes; it opens a new-password form (same password rule, confirm field). Used or expired links show a "no longer works" screen with a way to request another. Accounts that use Google only get an email pointing them to Google instead of a reset link.
32. **First-login workspace step.** A user with no workspace sees "Set up your workspace" (name, time zone, currency) and becomes its owner. In production this calls a server route that uses the service-role key to run private.provision_workspace; the browser never holds that key. Joining an existing workspace by invitation is out of scope for Phase 1. Payment collection and the marketing site are deferred, as requested.

### 2026-12-09 (late) — Shopify product import
33. **Shopify product import (new milestone after the Phase 1 catalogue; moves Shopify product import out of the deferred list).** Owners connect a store in Workspace settings; Members can run an import once connected. Read-only: the app requests only `read_products`. Credentials are created in Shopify's Dev Dashboard (admin-created custom apps can no longer be made). The server exchanges the client ID and secret for an Admin API token (client credentials grant: 24-hour token, renewed automatically; if the app and store are in different Shopify organizations, use the standard OAuth install flow instead). Secrets are stored encrypted server-side, never returned to the browser, and the service-role key and Shopify token never reach client code. Products are read through the Admin GraphQL API, using a bulk operation for large catalogues. Draft and archived products are excluded unless the user opts in.
34. **Import flow and rules.** Four steps: Connect, Map fields, Review (dry run), Done. Defaults map title to Name, variant SKU to SKU, barcode to GTIN, price to MSRP, vendor to Brand, product type to System; the user may remap any field, Name and SKU are required, and no field is mapped twice. Every variant imports as its own product (name gets the variant title appended) unless the user chooses first variant only. Rows with no SKU or a SKU repeated earlier in the feed (case-insensitive) are skipped with a reason. An invalid barcode is imported blank with a warning (GTIN check digit rules still apply). Missing brands and systems are created if the user allows it; a system without a brand is left blank. Existing products are matched by stored Shopify variant ID, then case-insensitive SKU; updates change only mapped fields with a non-blank incoming value and never blank out existing data. Nothing is written until the user confirms, and each created or updated product is audited with source "shopify". Re-running is safe and creates no duplicates.
35. **Not imported automatically.** Dimensions (Shopify has no standard size field; a metafield mapping is possible later), cost per item (shown as a suggestion only, because a cost belongs to a supplier price), and images (the production import downloads each into private storage; the prototype does not). Needs a source-ID column on products (shopify_product_id, shopify_variant_id, unique per workspace) in the real schema; not yet in a migration.

### 2026-12-09 (late) — Finances layout and History tab
36. **Projection layout.** The Coming due chart now sits directly under the summary tiles and above Upcoming payments, which takes the full width. The Completing soon list is hidden until the Completing soon tile is selected; it then opens in an overlay drawer from the left (closes with the close button, the backdrop, Escape, or by following an order link; focus is trapped while open and returned to the tile on close).
37. **History tab (was Payments).** Same layout as Projection: summary tiles, then a "Historic spend" bar chart, then the Recorded payments table underneath. Historic spend sums every non-voided payment (all types, freight included) dated today or earlier, grouped by week or month, looking backwards: 30 days, 60 days, 90 days, 6 months, 12 months, YTD (since Jan 1) or All time. Earlier payments outside the period are noted under the chart. The Recorded payments table is not filtered by the chart period. The old route `finances-payments` still opens History.

### 2026-12-10 — Orders view toggle, tracking URL, naming
38. **Orders list view toggle.** Orders has the same Table / Cards toggle as the Catalogue (desktop only; phones always show cards). The choice is kept while the user stays in the session.
39. **Tracking URL.** Orders gain an optional tracking URL, edited in a Tracking card on the order detail page (any order status). Only http and https links are accepted (2,048 characters at most, no spaces); a link typed without a scheme gets https:// added. Changes are audited. Database: `orders.tracking_url` with a web-link check constraint and an audit trigger (migration 20261210000100).
40. **Track button.** The Orders list shows a Track button on every order, in both table (new Tracking column) and card views. It is disabled when the order has no tracking URL and otherwise opens the URL in a new browser tab (`rel="noopener noreferrer"`).
41. **Labels and name.** The order detail card formerly labeled "Lines" is now "Products" (the new-order summary count too). The app is named FetchSpress (page title, navigation, sign-in screens and emails).

### 2026-12-10 (late) — Sample data
42. **Prototype sample data.** The BitLounger workspace now has 12 products, 2 suppliers and 10 orders. Product names, SKUs, GTINs, MSRPs, sizes, brands, systems and supplier costs come from the owner's Airtable "Product Catalog" export (cases and stands). Four products carry a second supplier price taken from the export's "old supplier" notes; the old supplier's name was not in the export, so the other supplier is assumed. Orders, quantities, payments, freight and tracking links are invented. Order dates are set relative to today when the prototype loads or is reset, so the Finances views always show a spread: three delivered (one with two freight charges, one with freight known only from a payment), one canceled after a deposit, two shipped with tracking links, one in production past its ready date, one finishing within five business days, one due inside 30 days, and one pending and due after 30 days. Airtable images are not loaded. The database seed (supabase/seed.sql) is not yet updated to match.

### 2026-12-10 (late) — Mobile navigation
43. **Mobile bottom navigation.** Below 900 px the fixed bottom bar shows Home, Orders and Finances, plus a fourth "More" button. More opens a bottom sheet listing every section (Home, Orders, Catalogue, Suppliers, Finances, Workspace, Rule checks) with the current one highlighted. Choosing an item closes the sheet and navigates. The sheet also closes with the close button, a tap on the backdrop or Escape; focus is trapped while open and returns to More on close. More is highlighted whenever the current page belongs to a section that is not one of the three bar tabs. Desktop keeps the full icon rail unchanged.

### Inventory receiving (decisions 44-49)
44. **Receive Inventory** is a primary button at the top of the order detail page, shown only when the order status is Delivered and the order has no receipt yet. Afterwards the page shows an "Inventory received" tag and a "View receipt" button. One receipt per order (my choice; partial or repeat receipts are out of scope for Phase 1).
45. **Receive dialog**: bottom sheet on phones, centered modal on desktop. One row per product on the order, with a cartons box on the right (whole number 0-9999, blank = 0), photo controls, and a running total of cartons in a sticky footer. Save needs at least one product with cartons > 0. Closes on Escape and traps focus.
46. **Photos** (one per carton): phones use camera capture or the photo library (several at once); desktop shows a QR code panel after "Add photos" so a phone can capture, plus "Upload from this computer". Photos are a soft requirement: progress shows "N of M photos", saving is allowed with fewer, and the receipt is tagged "N photos missing". Images are resized (about 1280 px JPEG) before storage. In the prototype the QR only opens the app and phone-to-desktop sync is simulated; real sync needs the backend (realtime channel plus private Storage).
47. **Inventory** is a new top-level section with tabs On hand (every catalogue product and its cartons) and Received (receipts, each with its photos). Cartons on hand = received minus broken. The product page shows Cartons on hand.
48. **Break Carton** removes one carton (disabled at 0), with an Undo banner instead of a confirm dialog. If a break leaves exactly 1 carton the product is flagged Reorder; at 0 it is "Out of stock · reorder". The flag clears when new cartons are received. Products never stocked show "No stock recorded".
49. **Dashboard**: Home gets a "Reorder soon" tile and card, and the Daily summary mentions reorder products, cartons on hand and delivered orders not yet received.
Database layer: `supabase/migrations/20261211000100_inventory.sql`. Tables `inventory_receipts` (one per order, RCV-xxxxx numbers per workspace), `inventory_receipt_lines`, `inventory_receipt_photos` (path in the private `workspace-files` bucket, max 40 per line) and `inventory_events` (append-only carton log; a break can be voided by Undo within 15 minutes by the same person while it is the product's latest event). Clients have read-only access under row level security; all writes go through `receive_inventory(order, lines)`, `break_carton(product)` and `undo_carton_break(event)`. Views `inventory_levels` (cartons on hand, needs_reorder, stock_status) and `inventory_receipt_summaries` (totals, photos missing) feed the UI and dashboard. Photo rows are written by the server after it issues a signed upload URL (same pattern as `files`). Covered by 54 checks in `supabase/tests/milestone1.sql`. Not yet done: seed.sql still holds the older sample data (no inventory in it) and the sample data from the prototype has not been ported.
50. **Break Carton interaction.** Break carton opens a small dialog with a carton and a "Slide to cut the tape" slider. Nothing changes until the slider reaches the end; then the carton is broken, the lid pops open with confetti and a short message (a warning variant if 1 or 0 remain), and the Undo banner is still available. Never mind and Escape cancel without changes.

### Web app (decisions 51-53)
51. **Web app slice 1** (Next.js App Router, TypeScript, `src/`): sign in, create account, sign out; first-run workspace setup; read-only Catalogue (search, brand/system, MSRP, cartons on hand, reorder tags). All data access runs as the signed-in user, so row level security applies. The service-role key is not used by the app yet and must never be read in browser-reachable code. Next slices: product create/edit, suppliers, orders, finances, inventory receiving, Shopify import.
52. **Workspace creation** is `public.create_workspace(name, currency, time zone)`: signed-in users only, creator becomes Owner, default brands and systems seeded, at most 5 workspaces per person.
53. **Auth emails**: sign-up uses Supabase email confirmation; confirmation links land on `/auth/callback`, which must be in Supabase's redirect URL list. The built-in email sender is rate-limited; use a custom SMTP provider before real users.

### Porting the prototype to the app (decisions 54-55)
54. **Port plan.** The prototype is ported to the Next.js app in slices, each a pull request that must pass the Vercel build before the next starts: (2) Orders and Inventory basics; (3) products create/edit/detail and suppliers; (4) order creation, payments and freight; (5) Home dashboard and Finances; (6) carton photos and the QR capture flow (Storage signed uploads, realtime sync); (7) Shopify import (server-side, service role never in the browser); (8) polish: mobile bottom navigation, Break Carton animation, cards/table toggle.
55. **Slice 2 scope.** Orders list (status filter, totals, balance, Track button), order detail (status change, tracking URL, products, payments, freight totals, Receive Inventory when Delivered), Receive Inventory form (cartons only), Inventory On hand with Break carton and Undo, Received list and receipt detail.
56. **Slice 3 scope.** Products: create, edit (name, SKU, brand/system, MSRP, GTIN, size with unit, notes), detail page with cartons on hand, supplier prices (add, archive, margin at MSRP, the database's "used for margin" flag shown). Suppliers: list (active or including archived), create, edit, archive and restore (never delete). Duplicate SKUs are reported in plain words. Deferred: choosing which price is used for margin, brand and system management, product images and attachments, supplier contact photos.
57. **Slice 4 scope.** New order: choose an active supplier, then enter quantities for that supplier's priced products (unit cost starts at the supplier's current price and is a per-order snapshot), order date, production days, invoice number and one optional freight charge. Saved in one step by `public.create_order` (runs as the caller, so row level security applies; at least one line; a repeated submit with the same idempotency key returns the same order). Order detail: record payments (deposit, balance, shipping with a required method), void a payment with a reason (never edit or delete), add freight charges. Deferred: editing lines or dates on an existing order, payment documents and attachments.
58. **App security review (after slice 4).** Findings fixed: raw database error text is no longer shown to people (logged on the server instead); sign-up no longer echoes auth error text (avoids revealing whether an email is registered) and only trusts a well-formed http(s) Origin for the confirmation link; security headers added (no framing, no content sniffing, HSTS, referrer and permissions policies). Checked and fine: the service-role key is not used anywhere in the app; every signed-in page and action goes through row level security with the anon key; middleware re-validates the user with `getUser()`; no open redirects (all redirects are fixed paths); ids from forms are checked as UUIDs. Known and accepted: error messages travel in the address bar, so a crafted link can show someone a misleading message (it cannot run script); no sign-in rate limiting beyond Supabase's own; no Content-Security-Policy yet (needs nonce work with Next.js, scheduled with polish).
59. **Slice 5 scope: Home and Finances in the web app.** Home (`/home`, now the landing page): summary tiles, "Coming up", a reorder card and a daily summary worked out from live data each time the page opens (fixed rules, no AI yet). Finances (`/finances`): Projection tab (tiles, Coming due chart by week or month with period choices, Upcoming payments table with range filters, Completing soon list) and History tab (tiles, Historic spend chart, every recorded payment with voids shown struck through). Charts are plain server-rendered SVG with no client script; filters are links. Balances come from the `projected_payments` view. All order money (product subtotal rounded per line, freight entered or inferred or unrecorded, credit, discrepancy) now goes through one function (`src/lib/totals.ts`), used by Home, the Orders list and the order page, which also fixes the Orders list and order page ignoring inferred freight. `npm run test:logic` checks these rules against the worked examples above and runs in CI. Deferred: the "completing soon" slide-out drawer (shown as a list), cards/table toggle, AI-written summaries.
60. **Sample data script.** `supabase/sample-data/bitlounger-sample.sql` replaces the business data (suppliers, products, supplier prices, orders, payments, freight, inventory) of one workspace, chosen by the owner's sign-in email, with the prototype's sample data. It runs in the Supabase SQL editor as one transaction, leaves other workspaces alone, keeps existing brands and systems, and can be re-run. Triggers are switched off only for the wipe and for back-dating delivery dates. Test or staging projects only. Generated from the prototype's own data, so dates are relative to the generation day. Order totals match the prototype exactly. Carton photos are not included, so receipts show every carton as missing a photo.
61. **Polish before carton photos (order change).** At the owner's request, the visual polish slice now comes before slice 6 (carton photos and QR). Part 1: the prototype's look is the app's look (same colors, fonts, light theme, pill buttons), a desktop icon rail and a phone bottom tab bar with a More sheet, stat tiles that swipe on phones, status pills, a floating New order button on phones, a Table/Cards toggle on Orders and Catalogue (cards by default on phones, table on desktop), order cards with cycle time and Track, product cards, supplier cards. Part 2 (next): slide-to-cut Break Carton, the Completing soon drawer, and a screen-by-screen parity check against the prototype. Order-of-work change only; no database change.
63. **Prototype parity check (end of polish part 2).** Status of each prototype screen in the web app. Built: Home; Orders (table, cards, Track); New order; Order page (products, payments with void, History, quick actions, production card with editable days, tracking, balance meter, freight, status); Finances (Projection and History, charts, Completing soon drawer); Catalogue (table, cards); Suppliers (cards); Inventory (On hand, Break Carton by slide-to-cut with undo, Received, receipts); Receive Inventory (carton counts). Look and navigation match the prototype. Still different, in the order we expect to build them: (a) **Order editing**: change line quantities and costs until the first payment, add and remove lines, edit and remove freight charges, edit the supplier invoice number (the audit trail already exists in the database). (b) **Product page**: supplier prices with the "use for margin" tick and margin figure, price history, brand and system management. (c) **Storage slice** (decision 62): product and supplier images, order documents, carton photos and QR phone capture. (d) **Shopify import** (slice 7). (e) **Workspace page**: settings and members. (f) Smaller items: dashboard confetti on creating a workspace, the product page's side-by-side layout, inventory as cards on phones. Not planned: the prototype's "Rule checks" demo screen, the role-switcher in the app bar, and the in-app sample-data reset (the SQL script replaces it).
64. **Order editing (parity item a).** On the order page, until the first active payment: change a line's quantity and unit cost, remove a line, and add a product that the order's supplier prices (blank unit cost uses the supplier's current price; a product can appear once). An order always keeps at least one line. After the first active payment the lines show read-only with the reason; voiding the payment unlocks them again. At any time: edit or remove a freight charge (method and amount, 0 allowed), and edit the supplier invoice number. Changes are audited by the existing database triggers and appear in History. No database change: the existing row level security and guards already enforce these rules (covered by the existing database checks).
65. **Product page parity (parity item b).** The product page follows the prototype: a left column (image placeholder until the storage slice, Margin card, Details card with size in mm when entered in cm or in) and a main column (Supplier prices, Order history), then Purchase trends below. Supplier prices: each active price is a card with an editable current cost, a "Use for margin" tick, a hint, Save and Archive; archived prices can be reactivated; "Add a supplier price" can pick an existing supplier or create a new one in the same step. The product edit form moved to `/catalogue/[id]/edit`; errors from it return there. Margin = (MSRP − cost) ÷ MSRP, freight excluded. Cost comes from the latest non-canceled order's unit cost; with no such order, from the ticked price (a sole price counts as ticked). Decision 17 stays: the database does not move the flag when orders arrive. To let a person's own tick beat an older order, migration 20261211000400 adds `supplier_products.margin_flagged_at`, set only when an existing price is explicitly ticked (never by the first-price default). A tick on a different supplier than the latest order's, made after that order was created, wins until the next order is placed; otherwise the order's cost wins. Order history lists every order containing the product (latest tagged, canceled shown but not counted). Purchase trends are server-rendered with link filters: Units purchased (bars) or Unit price (line, one marker per order), periods 30 days, 90 days, 12 months, year to date, all; with or without freight (an order's total freight divided by all units on that order). Canceled orders are left out. Not in this slice: brand and system management, product images (storage slice, decision 62). Tests: 2 database checks (268 total), 8 logic checks (26 total).
66. **Environments and setup errors.** Three environments: production (live Supabase project, Vercel Production variables), staging (a separate Supabase project, "FetchSpress Staging", Vercel Preview variables only) and local test databases. Staging is built from `supabase/staging/all-migrations.sql` and loaded with the sample-data script for a test user. The Supabase GitHub connection applies migrations to production when a pull request merges into `main`, so every pull request with a database change is marked as such, its migration is tested on staging first, and only then merged. Production variables never hold staging values and the service-role key is never given to Vercel. App changes: bad Supabase settings (missing, placeholder text, an address with a path such as `/rest/v1/`, a key with spaces) show a plain-words reason on the login page instead of a 500 error; the sign-in middleware treats an unreachable Supabase as signed out; sign-in and sign-up log the real error on the server and show "not working right now" for key or server failures, keeping "incorrect password" for credential failures only. CI prints the Supabase CLI version so it can be pinned after a rate-limit failure; the pin itself is still to do.
67. **Storage part 1: upload plumbing and the product image.** Photos go straight from the browser to the private `workspace-files` bucket using the signed-in person's own session and the public key (no service-role key anywhere). Migration 20261212000100 adds one storage insert policy: a signed-in member may insert objects whose first folder is a workspace they belong to; bucket limits (25 MB, allowed types) are enforced by Storage; updating and deleting objects stays closed to clients. The browser shrinks a photo to a JPEG of at most 1600 pixels on its longest side (a file the browser cannot read, such as HEIC outside Safari, is uploaded as is). After the upload, a server action registers the file (`files` row; workspace membership, parent product and the 25 MB cap are enforced by the database) and sets `products.primary_image_file_id`; the page shows the image through a one-hour signed address. "Replace image" uploads a new one; "Remove" clears the main image but keeps the stored file. An upload that is never registered stays invisible to everyone (the read policy needs a `files` row). Answers assumed from decision 62 while the owner is away from this question: one main image per product, other files as attachments later; order documents get a type label; carton photos are optional. Still to do in the storage slice: product attachments, supplier contact photos, order documents, carton photos with QR phone capture, thumbnails in the catalogue lists, deleting stored files. Tests: 5 database checks (273 total), 4 logic checks (38 total), the static check now requires storage insert policies to be member and workspace-folder scoped.
68. **Storage part 2: order documents.** The order page has a Documents card: list, open, add, remove. Each document has a type label chosen at upload: Invoice, Packing list, Bill of lading, Receipt or Other (older or unlabelled rows show as "Document"). Accepted files: PDF, JPEG, PNG, WebP, HEIC, CSV, text, Excel (xlsx) and Word (docx), up to 25 MB; the browser sends the file as is (no shrinking) straight to the private bucket, then a server action registers it (`files` row, purpose `order_document`). Documents open through a one-hour signed address in a new tab. Migration 20261212000200 adds `files.document_type` (only valid on order documents) and `files.removed_at`. "Remove" is a soft remove: members may set `removed_at` and nothing else on a file in their own workspace (column-level grant plus a member policy); the stored file is kept and nothing is deleted by a client. Documents can be added whatever the order's status, including after payments (decision from the requirements: supporting document uploads stay allowed). Not in this part: adding documents while creating a new order (create first, then add), product attachments, supplier contact photos, carton photos, deleting stored files. Tests: 7 database checks (280 total), 5 logic checks (43 total).
