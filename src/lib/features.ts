import { cache } from "react";
import { requireWorkspace } from "@/lib/workspace";

/** Parts of the app that can be switched off (decision 292), with the words the switches screen uses. */
export const FEATURES = { sales: { name: "Sales", about: "The Sales view in Finances: Etsy sales files, Shopify sales import and listing matching." } } as const;
export type FeatureKey = keyof typeof FEATURES;

/** Whether this workspace has a feature. Anything that goes wrong, including a database without switches yet, reads as off. */
export const featureOn = cache(async function featureOn(key: FeatureKey): Promise<boolean> {
  const { supabase, workspace } = await requireWorkspace();
  const { data, error } = await supabase.rpc("feature_enabled", { p_workspace_id: workspace.id, p_key: key });
  return !error && data === true;
});
