"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeOrderStatus } from "@/app/(app)/orders/actions";
import { useToast } from "@/components/Toast";
import { ReadyPrompt, StartOverPrompt } from "@/components/ReadyPrompt";

/** The order's status menu: choosing a status saves it at once (decision 85). */
export function OrderStatusSelect({ orderId, status, options }: { orderId: string; status: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [value, setValue] = useState(status);
  const [pending, start] = useTransition();
  // The status can also change elsewhere on the page (a payment, tracking), so the menu follows it.
  useEffect(() => setValue(status), [status]);
  const [asking, setAsking] = useState<{ next: string; before: string } | null>(null);

  const [restarting, setRestarting] = useState<{ next: string; before: string } | null>(null);

  function choose(next: string, before = value, stillReady?: boolean, startOver?: boolean) {
    setValue(next);
    start(async () => {
      const res = await changeOrderStatus(orderId, next, stillReady, startOver);
      if (!res.ok) {
        if (res.askReady) { setAsking({ next, before }); return; }
        if (res.askStartOver) { setRestarting({ next, before }); return; }
        setValue(before);
        toast(res.error, { kind: "error", persistent: true });
        return;
      }
      toast(`Status changed to ${options.find((o) => o.value === next)?.label ?? next}`);
      router.refresh();
    });
  }

  return (
    <>
    <label className="statuspick"><span className="sr">Status</span>
      <select value={value} disabled={pending} onChange={(e) => choose(e.target.value)} aria-label="Order status">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
    <ReadyPrompt open={!!asking} onCancel={() => { if (asking) setValue(asking.before); setAsking(null); }}
      onAnswer={(still) => { const a = asking; setAsking(null); if (a) choose(a.next, a.before, still); }} />
    <StartOverPrompt open={!!restarting} onCancel={() => { if (restarting) setValue(restarting.before); setRestarting(null); }}
      onConfirm={() => { const a = restarting; setRestarting(null); if (a) choose(a.next, a.before, undefined, true); }} />
    </>
  );
}
