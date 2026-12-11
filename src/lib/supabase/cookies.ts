import type { CookieOptions } from "@supabase/ssr";

/** Shape of the cookies Supabase asks us to set (typed here so strict mode does not depend on library inference). */
export type CookieToSet = { name: string; value: string; options: CookieOptions };
