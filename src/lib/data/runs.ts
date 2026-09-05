// Data-access layer for `pipeline_runs` and `run_items`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type RunStatus = Database["public"]["Enums"]["run_status"];
type RunItemOutcome = Database["public"]["Enums"]["run_item_outcome"];

// ---- pipeline_runs -----------------------------------------------------

export async function listRuns(
  supabase: DB,
  filters: {
    clientId?: string | undefined;
    status?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  },
) {
  let query = supabase
    .from("pipeline_runs")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(200);
  if (filters.clientId) query = query.eq("client_id", filters.clientId);
  if (filters.status) query = query.eq("status", filters.status as RunStatus);
  if (filters.from) query = query.gte("started_at", filters.from);
  if (filters.to) query = query.lte("started_at", filters.to);
  return query;
}

export async function insertRun(supabase: DB, clientId: string) {
  return supabase
    .from("pipeline_runs")
    .insert({ client_id: clientId, status: "running" })
    .select()
    .single();
}

/** Same insert, but the caller doesn't need the created row back. */
export async function insertRunBare(supabase: DB, clientId: string) {
  return supabase.from("pipeline_runs").insert({ client_id: clientId, status: "running" });
}

export async function listRunsTokensToday(supabase: DB, todayIso: string) {
  return supabase.from("pipeline_runs").select("tokens_used_total").gte("started_at", todayIso);
}

export async function listFailedRunsSince(supabase: DB, sinceIso: string) {
  return supabase
    .from("pipeline_runs")
    .select("client_id, started_at")
    .eq("status", "failed")
    .gte("started_at", sinceIso);
}

/** Most recent 1000 runs, used to derive "last run at" per client. */
export async function listRecentRunsForLastRun(supabase: DB) {
  return supabase
    .from("pipeline_runs")
    .select("client_id, started_at")
    .order("started_at", { ascending: false })
    .limit(1000);
}

// ---- pipeline_run_logs ---------------------------------------------------

/** Full step-by-step debug log of one run, in write order. 2000-row cap is
 * far above any realistic run (~15 rows per voucher). */
export async function listRunLogs(supabase: DB, runId: string) {
  return supabase
    .from("pipeline_run_logs")
    .select("*")
    .eq("run_id", runId)
    .order("seq", { ascending: true })
    .limit(2000);
}

// ---- run_items -----------------------------------------------------------

export async function listRunItems(
  supabase: DB,
  filters: {
    runId?: string | undefined;
    clientId?: string | undefined;
    outcome?: string | undefined;
  },
) {
  let query = supabase
    .from("run_items")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);
  if (filters.runId) query = query.eq("run_id", filters.runId);
  if (filters.clientId) query = query.eq("client_id", filters.clientId);
  if (filters.outcome) query = query.eq("outcome", filters.outcome as RunItemOutcome);
  return query;
}

export async function listRunItemsForAnalytics(supabase: DB, from: string, to: string) {
  return supabase
    .from("run_items")
    .select(
      "client_id, classification_tier, outcome, created_at, model_used, input_tokens, output_tokens",
    )
    .gte("created_at", from)
    .lte("created_at", to)
    .limit(5000);
}

export async function listRunItemsToday(supabase: DB, todayIso: string) {
  return supabase
    .from("run_items")
    .select("client_id, outcome, classification_tier, model_used, input_tokens, output_tokens")
    .gte("created_at", todayIso);
}

export async function countBookedRunItemsToday(supabase: DB, todayIso: string) {
  return supabase
    .from("run_items")
    .select("id", { count: "exact", head: true })
    .eq("outcome", "booked")
    .gte("created_at", todayIso);
}

export async function listRunItemCategoryUsage(supabase: DB, clientId: string, sinceIso: string) {
  return supabase
    .from("run_items")
    .select("category_id")
    .eq("client_id", clientId)
    .gte("created_at", sinceIso)
    .not("category_id", "is", null);
}

export async function getRunItemsByIds(supabase: DB, ids: string[]) {
  return supabase.from("run_items").select("*").in("id", ids);
}

export async function getRunItemSummaryById(supabase: DB, itemId: string) {
  return supabase
    .from("run_items")
    .select("id, client_id, vendor_name_extracted, category_name")
    .eq("id", itemId)
    .maybeSingle();
}

export async function getRunItemForCategoryUpdate(supabase: DB, itemId: string) {
  return supabase
    .from("run_items")
    .select("client_id, vendor_name_extracted, category_name")
    .eq("id", itemId)
    .maybeSingle();
}

export async function updateRunItemCategoryFields(
  supabase: DB,
  itemId: string,
  patch: { categoryId: string; categoryName: string },
) {
  return supabase
    .from("run_items")
    .update({ category_id: patch.categoryId, category_name: patch.categoryName })
    .eq("id", itemId);
}
