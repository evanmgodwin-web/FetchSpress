/** Words and numbers for the playful loader (decision 91). Pure, so it is easy to test. */
export type FunKind = "upload" | "import" | "work" | "search";

const MESSAGES: Record<FunKind, string[]> = {
  upload: ["Loading it onto the truck…", "Mind the cartons…", "Next stop: the cloud…", "Almost at the dock…"],
  import: ["Unloading the pallets…", "Counting cartons…", "Stacking the shelves…", "Checking the packing slip…", "Nearly done…"],
  search: ["Checking behind the pallets…", "Asking the forklift driver…", "Peeking inside sealed cartons…", "Following the truck to the back dock…", "Dusting off the top shelf…", "Counting every carton twice…"],
  work: ["Loading the truck…", "Working on it…", "Hang tight…"],
};

export const funMessage = (kind: FunKind, tick: number): string => {
  const list = MESSAGES[kind];
  return list[((tick % list.length) + list.length) % list.length];
};

/** Whole percent done, or null when the total is not known (the loader then just bounces along). */
export function funPercent(done: number | undefined, total: number | undefined): number | null {
  if (done === undefined || total === undefined || !(total > 0)) return null;
  return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
}

/** Keeps the loader on screen long enough to be seen when the work finishes almost at once. */
export const MIN_SHOW_MS = 1200;
export function holdRemaining(startedAt: number, now: number, min = MIN_SHOW_MS): number {
  return Math.max(0, min - (now - startedAt));
}
