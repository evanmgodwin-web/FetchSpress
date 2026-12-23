// The FetchSpress mark: a dog-shaped F (same drawing as the website). Server-safe, no hooks.
// `tile` puts it on the green rounded square used in the app bar and sign-in; `plain` draws just the dog in a single colour.
export function LogoMark({ size = 36, tile = true, a = "#fffdf9", b = "#d29b5a", e = "#2f5d50", title }: { size?: number; tile?: boolean; a?: string; b?: string; e?: string; title?: string }) {
  const dog = (
    <>
      <path d="M26 26A15 15 0 0 1 41 11H50C57 11 61 14 65 19H75A10 10 0 0 1 85 29V31A10 10 0 0 1 75 41H50V80A7 7 0 0 1 43 87H33A7 7 0 0 1 26 80Z" fill={a} />
      <rect x="15" y="17" width="19" height="37" rx="9.5" fill={b} />
      <circle cx="50" cy="24" r="3.6" fill={e} />
      <rect x="75" y="18" width="11" height="10" rx="5" fill={b} />
      <rect x="55" y="45" width="27" height="26" rx="5" fill={b} />
      <rect x="64.5" y="45" width="8" height="10" fill={a} />
    </>
  );
  if (!tile) return <svg className="logomark" width={size} height={size} viewBox="0 0 96 96" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>{dog}</svg>;
  return (
    <svg className="logomark" width={size} height={size} viewBox="0 0 96 96" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <rect width="96" height="96" rx="24" fill={e} />
      <g transform="translate(14 14) scale(.708)">{dog}</g>
    </svg>
  );
}

export function Wordmark({ size = 36 }: { size?: number }) {
  return (
    <span className="wordmark">
      <LogoMark size={size} />
      <span>FetchSpress</span>
    </span>
  );
}
