import type { ReactNode } from "react";

/**
 * The icon set for the action buttons across the top of the product and order pages (decision 170).
 * Same thin-line style as the side navigation. Always shown beside the button's label, never instead of it.
 */
const PATHS: Record<string, ReactNode> = {
  neworder: <><path d="M8 4h8l1 2h2v14H5V6h2z" /><path d="M12 10v6M9 13h6" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  duplicate: <><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" /></>,
  archive: <><rect x="3.5" y="4" width="17" height="4.5" rx="1.5" /><path d="M5 8.5V19h14V8.5" /><path d="M12 11.5v5M9.8 14.5l2.2 2.2 2.2-2.2" /></>,
  restore: <><rect x="3.5" y="4" width="17" height="4.5" rx="1.5" /><path d="M5 8.5V19h14V8.5" /><path d="M12 16.5v-5M9.8 13.5l2.2-2.2 2.2 2.2" /></>,
  tracking: <><path d="M3 6.5h11V16H3z" /><path d="M14 10h4l3 3v3h-7" /><circle cx="7" cy="17.5" r="1.7" /><circle cx="17.5" cy="17.5" r="1.7" /></>,
  delete: <><path d="M4 7h16" /><path d="M9 7V4.5h6V7" /><path d="M6 7l1 13h10l1-13" /><path d="M10 11v6M14 11v6" /></>,
  view: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
  back: <><path d="M19 12H5" /><path d="M11 6l-6 6 6 6" /></>,
  receive: <><path d="M3.5 8l8.5-4 8.5 4v9l-8.5 4-8.5-4z" /><path d="M3.5 8l8.5 4 8.5-4" /><path d="M12 12v9" /></>,
  receipt: <><path d="M6 3.5h12V21l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
};

export type ButtonIconName = keyof typeof PATHS;

export function ButtonIcon({ name }: { name: ButtonIconName }) {
  return (
    <svg className="bi" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
