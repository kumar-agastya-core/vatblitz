import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { listAvailableModels, type ClaudeModel } from "./anthropic.server";

export type ListClaudeModelsResult = { models: ClaudeModel[]; error: string | null };

/** Lists the models actually available to the configured ANTHROPIC_API_KEY —
 * there's one shared key for now (no per-client Claude credential exists
 * yet), so this is the same list for every client. Used to populate the
 * per-client model picker with real, currently-callable options instead of
 * a hardcoded guess that could drift from what Anthropic exposes. */
export const listClaudeModels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<ListClaudeModelsResult> => {
    const apiKey = process.env["ANTHROPIC_API_KEY"];
    if (!apiKey) {
      return { models: [], error: "ANTHROPIC_API_KEY ist nicht konfiguriert" };
    }
    try {
      const models = await listAvailableModels(apiKey);
      return { models, error: null };
    } catch (e) {
      return { models: [], error: e instanceof Error ? e.message : String(e) };
    }
  });
