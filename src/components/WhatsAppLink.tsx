"use client";

import type { ReactNode } from "react";

const KEY = "fs:wa-app";

/**
 * A link that opens WhatsApp (decision 247). It is a normal wa.me link (new tab), which is what phones use: they hand it straight to the app.
 * On a computer a plain wa.me link first lands on WhatsApp's website and asks "Open app" every time, so a click tries the app directly
 * (`whatsapp://send`) and only opens the website if the app did not take over. Once the app has taken over once, it is remembered on this device
 * and the website is no longer opened as a fallback. The first time, the browser asks whether to open WhatsApp: tick its "always allow" box and
 * it stops asking. Middle or modified clicks stay ordinary links.
 */
export function WhatsAppLink({ href, digits, className, tip, label, children }: { href: string; digits: string; className?: string; tip?: string; label?: string; children: ReactNode }) {
  const onClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (typeof window === "undefined" || !window.matchMedia("(hover:hover) and (pointer:fine)").matches) return; // phones: the plain link opens the app
    e.preventDefault();
    let left = false;
    const onBlur = () => { left = true; };
    const onVis = () => { if (document.hidden) left = true; };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVis);
    window.location.href = `whatsapp://send?phone=${digits}`;
    window.setTimeout(() => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVis);
      let known = false;
      try { if (left) localStorage.setItem(KEY, "1"); known = localStorage.getItem(KEY) === "1"; } catch { /* storage unavailable */ }
      if (!left && !known) window.open(href, "_blank", "noopener,noreferrer");
    }, 1500);
  };
  return <a className={className} href={href} target="_blank" rel="noopener noreferrer" data-tip={tip} aria-label={label} onClick={onClick}>{children}</a>;
}
