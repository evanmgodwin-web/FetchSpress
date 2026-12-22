"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { refreshCapital } from "@/app/(app)/finances/capital-actions";
import { FunLoader } from "@/components/FunLoader";
import { useToast } from "@/components/Toast";

/**
 * The working-capital estimate's Refresh button (decision 210). With `auto` it also asks for the first estimate when none
 * exists yet. While the estimate is being worked out it shows the shared loader.
 */
export function CapitalRefresh({ auto }: { auto?: boolean }) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const asked = useRef(false);

  async function run(reason: "manual" | "first_view") {
    setBusy(true);
    try {
      const r = await refreshCapital(reason);
      if (r.ok) { router.refresh(); if (reason === "manual") toast("Estimate updated"); }
      else toast(r.error, { kind: "error" });
    } catch {
      toast("The estimate took too long or the connection was interrupted. Try again.", { kind: "error" });
    } finally { setBusy(false); }
  }
  useEffect(() => {
    if (auto && !asked.current) { asked.current = true; void run("first_view"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {busy && <FunLoader kind="work" label="Working out your working capital" compact />}
      {!busy && <button type="button" className="sm" onClick={() => void run("manual")}>Refresh</button>}
    </>
  );
}
