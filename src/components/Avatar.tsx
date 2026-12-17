const PALETTE: [string, string][] = [["#fdecec", "#a3262a"], ["#e4edff", "#1b4db3"], ["#fff0d2", "#7a4a00"], ["#def3e6", "#1b6b3a"], ["#ece6f8", "#5b3f8a"]];

function hue(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** Initial-letter avatar with a colour picked from the name, so each supplier or product keeps the same colour. */
export function Avatar({ name, round }: { name: string; round?: boolean }) {
  const [bg, fg] = PALETTE[hue(name) % 5];
  const initial = (name.match(/[A-Za-z0-9]/) ?? ["?"])[0].toUpperCase();
  return <span className={`avatar${round ? " round" : ""}`} style={{ ["--avbg" as string]: bg, ["--avfg" as string]: fg }} aria-hidden="true">{initial}</span>;
}

export function productPalette(name: string): [string, string] {
  return PALETTE[hue(name) % 5];
}
