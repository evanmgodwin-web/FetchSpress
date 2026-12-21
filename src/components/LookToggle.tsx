"use client";

import { useEffect, useState } from "react";

// Switches between the two looks of the app: "studio" (the default) and "classic" (the earlier look).
// The choice is kept in this browser (localStorage "fs:look"); layout.tsx applies it before the page is drawn (decision 189).
export type Look = "studio" | "classic";

export function LookToggle() {
  const [look, setLook] = useState<Look>("studio");
  useEffect(() => {
    try { setLook(localStorage.getItem("fs:look") === "classic" ? "classic" : "studio"); } catch { /* storage blocked: stay on Studio */ }
  }, []);
  function choose(next: Look) {
    setLook(next);
    try {
      if (next === "classic") { localStorage.setItem("fs:look", "classic"); document.documentElement.dataset.look = "classic"; }
      else { localStorage.removeItem("fs:look"); delete document.documentElement.dataset.look; }
    } catch { /* storage blocked: the change still applies until the page is reloaded */
      if (next === "classic") document.documentElement.dataset.look = "classic"; else delete document.documentElement.dataset.look;
    }
  }
  return (
    <div className="lookpick">
      <div className="seg" role="group" aria-label="Look of the app">
        <button type="button" aria-pressed={look === "studio"} onClick={() => choose("studio")}>Studio</button>
        <button type="button" aria-pressed={look === "classic"} onClick={() => choose("classic")}>Classic</button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>Studio is the newer look: warm paper background, deep green, serif headings. Classic is the earlier look. This choice is saved on this device and browser for you only; other people and your other devices keep their own.</p>
    </div>
  );
}
