import type { RowCol } from "@/components/QvList";

/** The extra column on the product page's supplier price list. Kept out of the row's "use client" file: the server page reads it too. */
export const PRICE_COLS: RowCol[] = [{ head: "Margin", w: 90 }];
