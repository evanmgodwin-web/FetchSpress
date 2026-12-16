"use client";

import { useEffect, useRef } from "react";
import { useToast } from "@/components/Toast";

/**
 * Shows the message a redirect brought back (?ok= or ?error=) as a toast, once, and then removes it from the address so it
 * cannot hang around on screen or come back on reload (it used to stay as a banner after Disconnect).
 */
export function ToastFromUrl({ ok, error }: { ok?: string; error?: string }) {
  const { toast } = useToast();
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current || (!ok && !error)) return;
    shown.current = true;
    if (error) toast(error, { kind: "error", persistent: true }); else if (ok) toast(ok);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("ok"); url.searchParams.delete("error");
      window.history.replaceState(window.history.state, "", url.pathname + (url.search || "") + url.hash);
    } catch { /* the toast was still shown */ }
  }, [ok, error, toast]);
  return null;
}
