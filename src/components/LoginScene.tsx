import type { CSSProperties } from "react";
import { LogoMark } from "@/components/Logo";

/**
 * The sign-in page's backdrop (decision 230): a slow drift of parcels across the paper ground, and the dog peeking over the top
 * of the card, wagging its tail now and then. Pure markup and CSS (no script); everything stops for people who prefer reduced
 * motion. The scene is decoration only, hidden from screen readers.
 */
const PARCELS: { x: number; s: number; d: number; delay: number; tone: 0 | 1 | 2 }[] = [
  { x: 6, s: 54, d: 34, delay: -4, tone: 0 }, { x: 17, s: 34, d: 28, delay: -19, tone: 1 }, { x: 29, s: 66, d: 42, delay: -11, tone: 2 },
  { x: 41, s: 40, d: 31, delay: -26, tone: 0 }, { x: 53, s: 58, d: 38, delay: -2, tone: 1 }, { x: 64, s: 36, d: 27, delay: -15, tone: 2 },
  { x: 74, s: 62, d: 40, delay: -30, tone: 0 }, { x: 85, s: 44, d: 33, delay: -8, tone: 1 }, { x: 93, s: 30, d: 26, delay: -22, tone: 2 },
];
const TONES = [["#e3b478", "#d29b5a", "#b47f42"], ["#dde5dc", "#b9c9bd", "#869f77"], ["#efe2cc", "#e0cfae", "#c9b184"]];

export function LoginScene() {
  return (
    <div className="loginbg" aria-hidden="true">
      <i className="glow g1" /><i className="glow g2" />
      {PARCELS.map((p, n) => {
        const t = TONES[p.tone];
        return (
          <svg key={n} className="parcel" viewBox="0 0 80 80" style={{ "--x": `${p.x}%`, "--s": `${p.s}px`, "--d": `${p.d}s`, "--delay": `${p.delay}s` } as CSSProperties}>
            <path d="M12 28l28-12 28 12v28L40 68 12 56z" fill={t[1]} />
            <path d="M40 40l28-12v28L40 68z" fill={t[2]} />
            <path d="M12 28l28-12 28 12-28 12z" fill={t[0]} />
            <path d="M24 22.9l28 12v9l6-2.6v-9l-28-12z" fill="#fffdf9" opacity=".55" />
          </svg>
        );
      })}
    </div>
  );
}

/** The dog sitting on the top edge of the sign-in card: only its lower edge is hidden by the card. */
export function PeekingDog() {
  return <div className="peekdog" aria-hidden="true"><LogoMark size={76} cut="var(--bg)" tail /></div>;
}
