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
  updateRunItemCategoryFields,
  upsertVoucherReset,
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
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: client } = await getClientIdNameStatusById(supabase, data.clientId);
    if (!client) throw new Error("Mandant nicht gefunden");
    if (client.status !== "active") {
      throw new Error("Nur aktive Mandanten können verarbeitet werden");
    }
    const { data: run, error } = await insertRun(supabase, data.clientId);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "pipeline_triggered",
      clientId: data.clientId,
      detail: { runId: run.id },
    });

    // Runs the pipeline inline, in this same request. On Cloudflare Workers
    // this risks the platform's request-timeout on a client with many
    // unchecked vouchers (each Claude call alone is throttled to one per
    // 15s) — acceptable for now: the run row is already "running" so a cut
    // request just leaves it stuck rather than losing data, and this is
    // still the testing phase. Revisit with a queue/cron dispatch once a
    // hosting decision extends beyond this deployment.
    try {
      await runPipelineForClient(supabase, data.clientId, run.id);
    } catch (e) {
      // runPipelineForClient itself writes a "failed" report on every
      // handled error path — this only catches something escaping that,
      // so the run doesn't hang at "running" forever.
      const { applyPipelineReport } = await import("./pipeline-report-apply.server");
      await applyPipelineReport({
        clientId: data.clientId,
        runId: run.id,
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

    return { id: run.id };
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
