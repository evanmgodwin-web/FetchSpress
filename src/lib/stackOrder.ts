/** The order to show: the saved order for the cards that exist, with any other card placed after the one before it in the default order. */
export function stackOrder(defaults: string[], saved: string[]): string[] {
  const out = saved.filter((id, i) => defaults.includes(id) && saved.indexOf(id) === i);
  defaults.forEach((id, i) => {
    if (out.includes(id)) return;
    let at = 0;
    for (let k = i - 1; k >= 0; k--) { const p = out.indexOf(defaults[k]); if (p >= 0) { at = p + 1; break; } }
    out.splice(at, 0, id);
  });
  return out;
}
