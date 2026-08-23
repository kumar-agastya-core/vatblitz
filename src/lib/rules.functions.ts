import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { listClientsIdName } from "./data/clients";
import {
  deleteVendorRule,
  getVendorRuleSummary,
  insertVendorRule,
  listVendorRules,
  updateVendorRule,
} from "./data/rules";
import type { RuleWithClient } from "./types";

export const listRules = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid().optional() }).parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<RuleWithClient[]> => {
    const { supabase } = context;
    const [rulesRes, clientsRes] = await Promise.all([
      listVendorRules(supabase, data.clientId),
      listClientsIdName(supabase),
    ]);
    if (rulesRes.error) throw new Error(rulesRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));
    return (rulesRes.data ?? []).map((r) => ({
      ...r,
      clientName: r.client_id ? (names.get(r.client_id) ?? "Unbekannt") : null,
    }));
  });

export const createRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string().uuid().nullable(),
        vendorMatch: z.string().min(1),
        ruleText: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: rule, error } = await insertVendorRule(context.supabase, {
      client_id: data.clientId,
      vendor_match: data.vendorMatch,
      rule_text: data.ruleText,
    });
    if (error) throw new Error(error.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "vendor_rule_created",
      clientId: data.clientId,
      detail: { vendorMatch: data.vendorMatch, ruleText: data.ruleText },
    });
    return rule;
  });

export const updateRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        vendorMatch: z.string().min(1),
        ruleText: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await updateVendorRule(context.supabase, data.id, {
      vendor_match: data.vendorMatch,
      rule_text: data.ruleText,
    });
    if (error) throw new Error(error.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "vendor_rule_updated",
      detail: { id: data.id },
    });
    return { ok: true };
  });

export const deleteRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rule } = await getVendorRuleSummary(context.supabase, data.id);
    const { error } = await deleteVendorRule(context.supabase, data.id);
    if (error) throw new Error(error.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "vendor_rule_deleted",
      clientId: rule?.client_id ?? null,
      detail: { vendorMatch: rule?.vendor_match },
    });
    return { ok: true };
  });
