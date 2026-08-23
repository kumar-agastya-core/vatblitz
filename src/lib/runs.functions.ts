import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getClientIdNameStatusById, listClientsIdName } from "./data/clients";
import { resolveExceptionsByReferenceId } from "./data/exceptions";
import {
  getRunItemForCategoryUpdate,
  getRunItemSummaryById,
  insertRun,
  insertRunBare,
  listRunItems as listRunItemsRows,
  listRuns as listRunsRows,
  updateRunItemCategoryFields,
} from "./data/runs";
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

export const rebookItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ itemId: z.string().uuid() }).parse(input),
  )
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
