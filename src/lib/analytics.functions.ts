import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { tierCost } from "./constants";
import type { AnalyticsData } from "./types";

export const getAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ from: z.string().min(1), to: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<AnalyticsData> => {
    const { supabase } = context;
    const [itemsRes, clientsRes] = await Promise.all([
      supabase
        .from("run_items")
        .select("client_id, classification_tier, outcome, created_at")
        .gte("created_at", data.from)
        .lte("created_at", data.to)
        .limit(5000),
      supabase.from("clients").select("id, name, monthly_fee"),
    ]);
    if (itemsRes.error) throw new Error(itemsRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));
    const fees = new Map((clientsRes.data ?? []).map((c) => [c.id, c.monthly_fee]));

    const dayMap = new Map<string, { cache: number; filtered: number; wide: number }>();
    const clientMap = new Map<
      string,
      { clientName: string; vouchers: number; cheap: number; cost: number }
    >();

    for (const item of itemsRes.data ?? []) {
      const day = item.created_at.slice(0, 10);
      const dayEntry = dayMap.get(day) ?? { cache: 0, filtered: 0, wide: 0 };
      const clientEntry = clientMap.get(item.client_id) ?? {
        clientName: names.get(item.client_id) ?? "Unbekannt",
        vouchers: 0,
        cheap: 0,
        cost: 0,
      };
      const cost = tierCost(item.classification_tier);
      clientEntry.vouchers += 1;
      clientEntry.cost += cost;
      if (item.classification_tier === "cache") {
        dayEntry.cache += 1;
        clientEntry.cheap += 1;
      } else if (item.classification_tier === "filtered") {
        dayEntry.filtered += 1;
        clientEntry.cheap += 1;
      } else if (item.classification_tier === "wide") {
        dayEntry.wide += 1;
      }
      dayMap.set(day, dayEntry);
      clientMap.set(item.client_id, clientEntry);
    }

    const daily = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        cache: v.cache,
        filtered: v.filtered,
        wide: v.wide,
        cost:
          v.cache * tierCost("cache") +
          v.filtered * tierCost("filtered") +
          v.wide * tierCost("wide"),
      }));

    const byClient = Array.from(clientMap.entries()).map(([clientId, v]) => {
      const monthlyFee = fees.get(clientId) ?? null;
      return {
        clientId,
        clientName: v.clientName,
        vouchers: v.vouchers,
        cacheRate: v.vouchers > 0 ? v.cheap / v.vouchers : null,
        avgCost: v.vouchers > 0 ? v.cost / v.vouchers : 0,
        totalCost: v.cost,
        monthlyFee,
        marginPct:
          monthlyFee != null && monthlyFee > 0
            ? Math.round(((monthlyFee - v.cost) / monthlyFee) * 100)
            : null,
      };
    });

    return {
      daily,
      byClient,
      totalVouchers: byClient.reduce((s, c) => s + c.vouchers, 0),
      totalCost: byClient.reduce((s, c) => s + c.totalCost, 0),
    };
  });
