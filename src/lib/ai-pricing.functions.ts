import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { deleteModelPricing, listModelPricing, upsertModelPricing } from "./data/ai-pricing";
import { getPricingRefreshStatus } from "./data/admin";
import { refreshAllModelPricing } from "./pricing-refresh.server";
import type { AiModelPricing } from "./types";

export const listAiModelPricing = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AiModelPricing[]> => {
    const { data, error } = await listModelPricing(context.supabase);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const saveAiModelPricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        model: z.string().min(1),
        inputUsdPerMillion: z.number().nonnegative(),
        outputUsdPerMillion: z.number().nonnegative(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await upsertModelPricing(supabase, {
      model: data.model,
      input_usd_per_million: data.inputUsdPerMillion,
      output_usd_per_million: data.outputUsdPerMillion,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "ai_model_pricing_saved",
      detail: { model: data.model },
    });
    return { ok: true };
  });

export const deleteAiModelPricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ model: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await deleteModelPricing(supabase, data.model);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "ai_model_pricing_deleted",
      detail: { model: data.model },
    });
    return { ok: true };
  });

export type PricingRefreshStatus = {
  lastRefreshedAt: string | null;
  lastRefreshStatus: string | null;
  lastRefreshSummary: string | null;
};

export const getPricingRefreshInfo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PricingRefreshStatus> => {
    const { data } = await getPricingRefreshStatus(context.supabase);
    return {
      lastRefreshedAt: data?.pricing_last_refreshed_at ?? null,
      lastRefreshStatus: data?.pricing_last_refresh_status ?? null,
      lastRefreshSummary: data?.pricing_last_refresh_summary ?? null,
    };
  });

/** "Preise jetzt aktualisieren" — runs the exact same best-effort refresh
 * the daily cron route runs, on demand. See pricing-refresh.server.ts for
 * what it actually does and its honesty caveat. */
export const refreshAiModelPricingNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const result = await refreshAllModelPricing(supabase);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "ai_model_pricing_refreshed",
      detail: { status: result.status, summary: result.summary },
    });
    return result;
  });
