/** A short burst of confetti from a point on screen (0..1 each way). Skipped when the person prefers reduced motion. */
export function confetti(ox = 0.5, oy = 0.35, n = 44): void {
  if (typeof document === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let host = document.getElementById("confetti");
  if (!host) {
    host = document.createElement("div");
    host.id = "confetti";
    host.setAttribute("aria-hidden", "true");
    document.body.appendChild(host);
  }
  const colors = ["#588061", "#869f77", "#e7b5ac", "#f9e0db", "#d8a93a", "#a23a2c"];
  const W = window.innerWidth;
  const H = window.innerHeight;
  for (let i = 0; i < n; i++) {
    const el = document.createElement("i");
    const size = 6 + Math.random() * 7;
    const shape = Math.random();
    el.style.cssText = `position:absolute;left:${ox * W}px;top:${oy * H}px;width:${size}px;height:${shape < 0.4 ? size * 0.5 : size}px;background:${colors[i % colors.length]};border-radius:${shape > 0.7 ? "50%" : "2px"}`;
    host.appendChild(el);
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
    const v = 220 + Math.random() * 340;
    const dx = Math.cos(ang) * v;
    const dy = Math.sin(ang) * v;
    const anim = el.animate(
      [
        { transform: "translate(0,0) rotate(0)", opacity: 1 },
        { transform: `translate(${dx}px,${dy}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx * 1.15}px,${dy + H * 0.7}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
      ],
      { duration: 1500 + Math.random() * 900, easing: "cubic-bezier(.2,.7,.4,1)" },
    );
    anim.onfinish = () => el.remove();
  }
}
