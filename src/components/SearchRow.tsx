import type { ReactNode } from "react";

/**
 * Where the search box goes on every list screen (decision 132): its own row directly under the title row, at the left,
 * above any tabs or filter chips. Put `<LiveSearch …/>` inside it and nothing else. Do not put a search box in the page header.
 */
export function SearchRow({ children }: { children: ReactNode }) {
  return <div className="toolrow">{children}</div>;
}
