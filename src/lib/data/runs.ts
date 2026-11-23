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

export async function insertRun(
  supabase: DB,
  clientId: string,
  mode: "full" | "contacts_only" = "full",
) {
  return supabase
    .from("pipeline_runs")
    .insert({ client_id: clientId, status: "running", mode })
    .select()
    .single();
}

/** Same insert, but the caller doesn't need the created row back. */
export async function insertRunBare(
  supabase: DB,
  clientId: string,
  mode: "full" | "contacts_only" = "full",
) {
  return supabase.from("pipeline_runs").insert({ client_id: clientId, status: "running", mode });
}

export async function listRunsTokensToday(supabase: DB, todayIso: string) {
  return supabase.from("pipeline_runs").select("tokens_used_total").gte("started_at", todayIso);
}

/** Client IDs with a currently-"running" pipeline_runs row — the cron
 * dispatcher skips these (one-active-run-per-client, same guard the
 * target-solution doc gives via a partial unique index; expressed here as
 * an application-level check since this project has no such index).
 *
 * Excludes rows whose `started_at` is older than `staleAfterMinutes`
 * (default 15) — a run that got cut off by a platform timeout mid-batch
 * used to stay "running" forever and permanently block every future
 * scheduled run for that client, since this function never distinguished
 * "genuinely still going" from "abandoned". 15 minutes is comfortably
 * longer than any single bounded batch (see runPipelineForClient's
 * maxVouchers) but shorter than the gap between cron ticks
 * (hourly/daily), so a legitimately in-progress multi-batch run — which
 * loops within one cron invocation, never spanning ticks — is never
 * mistaken for stale. */
export async function listRunningClientIds(supabase: DB, staleAfterMinutes = 15) {
  const cutoff = new Date(Date.now() - staleAfterMinutes * 60 * 1000).toISOString();
  return supabase
    .from("pipeline_runs")
    .select("client_id")
    .eq("status", "running")
    .gte("started_at", cutoff);
}

/** Watchdog for a "running" row whose backing process is actually dead —
 * a platform-killed/crashed request never gets a chance to run its own
 * catch block, so `status` just stays 'running' forever and the UI's
 * "Taking unusually long" banner (client-side, derived purely from log
 * timestamps) climbs indefinitely with nothing server-side ever
 * resolving it. `listRunningClientIds`'s 15-min cutoff only stops a
 * SECOND run from starting — it never touches the stuck row itself.
 *
 * Staleness is measured from the run's last LOG activity (not
 * `started_at`), since a legitimate multi-batch run can genuinely take a
 * while — logs land continuously throughout real processing, so no new
 * log row for `staleAfterMinutes` is a reliable "nothing is actually
 * happening anymore" signal. 20 minutes is comfortably above the Claude
 * retry ladder's worst case (~11 min across 4 attempts, see
 * CLAUDE_FETCH_TIMEOUT_MS in anthropic.server.ts) plus margin for a slow
 * Lexware call, so it won't fire on a run that's merely in a long retry. */
export async function reapStaleRuns(
  supabase: DB,
  opts: { clientId?: string | undefined; staleAfterMinutes?: number } = {},
) {
  const staleAfterMinutes = opts.staleAfterMinutes ?? 20;
  let query = supabase
    .from("pipeline_runs")
    .select("id, client_id, started_at, cancel_requested")
    .eq("status", "running");
  if (opts.clientId) query = query.eq("client_id", opts.clientId);
  const { data: runningRows, error } = await query;
  if (error || !runningRows || runningRows.length === 0) return { reaped: 0 };

  const cutoffMs = Date.now() - staleAfterMinutes * 60 * 1000;
  let reaped = 0;
  for (const run of runningRows) {
    const { data: lastLog } = await supabase
      .from("pipeline_run_logs")
      .select("seq, created_at")
      .eq("run_id", run.id)
      .order("seq", { ascending: false })
      .limit(1)
      .maybeSingle();
    const lastActivityIso = lastLog?.created_at ?? run.started_at;
    if (new Date(lastActivityIso).getTime() > cutoffMs) continue; // still fresh

    const finalStatus = run.cancel_requested ? "cancelled" : "failed";
    const { error: updateErr } = await supabase
      .from("pipeline_runs")
      .update({ status: finalStatus, finished_at: new Date().toISOString() })
      .eq("id", run.id)
      .eq("status", "running"); // idempotency guard against a concurrent reap
    if (updateErr) continue;

    await supabase.from("pipeline_run_logs").insert({
      run_id: run.id,
      client_id: run.client_id,
      seq: (lastLog?.seq ?? -1) + 1,
      level: "error",
      step: "system",
      voucher_id: null,
      message:
        finalStatus === "cancelled"
          ? `Lauf automatisch als "abgebrochen" markiert — seit über ${staleAfterMinutes} Minuten keine Aktivität (Stopp-Anfrage war gesetzt, aber der Prozess hat nie reagiert, vermutlich serverseitig beendet).`
          : `Lauf automatisch als "fehlgeschlagen" markiert — seit über ${staleAfterMinutes} Minuten keine Aktivität (Prozess vermutlich serverseitig abgebrochen, ohne den Lauf-Status zu aktualisieren).`,
      detail: null,
    });
    reaped += 1;
  }
  return { reaped };
}

