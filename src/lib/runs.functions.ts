import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getClientIdNameStatusById, listClientsIdName } from "./data/clients";
import { resolveExceptionsByReferenceId } from "./data/exceptions";
import {
  getRunItemForCategoryUpdate,
  getRunItemsByIds,
  getRunItemSummaryById,
  insertRun,
  insertRunBare,
  listRunItems as listRunItemsRows,
  listRunLogs as listRunLogsRows,
  listRuns as listRunsRows,
  reapStaleRuns,
  updateRunItemCategoryFields,
  upsertVoucherReset,
  requestRunCancellation,
} from "./data/runs";
import { runPipelineForClient } from "./pipeline-orchestrator.server";
import type { RunItemWithClient, RunWithClient } from "./types";

export const listRuns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string().uuid().optional(),
        status: z.string().optional(),
        from: z.string().optional(),
        to: z.string().optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<RunWithClient[]> => {
    const { supabase } = context;
    // Self-heals a "running" row whose backing process is actually dead
    // (platform-killed, never reached its own catch block) — this query
    // runs on every page load and every 5s poll while a run looks active,
    // so a zombie run gets flipped to 'failed'/'cancelled' here almost as
    // soon as it goes stale, without waiting for the next cron tick.
    await reapStaleRuns(supabase, { clientId: data.clientId }).catch(() => {});
    const [runsRes, clientsRes] = await Promise.all([
      listRunsRows(supabase, data),
      listClientsIdName(supabase),
    ]);
    if (runsRes.error) throw new Error(runsRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));
    return (runsRes.data ?? []).map((r) => ({
      ...r,
      clientName: names.get(r.client_id) ?? "Unbekannt",
    }));
  });

export const triggerRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid(), runId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: client } = await getClientIdNameStatusById(supabase, data.clientId);
    if (!client) throw new Error("Mandant nicht gefunden");
    if (client.status !== "active") {
      throw new Error("Nur aktive Mandanten können verarbeitet werden");
    }

    // A batched continuation (data.runId given) reuses the SAME run row
    // across multiple invocations instead of creating a new one per
    // batch — each batch's stats accumulate onto it (see
    // applyPipelineReport's isFinalBatch handling) rather than
    // overwriting. Only the very first call in a run's lifecycle creates
    // the row / writes the trigger audit entry.
    let runId = data.runId;
    if (!runId) {
      const { data: run, error } = await insertRun(supabase, data.clientId);
      if (error) throw new Error(error.message);
      runId = run.id;
      await writeAudit(supabase, {
        actor: actorFromClaims(context.claims),
        action: "pipeline_triggered",
        clientId: data.clientId,
        detail: { runId },
      });
    }

    // Runs one bounded batch inline, in this same request — bounded by
    // runPipelineForClient's own maxVouchers cap, specifically so this
    // can't hit Cloudflare's request-duration limit regardless of how
    // large the client's unchecked-voucher backlog is. The caller
    // (client-side continuation loop) keeps calling with the same runId
    // while `hasMore` comes back true.
    let hasMore = false;
    try {
      const result = await runPipelineForClient(supabase, data.clientId, runId);
      hasMore = result.hasMore;
    } catch (e) {
      // runPipelineForClient itself writes a "failed" report on every
      // handled error path — this only catches something escaping that,
      // so the run doesn't hang at "running" forever.
      const { applyPipelineReport } = await import("./pipeline-report-apply.server");
      await applyPipelineReport({
        clientId: data.clientId,
        runId,
        status: "failed",
        stats: {
          pdfsFound: 0,
          pdfsBooked: 0,
          pdfsSkipped: 0,
          pdfsFailed: 0,
          tokensUsedTotal: 0,
          tokensInputTotal: 0,
          tokensOutputTotal: 0,
        },
        items: [],
        pendingContacts: [],
        exceptions: [{ type: "hard_failure", summary: e instanceof Error ? e.message : String(e) }],
      }).catch(() => {
        // Best-effort — if even this fails, the run stays "running" and
        // shows up via the dashboard's stale-run detection.
      });
    }

    return { id: runId, hasMore };
  });

/** "Contacts only" — scans every unchecked voucher for vendor identity
 * alone (fetch + extract + contact match/new-vendor request), never
 * categorises or books. Built for a backlog with many unknown vendors:
 * get them ALL into the New Vendors review queue in one pass, approve
 * them there, then a normal run (triggerRun) books cleanly with nothing
 * left blocked. Never trips the possible-duplicate guard either — that
 * check only means anything relative to an actual booking, which this
 * mode never performs. Otherwise identical batching/continuation shape
 * to triggerRun. */
export const triggerContactsOnlyRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid(), runId: z.string().uuid().optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: client } = await getClientIdNameStatusById(supabase, data.clientId);
    if (!client) throw new Error("Mandant nicht gefunden");
    if (client.status !== "active") {
      throw new Error("Nur aktive Mandanten können verarbeitet werden");
    }

    let runId = data.runId;
    if (!runId) {
      const { data: run, error } = await insertRun(supabase, data.clientId, "contacts_only");
      if (error) throw new Error(error.message);
      runId = run.id;
      await writeAudit(supabase, {
        actor: actorFromClaims(context.claims),
        action: "pipeline_contacts_only_triggered",
        clientId: data.clientId,
        detail: { runId },
      });
    }

    let hasMore = false;
    try {
      const result = await runPipelineForClient(
        supabase,
        data.clientId,
        runId,
        undefined,
        "contacts_only",
      );
      hasMore = result.hasMore;
    } catch (e) {
      const { applyPipelineReport } = await import("./pipeline-report-apply.server");
      await applyPipelineReport({
        clientId: data.clientId,
        runId,
        status: "failed",
        stats: {
          pdfsFound: 0,
          pdfsBooked: 0,
          pdfsSkipped: 0,
          pdfsFailed: 0,
          tokensUsedTotal: 0,
          tokensInputTotal: 0,
          tokensOutputTotal: 0,
        },
        items: [],
        pendingContacts: [],
        exceptions: [{ type: "hard_failure", summary: e instanceof Error ? e.message : String(e) }],
      }).catch(() => {
        // Best-effort — same reasoning as triggerRun's catch above.
      });
    }

    return { id: runId, hasMore };
  });

