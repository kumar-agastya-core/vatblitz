import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { computeCostUsd, type ModelPricing } from "./ai-cost";
import {
  getClientsForAnalytics,
  getModelPricingForAnalytics,
  getRunItemsInRange,
} from "./data/analytics";
import type { AnalyticsData } from "./types";

export const getAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ from: z.string().min(1), to: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data, context }): Promise<AnalyticsData> => {
    const { supabase } = context;
    const [itemsRes, clientsRes, pricingRes] = await Promise.all([
      getRunItemsInRange(supabase, data.from, data.to),
      getClientsForAnalytics(supabase),
      getModelPricingForAnalytics(supabase),
    ]);
    if (itemsRes.error) throw new Error(itemsRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));
    const fees = new Map((clientsRes.data ?? []).map((c) => [c.id, c.monthly_fee]));
    const pricing = new Map<string, ModelPricing>(
      (pricingRes.data ?? []).map((p) => [
        p.model,
        {
          inputUsdPerMillion: p.input_usd_per_million,
          outputUsdPerMillion: p.output_usd_per_million,
        },
      ]),
    );

    const dayMap = new Map<
      string,
      { booked: number; skipped: number; failed: number; total: number; claudeCalls: number }
    >();
    const clientItems = new Map<
      string,
      Array<{ model: string | null; inputTokens: number; outputTokens: number }>
    >();
    const clientVouchers = new Map<string, number>();
    // Tier A/B/zugferd all skip Claude entirely (§1.2) — this is the actual
    // "cache rate" now that classification_tier is really populated,
    // replacing the old always-null placeholder.
    const FREE_TIERS = new Set([
      "pattern",
      "vendor_dominant",
      "zugferd",
      "cache",
      "filtered",
      "wide",
    ]);
    const clientFreeCount = new Map<string, number>();

    for (const item of itemsRes.data ?? []) {
      const day = item.created_at.slice(0, 10);
      const dayEntry = dayMap.get(day) ?? {
        booked: 0,
        skipped: 0,
        failed: 0,
        total: 0,
        claudeCalls: 0,
      };
      if (item.outcome === "booked") dayEntry.booked += 1;
      else if (item.outcome === "skipped_pending_contact") dayEntry.skipped += 1;
      else dayEntry.failed += 1;
      dayEntry.total += 1;
      if (item.classification_tier === "claude") dayEntry.claudeCalls += 1;
      dayMap.set(day, dayEntry);

      clientVouchers.set(item.client_id, (clientVouchers.get(item.client_id) ?? 0) + 1);
      if (item.classification_tier && FREE_TIERS.has(item.classification_tier)) {
        clientFreeCount.set(item.client_id, (clientFreeCount.get(item.client_id) ?? 0) + 1);
      }
      const list = clientItems.get(item.client_id) ?? [];
      list.push({
        model: item.model_used,
        inputTokens: item.input_tokens,
        outputTokens: item.output_tokens,
      });
      clientItems.set(item.client_id, list);
    }

    const daily = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({
        date,
        booked: v.booked,
        skipped: v.skipped,
        failed: v.failed,
        claudeCallsPer100: v.total > 0 ? Math.round((v.claudeCalls / v.total) * 100) : null,
      }));

    let overallFullyPriced = true;
    const byClient = Array.from(clientVouchers.entries()).map(([clientId, vouchers]) => {
      const monthlyFee = fees.get(clientId) ?? null;
      const items = clientItems.get(clientId) ?? [];
      const { costUsd, unpricedTokens, fullyPriced } = computeCostUsd(items, pricing);
      if (!fullyPriced) overallFullyPriced = false;
      return {
        clientId,
        clientName: names.get(clientId) ?? "Unbekannt",
        vouchers,
        // Real Tier A/B/zugferd share — the fraction of vouchers that
        // skipped Claude entirely (§1.2). Was permanently null before the
        // tiering rebuild, since classification_tier was never populated.
        cacheRate: vouchers > 0 ? ((clientFreeCount.get(clientId) ?? 0) / vouchers) * 100 : null,
        avgCostUsd: vouchers > 0 ? costUsd / vouchers : null,
        totalCostUsd: costUsd,
        unpricedTokens,
        monthlyFee,
        // Deliberately not computed: monthlyFee is EUR, costUsd is USD (real
        // Anthropic billing currency — see ai-cost.ts), and there's no live
        // FX rate configured anywhere in this app. Silently subtracting a
        // dollar figure from a euro figure would be exactly the kind of
        // silently-wrong number this whole change replaced. Null until a
        // real, admin-entered exchange rate exists to do this honestly.
        marginPct: null as number | null,
      };
    });

    return {
      daily,
      byClient,
      totalVouchers: byClient.reduce((s, c) => s + c.vouchers, 0),
      totalCostUsd: byClient.reduce((s, c) => s + c.totalCostUsd, 0),
      fullyPriced: overallFullyPriced,
    };
  });
