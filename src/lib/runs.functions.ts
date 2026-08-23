import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { actorFromClaims, writeAudit } from "./audit.server";
import type { RunItemWithClient, RunWithClient } from "./types";

type RunStatus = Database["public"]["Enums"]["run_status"];
type RunItemOutcome = Database["public"]["Enums"]["run_item_outcome"];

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
    let query = supabase
      .from("pipeline_runs")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(200);
    if (data.clientId) query = query.eq("client_id", data.clientId);
    if (data.status) query = query.eq("status", data.status as RunStatus);
    if (data.from) query = query.gte("started_at", data.from);
    if (data.to) query = query.lte("started_at", data.to);
    const [runsRes, clientsRes] = await Promise.all([
      query,
      supabase.from("clients").select("id, name"),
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
    const { data: client } = await supabase
      .from("clients")
      .select("id, name, status")
      .eq("id", data.clientId)
      .maybeSingle();
    if (!client) throw new Error("Mandant nicht gefunden");
    if (client.status !== "active") {
      throw new Error("Nur aktive Mandanten können verarbeitet werden");
    }
    const { data: run, error } = await supabase
      .from("pipeline_runs")
      .insert({ client_id: data.clientId, status: "running" })
      .select()
      .single();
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
    let query = supabase
      .from("run_items")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (data.runId) query = query.eq("run_id", data.runId);
    if (data.clientId) query = query.eq("client_id", data.clientId);
    if (data.outcome) query = query.eq("outcome", data.outcome as RunItemOutcome);
    const [itemsRes, clientsRes] = await Promise.all([
      query,
      supabase.from("clients").select("id, name"),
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
    const { data: item } = await supabase
      .from("run_items")
      .select("id, client_id, vendor_name_extracted, category_name")
      .eq("id", data.itemId)
      .maybeSingle();
    if (!item) throw new Error("Beleg nicht gefunden");

    const { error } = await supabase.from("pipeline_runs").insert({
      client_id: item.client_id,
      status: "running",
    });
    if (error) throw new Error(error.message);

    await supabase
      .from("exceptions")
      .update({ resolved_at: new Date().toISOString() })
      .eq("reference_id", data.itemId)
      .is("resolved_at", null);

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
    const { data: item } = await supabase
      .from("run_items")
      .select("client_id, vendor_name_extracted, category_name")
      .eq("id", data.itemId)
      .maybeSingle();
    if (!item) throw new Error("Beleg nicht gefunden");
    const { error } = await supabase
      .from("run_items")
      .update({ category_id: data.categoryId, category_name: data.categoryName })
      .eq("id", data.itemId);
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
