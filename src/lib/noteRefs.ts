/** Order numbers written in a note (decision 289). Pure. */
const REF = /\bPO-\d+\b/g;

/** The order numbers a note mentions, each once. */
export const orderRefs = (text: string): string[] => [...new Set(text.match(REF) ?? [])].slice(0, 50);

export type NotePart = { text: string; orderId?: string };
/** The note cut into plain text and links; a number that matches no order stays plain text. */
export function noteParts(text: string, links: Record<string, string>): NotePart[] {
  const out: NotePart[] = [];
  let from = 0;
  for (const m of text.matchAll(REF)) {
    const id = links[m[0]];
    if (!id) continue;
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push({ text: m[0], orderId: id });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}

/** What the person is searching for after typing "\" at `anchor`; null once the picker should close. */
export function pickerQuery(value: string, anchor: number, caret: number): string | null {
  if (value[anchor] !== "\\" || caret <= anchor) return null;
  const q = value.slice(anchor + 1, caret);
  return q.length > 40 || q.startsWith(" ") || q.includes("\n") || q.includes("\\") ? null : q;
}