/** The kill switch — sets a cooperative flag on a running row. Scoped to
 * status='running' so this can never resurrect an already-finished run.
 * Checked once per voucher inside runPipelineForClient's loop; it cannot
 * interrupt a single already-in-flight external API call (see the fetch
 * timeouts in anthropic.server.ts / gemini.server.ts for that half). */
export async function requestRunCancellation(supabase: DB, runId: string) {
  return supabase
    .from("pipeline_runs")
    .update({ cancel_requested: true })
    .eq("id", runId)
    .eq("status", "running");
}

/** Read the flag `requestRunCancellation` sets — polled once per voucher,
 * not held in memory for the run's whole lifetime, so a cancellation
 * requested mid-run is seen on the very next check regardless of which
 * batch/invocation is currently executing. */
export async function getRunCancelRequested(supabase: DB, runId: string) {
  return supabase.from("pipeline_runs").select("cancel_requested").eq("id", runId).maybeSingle();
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

/** §3 Stage 4 duplicate-invoice guard — before any tier: has this contact
 * already had a *booked* voucher with the same invoice number, or the same
 * gross amount on the same date? Catches a re-scanned/re-sent PDF that
 * pdf_hash (byte-identical only) would miss. Contact-scoped, not
 * client-wide, in case two different vendors happen to number invoices
 * the same way. */
export async function findBookedDuplicate(
  supabase: DB,
  clientId: string,
  contactId: string,
  opts: { invoiceNumber: string | null; totalGross: number | null; issueDate: string | null },
) {
  if (opts.invoiceNumber) {
    const byNumber = await supabase
      .from("run_items")
      .select("id")
      .eq("client_id", clientId)
      .eq("contact_id", contactId)
      .eq("outcome", "booked")
      .eq("invoice_number", opts.invoiceNumber)
      .limit(1)
      .maybeSingle();
    if (byNumber.data) return byNumber;
  }
  if (opts.totalGross != null && opts.issueDate) {
    return supabase
      .from("run_items")
      .select("id")
      .eq("client_id", clientId)
      .eq("contact_id", contactId)
      .eq("outcome", "booked")
      .eq("total_gross", opts.totalGross)
      .eq("issue_date", opts.issueDate)
      .limit(1)
      .maybeSingle();
  }
  return { data: null, error: null };
}

/** §5.3 CorrectionSyncWorkflow input: every booked run_item in the last N
 * days, across all clients (the route filters/groups by client itself
 * since each needs its own Lexware key). Capped per call to bound one
 * cron invocation's duration — this project has no queue, so a very large
 * backlog needs a few nightly runs to fully catch up, same accepted
 * tradeoff as inline pipeline execution generally. */
export async function listRecentBookedRunItems(supabase: DB, sinceIso: string, limit = 300) {
  return supabase
    .from("run_items")
    .select("id, client_id, contact_id, category_id, voucher_id, created_at")
    .eq("outcome", "booked")
    .not("voucher_id", "is", null)
    .not("contact_id", "is", null)
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: true })
    .limit(limit);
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

/** Most recent run_items for one (client, Lexware voucher) pair, newest
 * first — used to detect a voucher that keeps failing the same way run
 * after run, so it can be circuit-broken instead of retried forever.
 * `sinceIso`, when given, excludes anything older — used to make a manual
 * reset (see voucher_resets below) actually forget prior failures instead
 * of just adding one more row to average against. */
export async function listRecentOutcomesForVoucher(
  supabase: DB,
  clientId: string,
  voucherId: string,
  limit = 5,
  sinceIso?: string,
) {
  let query = supabase
    .from("run_items")
    .select("outcome")
    .eq("client_id", clientId)
    .eq("voucher_id", voucherId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (sinceIso) query = query.gt("created_at", sinceIso);
  return query;
}

// ---- voucher_resets ------------------------------------------------------

/** Non-destructive "forget past failures" marker for the circuit breaker —
 * never touches existing run_items (keeps the GoBD audit trail intact),
 * just gives listRecentOutcomesForVoucher a cutoff to ignore everything
 * before it. Upserting again just moves the cutoff forward. */
export async function upsertVoucherReset(
  supabase: DB,
  clientId: string,
  voucherId: string,
  resetBy: string,
) {
  return supabase.from("voucher_resets").upsert(
    {
      client_id: clientId,
      voucher_id: voucherId,
      reset_at: new Date().toISOString(),
      reset_by: resetBy,
    },
    { onConflict: "client_id,voucher_id" },
  );
}

export async function getVoucherResetAt(supabase: DB, clientId: string, voucherId: string) {
  return supabase
    .from("voucher_resets")
    .select("reset_at")
    .eq("client_id", clientId)
    .eq("voucher_id", voucherId)
    .maybeSingle();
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

/** Resolves a pending_review row's outcome once approve/reject actually
 * decided its fate — resumeAndBookVoucher writes the real booking result as
 * a *new* run_item (its own run row, so it shows up in run history like any
 * other booking), which previously left the original pending_review row
 * untouched forever: the Needs Review queue filters on outcome=
 * "pending_review", so an approved-and-booked item kept reappearing there
 * indefinitely. This closes that loop for both directions. */
export async function updateRunItemOutcome(
  supabase: DB,
  itemId: string,
  outcome: RunItemOutcome,
  blockedReason?: string,
) {
  return supabase
    .from("run_items")
    .update({ outcome, ...(blockedReason !== undefined ? { blocked_reason: blockedReason } : {}) })
    .eq("id", itemId);
}
