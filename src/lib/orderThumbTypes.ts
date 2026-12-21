// Plain types and numbers for the products on an order card. Kept apart from orderThumbs.ts (which reads the database) so a client component can use them.
export type OrderThumb = { name: string; url: string | null };
/** `total` is the number of different products on the order (not pieces); `items` is up to PEEK_MAX of them, in the order they were added. */
export type OrderThumbs = { total: number; items: OrderThumb[] };
/** How many pictures an order card shows in its strip before "+N". */
export const THUMBS_SHOWN = 5;
/** How many products the hover card and the phone sheet list before "and N more". */
export const PEEK_MAX = 20;
