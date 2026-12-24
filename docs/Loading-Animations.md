# Loading and progress animations

FetchSpress has one playful loader, `FunLoader` (`src/components/FunLoader.tsx`; words in `src/lib/fun.ts`; decision 91 in
Phase-1-Requirements.md). Anywhere a person waits longer than a moment, use it instead of a bare "Loading…" or a disabled button.

## The rule

Any part of the experience that involves waiting needs a load animation. That includes uploads, imports, exports,
long saves, scans, syncs and anything that talks to another service. When you build or change one:

1. Use `FunLoader`. Give it `done` and `total` when the amount of work is known; leave them out otherwise.
2. Say what is happening in the `label` ("Uploading your photo…", "Importing products").
3. Add a row to the table below. `node scripts/static-check.mjs` fails if a screen uses `FunLoader` but is not listed here,
   or if a file uploads to storage without using it.

Whole-screen waits (moving between pages) use the grey skeleton in `src/app/(app)/loading.tsx`, not `FunLoader`.

## Where it is used

| Screen or component | File | What it shows |
| --- | --- | --- |
| Product image and supplier photo upload | `src/components/ImageUpload.tsx` | Getting ready, uploading, saving (steps), then a toast |
| Order documents and product attachments | `src/components/DocumentUpload.tsx` | Uploading, saving, then a toast |
| New product: picture attached after the product is created | `src/components/ProductForm.tsx` | Getting ready, uploading, saving |
| Carton photos on a receipt (computer) | `src/components/CartonPhotos.tsx` | Photo 1 of N progress |
| Carton photos on the phone capture page | `src/components/CapturePhone.tsx` | "Sending N photos" while any are in flight |
| Supplier price book: searching the catalogue to add a price | `src/components/PriceBookPicker.tsx` | "Searching the catalogue" |
| Order page lines: searching the catalogue for a new row | `src/components/OrderLinesEditor.tsx` | "Searching the catalogue" |
| New order: saving and attaching files | `src/components/NewOrderForm.tsx` | Saving the order, then file 1 of N; "Searching the catalogue" while a product search runs |
| Shopify import: reading the file, importing products and pictures | `src/components/ShopifyImport.tsx` | Reading, then products n of N, then pictures n of N |
| Undoing a Shopify import | `src/components/ImportUndoBanner.tsx` | Undo step n of N |
| Working capital estimate: first estimate and Refresh on Finances | `src/components/CapitalRefresh.tsx` | "Working out your working capital" while the estimate and AI check run |
| Working capital approach switch (Conservative / Moderate / Aggressive) | `src/components/CapitalApproach.tsx` | "Working out your working capital" while the estimate is worked out again |
| Searching the rest of a paged list (Catalogue, Inventory) | `src/components/LiveSearch.tsx` | "Searching the rest of your warehouse" with rotating lines, while the list dims |
| Etsy sales file upload (Finances, Sales) | `src/app/(app)/finances/SalesMatcher.tsx` | "Adding sales", n of N rows, inside the upload area |
| Accepting all high-confidence matches (Finances, Sales) | `src/app/(app)/finances/SalesMatcher.tsx` | "Linking listings", n of N |
