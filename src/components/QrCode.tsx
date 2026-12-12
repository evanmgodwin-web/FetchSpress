import { qrMatrix } from "@/lib/qr";

/** A QR code drawn as one SVG path (no script, no image). */
export function QrCode({ text, size = 176, label = "QR code" }: { text: string; size?: number; label?: string }) {
  const m = qrMatrix(text);
  const n = m.length;
  const q = 4; // quiet zone, in modules
  let d = "";
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + q},${y + q}h1v1h-1z`; }));
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${n + 2 * q} ${n + 2 * q}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label={label} style={{ maxWidth: "100%", height: "auto" }}>
      <rect width="100%" height="100%" fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}
