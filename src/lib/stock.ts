// How a stock count is written in lists (decision 199). Today every count is in cartons ("1 ctn"). Later a product may be counted in cartons
// OR in units (pieces), and the unit will come from the product: when that arrives, STOCK_UNIT and stockLabel() are the one place to change,
// together with the column headings that say "In stock". Keep the number and the unit together in one string so a list never shows a bare count.
export const STOCK_UNIT = "ctn";
export const stockLabel = (n: number, unit: string = STOCK_UNIT): string => `${n} ${unit}`;
