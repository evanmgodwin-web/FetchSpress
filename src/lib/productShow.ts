/** Which products the Catalogue lists (decision 153): the active ones (default), only the archived ones, or both. */
export type Show = "active" | "archived" | "all";
export const parseShow = (v: string | undefined): Show => (v === "archived" || v === "all" ? v : "active");
