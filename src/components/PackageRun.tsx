"use client";

import { useEffect, useRef } from "react";

/**
 * The sign-in page's scene (decision 230): above the sign-in card and as wide as it, the dog carries a package from a pallet on the left to a pile on the right (all in one colour), adds it
 * on top, and runs back for the next one, up to 50 packages. The pile starts with a single package and is a pyramid
 * (rows of 10, 9, 8, 7, 6, 5, 4 and 1). The dog always knows how many are on the pile (`count`), so it works out the exact slot for the next
 * package: it walks up to the slot in the bottom row, and for the upper rows it stops at the pile's edge, hops and tosses the package
 * in an arc to land precisely in its slot. At 50 it wags, the pile fades away, and it starts again from one package.
 * Decoration only: hidden from screen readers, paused while the tab is hidden, stopped for people who prefer reduced motion
 * (they get a still pile of packages and the dog standing by the pallet). Imperative on purpose: the dog and the boxes are moved with
 * the Web Animations API, and the scene is rebuilt from the current count when the window is resized.
 */
const ROWS = [10, 9, 8, 7, 6, 5, 4, 1]; // 50 slots
const MAX = ROWS.reduce((a, b) => a + b, 0);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// Everything is one colour (the ink, `currentColor`); the faces of a package are told apart by thin cut lines in the page colour.
const CUT = "stroke:var(--bg);stroke-width:2;stroke-linejoin:round";
const parcel = () =>
  `<svg viewBox="10 14 60 56" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><path d="M12 28l28-12 28 12v28L40 68 12 56z" fill="currentColor" style="${CUT}"/><path d="M40 40v28M12 28l28 12 28-12" fill="none" style="${CUT}"/><path d="M24 22.9l28 12v9l6-2.6v-9l-28-12z" style="fill:var(--bg);stroke:none"/></svg>`;
const PALLET = `<svg viewBox="0 0 60 12" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true"><rect x="0" y="0" width="60" height="4" rx="1" fill="currentColor"/><rect x="3" y="4" width="9" height="6" fill="currentColor"/><rect x="25.5" y="4" width="9" height="6" fill="currentColor"/><rect x="48" y="4" width="9" height="6" fill="currentColor"/><rect x="0" y="10" width="60" height="2" rx="1" fill="currentColor"/></svg>`;

const DOG = (cut: string) => `<svg viewBox="0 0 96 96" aria-hidden="true"><rect class="logotail" x="9" y="66" width="20" height="8" rx="4" fill="currentColor"/><path d="M26 26A15 15 0 0 1 41 11H50C57 11 61 14 65 19H75A10 10 0 0 1 85 29V31A10 10 0 0 1 75 41H50V80A7 7 0 0 1 43 87H33A7 7 0 0 1 26 80Z" fill="currentColor"/><rect x="15" y="17" width="19" height="37" rx="9.5" fill="currentColor" style="stroke:${cut};stroke-width:3"/><circle cx="50" cy="24" r="3.6" style="fill:${cut}"/><rect x="75" y="18" width="11" height="10" rx="5" fill="currentColor"/><rect x="55" y="45" width="27" height="26" rx="5" fill="currentColor"/><rect x="64.5" y="45" width="8" height="10" style="fill:${cut}"/></svg>`;

type Slot = { row: number; x: number; y: number };

