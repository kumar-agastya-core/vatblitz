// Data-access layer for the analytics/dashboard read paths. These don't own
// any table of their own — they compose queries already owned by
// `data/runs.ts`, `data/clients.ts` and `data/exceptions.ts` so the
// *.functions.ts handlers have a single, domain-named import.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { listRunItemsForAnalytics } from "./runs";
import { listClientsIdNameFee } from "./clients";

type DB = SupabaseClient<Database>;

export async function getRunItemsInRange(supabase: DB, from: string, to: string) {
  return listRunItemsForAnalytics(supabase, from, to);
}

export async function getClientsForAnalytics(supabase: DB) {
  return listClientsIdNameFee(supabase);
}
