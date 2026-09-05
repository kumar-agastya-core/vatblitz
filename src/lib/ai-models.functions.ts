import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { listAvailableModels, resolveAnthropicApiKey, type ClaudeModel } from "./anthropic.server";

export type ListClaudeModelsResult = { models: ClaudeModel[]; error: string | null };

/** Lists the models actually available to the configured Anthropic key —
 * whichever one resolveAnthropicApiKey picks (Settings-stored key first,
 * env var fallback). There's one shared key for now (no per-client Claude
 * credential exists yet), so this is the same list for every client. Used
 * to populate the per-client model picker with real, currently-callable
 * options instead of a hardcoded guess that could drift from what
 * Anthropic exposes. */
export const listClaudeModels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ListClaudeModelsResult> => {
    const apiKey = await resolveAnthropicApiKey(context.supabase);
    if (!apiKey) {
      return { models: [], error: "Kein Claude API-Schlüssel hinterlegt (Einstellungen)" };
    }
    try {
      const models = await listAvailableModels(apiKey);
      return { models, error: null };
    } catch (e) {
      return { models: [], error: e instanceof Error ? e.message : String(e) };
    }
  });