export function PackageRun() {
  const box = useRef<HTMLDivElement>(null);
  const countRef = useRef(1);

  useEffect(() => {
    const host = box.current;
    if (!host) return;
    const root = host;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stop: (() => void) | null = null;

    function start() {
      stop?.();
      let alive = true;
      const anims = new Set<Animation>();
      const timers = new Set<ReturnType<typeof setTimeout>>();
      const W = root.clientWidth;
      const pileW = clamp(W * 0.4, 120, 300);
      const bs = pileW / 10; // one package
      const dog = clamp(bs * 2.1, 38, 64);
      const pileLeft = W - W * 0.05 - pileW;
      const depotX = W * 0.05;
      const floorY = 0;

      // Where the nth package (0-based) sits: row by row from the bottom, each row centred on the one below and filled from the far end (the right) inward, so the dog starts at the farthest slot and works toward itself.
      const slotFor = (n: number): Slot => {
        let r = 0; let k = n;
        while (k >= ROWS[r]) { k -= ROWS[r]; r++; }
        return { row: r, x: pileLeft + (pileW - ROWS[r] * bs) / 2 + (ROWS[r] - 1 - k) * bs, y: r * bs + floorY };
      };

      root.innerHTML = "";
      root.style.height = `${bs * ROWS.length + dog * 0.8}px`; // the scene stands on the top edge of the sign-in card
      const pallet = document.createElement("div"); pallet.className = "pallet";
      pallet.style.cssText = `left:${depotX - dog * 0.2}px;width:${dog * 1.5}px;height:${dog * 0.2}px`; pallet.innerHTML = PALLET; root.appendChild(pallet);

      const placed: HTMLElement[] = [];
      const addBox = (n: number): HTMLElement => {
        const s = slotFor(n); const el = document.createElement("div");
        el.className = "dbox"; el.style.cssText = `left:${s.x}px;bottom:${s.y}px;width:${bs}px;height:${bs}px;padding:1px`; el.innerHTML = parcel();
        root.appendChild(el); placed.push(el); return el;
      };
      for (let i = 0; i < countRef.current; i++) addBox(i);

      // The dog: runner (moved) > bob (bounce while running) > flip (faces the way it runs) > mark + the package in its mouth.
      const runner = document.createElement("div"); runner.className = "runner"; runner.style.cssText = `width:${dog}px;height:${dog}px;transform:translate(${depotX}px,0)`;
      runner.innerHTML = `<div class="rbob"><div class="rflip"><span class="rmark"></span><div class="rcarry" style="width:${bs}px;height:${bs}px;display:none"></div></div></div>`;
      root.appendChild(runner);
      runner.querySelector<HTMLElement>(".rmark")!.outerHTML = DOG("var(--bg)");
      const bob = runner.querySelector<HTMLElement>(".rbob")!;
      const flip = runner.querySelector<HTMLElement>(".rflip")!;
      const carry = runner.querySelector<HTMLElement>(".rcarry")!;
      let x = depotX; let y = 0;

      if (reduce) { for (let i = countRef.current; i < 14; i++) addBox(i); carry.style.display = "none"; return () => { alive = false; }; }

      const wait = (ms: number) => new Promise<void>((res) => { const t = setTimeout(() => { timers.delete(t); res(); }, ms); timers.add(t); });
      const awake = async () => { while (alive && document.hidden) await wait(300); };
      const run = async (el: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
        if (!alive) return;
        const a = el.animate(frames, { fill: "forwards", ...opts }); anims.add(a);
        try { await a.finished; } catch { /* cancelled */ }
        if (alive) { try { a.commitStyles(); } catch { /* element gone */ } }
        a.cancel(); anims.delete(a);
      };
      const moveTo = async (nx: number, ny: number, ms: number, easing: string) => {
        const from = `translate(${x}px,${-y}px)`; const to = `translate(${nx}px,${-ny}px)`;
        await run(runner, [{ transform: from }, { transform: to }], { duration: Math.max(60, ms), easing });
        x = nx; y = ny; if (alive) runner.style.transform = to;
      };
      const face = (dir: 1 | -1) => { flip.style.transform = dir === 1 ? "none" : "scaleX(-1)"; };
      const running = (on: boolean) => bob.classList.toggle("running", on);
      const SPEED = 380; // pixels a second

      (async () => {
        while (alive) {
          // pick a package up from the pallet
          await awake(); if (!alive) return;
          const n = countRef.current;
          const slot = slotFor(n);
          carry.innerHTML = parcel(); carry.style.display = "block";
          await run(carry, [{ transform: "scale(.2)" }, { transform: "scale(1)" }], { duration: 220, easing: "ease-out" });
          carry.style.transform = "";
          // run to where the package goes: right up to its slot in the bottom row, to the pile's edge for the upper rows
          const stopX = slot.row === 0 ? slot.x - dog * 0.95 : pileLeft - dog * 0.95;
          face(1); running(true);
          await moveTo(stopX, 0, ((stopX - x) / SPEED) * 1000, "ease-in-out");
          running(false);
          await awake(); if (!alive) return;
          // hop (higher for the upper rows) and toss the package to its slot
          const hop = slot.row === 0 ? bs * 0.5 : Math.min(bs * 2.2, bs * (0.6 + slot.row * 0.3));
          await moveTo(x, hop, 190, "ease-out");
          // the package the dog is holding is the one that goes on the pile: it leaves exactly from where it is in the dog's mouth
          const cr = carry.getBoundingClientRect(); const rr = root.getBoundingClientRect();
          const sx = cr.left - rr.left; const sy = rr.bottom - cr.bottom;
          const el = addBox(n);
          carry.style.display = "none";
          const dx = sx - slot.x; const dy = sy - slot.y;
          const peak = Math.max(dy, 0) + bs * (1.2 + slot.row * 0.35);
          const flight = run(el, [
            { transform: `translate(${dx}px,${-dy}px) rotate(-12deg)` },
            { transform: `translate(${dx / 2}px,${-peak}px) rotate(8deg)`, offset: 0.5, easing: "ease-in" },
            { transform: "translate(0,0) rotate(0deg)" },
          ], { duration: 520, easing: "ease-out" });
          await wait(160);
          await moveTo(x, 0, 220, "ease-in");
          await flight;
          el.style.transform = "";
          countRef.current = n + 1;
          // a full pile: celebrate, clear, start over with one package
          if (countRef.current >= MAX) {
            await wait(900);
            await Promise.all(placed.splice(0).map((p) => run(p, [{ opacity: 1 }, { opacity: 0 }], { duration: 500 }).then(() => p.remove())));
            countRef.current = 1; addBox(0);
          }
          // back to the pallet
          face(-1); running(true);
          await moveTo(depotX, 0, ((x - depotX) / SPEED) * 1000, "ease-in-out");
          running(false); face(1);
          await wait(200);
        }
      })();

      return () => { alive = false; timers.forEach(clearTimeout); anims.forEach((a) => { try { a.cancel(); } catch { /* already done */ } }); };
    }

    stop = start() ?? null;
    let last = host.clientWidth; let debounce: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      if (Math.abs(host.clientWidth - last) < 4) return;
      last = host.clientWidth; clearTimeout(debounce);
      debounce = setTimeout(() => { stop = start() ?? null; }, 250);
    });
    ro.observe(host);
    return () => { ro.disconnect(); clearTimeout(debounce); stop?.(); };
  }, []);

  return <div className="dogscene" ref={box} aria-hidden="true" />;
}
