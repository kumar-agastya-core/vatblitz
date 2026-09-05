// Data-access layer for the analytics/dashboard read paths. These don't own
// any table of their own — they compose queries already owned by
// `data/runs.ts`, `data/clients.ts` and `data/exceptions.ts` so the
// *.functions.ts handlers have a single, domain-named import.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { listRunItemsForAnalytics } from "./runs";
import { listClientsIdNameFee } from "./clients";
import { listModelPricing } from "./ai-pricing";

type DB = SupabaseClient<Database>;

export async function getRunItemsInRange(supabase: DB, from: string, to: string) {
  return listRunItemsForAnalytics(supabase, from, to);
}

export async function getClientsForAnalytics(supabase: DB) {
  return listClientsIdNameFee(supabase);
}

export async function getModelPricingForAnalytics(supabase: DB) {
  return listModelPricing(supabase);
}
