"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { runInPlace } from "@/app/in-place";
import { Switch } from "@/components/Switch";
import { useToast } from "@/components/Toast";

/** One feature switch (decision 292): saves the moment it is flipped, and flips back if the save does not go through. */
export function FeatureSwitch({ featureKey, scope, label, on }: { featureKey: string; scope: "workspace" | "all"; label: string; on: boolean }) {
  const router = useRouter();
  const from = usePathname();
  const { toast } = useToast();
  const [checked, setChecked] = useState(on);
  const [saving, startSaving] = useTransition();
  useEffect(() => setChecked(on), [on]);

  function flip(next: boolean) {
    if (saving) return;
    setChecked(next);
    startSaving(async () => {
      const data = new FormData();
      data.set("key", featureKey);
      data.set("scope", scope);
      data.set("on", next ? "1" : "0");
      try {
        const res = await runInPlace("workspace.setFeature", from, data);
        if (!res.ok) { setChecked(!next); toast(res.error, { kind: "error", persistent: true }); return; }
        toast(res.message ?? "Saved");
        router.refresh();
      } catch {
        setChecked(!next);
        toast("That did not save. Check your connection and try again.", { kind: "error", persistent: true });
      }
    });
  }
  return <Switch checked={checked} onChange={flip} label={label} />;
}
