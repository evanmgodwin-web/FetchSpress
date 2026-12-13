/** Words and numbers for the playful loader (decision 91). Pure, so it is easy to test. */
export type FunKind = "upload" | "import" | "work";

const MESSAGES: Record<FunKind, string[]> = {
  upload: ["Fetching it up to the cloud…", "Throwing it as far as it goes…", "Good file. Keep going…", "Almost there…"],
  import: ["Lining up your products…", "Fetching the catalogue…", "Teaching the shelves new tricks…", "Sniffing out the pictures…", "Nearly done…"],
  work: ["Fetching that for you…", "Working on it…", "Hang tight…"],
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
