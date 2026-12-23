// The FetchSpress mark: a dog-shaped F (same drawing as the website). Server-safe, no hooks.
// In the product it is drawn in one muted colour (it takes the colour of the text around it, `currentColor`); the full-colour
// version lives only in the browser tab icon (`src/app/icon.svg`). The eye and the paw notch are cut out in the `cut` colour.
export function LogoMark({ size = 32, cut = "var(--surface)", title, tail }: { size?: number; cut?: string; title?: string; tail?: boolean }) {
  return (
    <svg className="logomark" width={size} height={size} viewBox="0 0 96 96" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {tail && <rect className="logotail" x="9" y="66" width="20" height="8" rx="4" fill="currentColor" />}
      <path d="M26 26A15 15 0 0 1 41 11H50C57 11 61 14 65 19H75A10 10 0 0 1 85 29V31A10 10 0 0 1 75 41H50V80A7 7 0 0 1 43 87H33A7 7 0 0 1 26 80Z" fill="currentColor" />
      <rect x="15" y="17" width="19" height="37" rx="9.5" fill="currentColor" stroke={cut} strokeWidth="3" />
      <circle cx="50" cy="24" r="3.6" fill={cut} />
      <rect x="75" y="18" width="11" height="10" rx="5" fill="currentColor" />
      <rect x="55" y="45" width="27" height="26" rx="5" fill="currentColor" />
      <rect x="64.5" y="45" width="8" height="10" fill={cut} />
    </svg>
  );
}

export function Wordmark({ size = 36, mark = true }: { size?: number; mark?: boolean }) {
  return (
    <span className="wordmark">
      {mark && <LogoMark size={size} cut="var(--surface)" />}
      <span>FetchSpress</span>
    </span>
  );
}