/** The kill switch — sets a cooperative cancel flag on a running run.
 * runPipelineForClient checks it once per voucher and stops before
 * starting the next one; it cannot interrupt a single already-in-flight
 * external API call (see the Gemini/Claude fetch timeouts for that half
 * of "an unrecoverable hang"). The live Debug view already polls every
 * 2s, so the run flipping to 'cancelled' shows up there on its own —
 * no extra plumbing needed for "real time". */
export const cancelRun = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ runId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await requestRunCancellation(context.supabase, data.runId);
    if (error) throw new Error(error.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "pipeline_cancel_requested",
      detail: { runId: data.runId },
    });
    return { ok: true };
  });

export const listRunItems = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        runId: z.string().uuid().optional(),
        clientId: z.string().uuid().optional(),
        outcome: z.string().optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<RunItemWithClient[]> => {
    const { supabase } = context;
    const [itemsRes, clientsRes] = await Promise.all([
      listRunItemsRows(supabase, data),
      listClientsIdName(supabase),
    ]);
    if (itemsRes.error) throw new Error(itemsRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));
    return (itemsRes.data ?? []).map((item) => ({
      ...item,
      clientName: names.get(item.client_id) ?? "Unbekannt",
    }));
  });

/** Step-by-step debug log of one run, for the client Debug tab. Polled
 * every 2s while the run is "running" — inserts commit live during the
 * inline pipeline execution, so this shows real-time progress. */
export const listRunLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ runId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: rows, error } = await listRunLogsRows(supabase, data.runId);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const rebookItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ itemId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: item } = await getRunItemSummaryById(supabase, data.itemId);
    if (!item) throw new Error("Beleg nicht gefunden");

    const { error } = await insertRunBare(supabase, item.client_id);
    if (error) throw new Error(error.message);

    await resolveExceptionsByReferenceId(supabase, data.itemId);

    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "voucher_rebooked",
      clientId: item.client_id,
      detail: { vendorName: item.vendor_name_extracted, category: item.category_name },
    });
    return { ok: true };
  });

export const updateRunItemCategory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        itemId: z.string().uuid(),
        categoryId: z.string(),
        categoryName: z.string(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: item } = await getRunItemForCategoryUpdate(supabase, data.itemId);
    if (!item) throw new Error("Beleg nicht gefunden");
    const { error } = await updateRunItemCategoryFields(supabase, data.itemId, {
      categoryId: data.categoryId,
      categoryName: data.categoryName,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "voucher_category_changed",
      clientId: item.client_id,
      detail: {
        vendorName: item.vendor_name_extracted,
        from: item.category_name,
        to: data.categoryName,
      },
    });
    return { ok: true };
  });

/** "Reset permanently failed" — the circuit breaker in
 * pipeline-orchestrator.server.ts stops retrying a voucher after 3
 * consecutive booking failures; this is the manual way back in once
 * whatever caused them is actually fixed (e.g. a category re-sync). Never
 * touches the existing run_items rows (keeps the GoBD audit trail intact)
 * — it just records a reset_at cutoff, so the circuit breaker's failure
 * count ignores everything before it on the next run. */
export const resetPermanentlyFailedItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ itemId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: items } = await getRunItemsByIds(supabase, [data.itemId]);
    const item = items?.[0];
    if (!item) throw new Error("Beleg nicht gefunden");
    if (!item.voucher_id) throw new Error("Beleg hat keine Lexware-Belegnummer hinterlegt");
    const actor = actorFromClaims(context.claims);
    const { error } = await upsertVoucherReset(supabase, item.client_id, item.voucher_id, actor);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor,
      action: "voucher_circuit_breaker_reset",
      clientId: item.client_id,
      detail: {
        itemId: data.itemId,
        voucherId: item.voucher_id,
        vendorName: item.vendor_name_extracted,
      },
    });
    return { ok: true };
  });

/** Deletes the cached AI extraction/decision for a voucher, so the next run
 * re-reads the PDF and re-classifies from scratch instead of reusing a
 * stale cached category. */
export const clearVoucherAiCache = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ itemId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: items } = await getRunItemsByIds(supabase, [data.itemId]);
    const item = items?.[0];
    if (!item) throw new Error("Beleg nicht gefunden");
    if (!item.voucher_id) throw new Error("Beleg hat keine Lexware-Belegnummer hinterlegt");
    const { error, count } = await supabase
      .from("voucher_extractions")
      .delete({ count: "exact" })
      .eq("client_id", item.client_id)
      .eq("lexware_voucher_id", item.voucher_id);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "voucher_ai_cache_cleared",
      clientId: item.client_id,
      detail: { itemId: data.itemId, voucherId: item.voucher_id, deleted: count ?? 0 },
    });
    return { ok: true, deleted: count ?? 0 };
  });
