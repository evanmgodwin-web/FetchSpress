import { LogoMark } from "@/components/Logo";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CapturePhone } from "@/components/CapturePhone";
import { UUID_RE } from "@/lib/format";

// The phone page behind a carton-photo QR code. It must not be indexed and must not leak the link in a Referer header.
export const metadata: Metadata = { title: "Carton photos", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function CapturePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!UUID_RE.test(token)) notFound();
  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) 32px max(16px, env(safe-area-inset-left))" }}>
      <p className="muted small" style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 6, color: "var(--ink)" }}><LogoMark size={20} /><b>FetchSpress</b> · carton photos</p>
      <CapturePhone token={token} />
    </main>
  );
}
