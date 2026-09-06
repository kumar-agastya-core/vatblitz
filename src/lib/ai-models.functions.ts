import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getDefaultModels, upsertDefaultModels } from "./data/admin";
import { listAvailableModels, resolveAnthropicApiKey, type ClaudeModel } from "./anthropic.server";
import { listGeminiModels, resolveGeminiApiKey, type GeminiModel } from "./gemini.server";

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

export type ListGeminiModelsResult = { models: GeminiModel[]; error: string | null };

/** Same as listClaudeModels, for Gemini — real, currently-callable models
 * from the configured key's live /v1beta/models list, not a hardcoded
 * guess. Used to populate the Settings default-model picker. */
export const listGeminiModelsForPicker = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ListGeminiModelsResult> => {
    const apiKey = await resolveGeminiApiKey(context.supabase);
    if (!apiKey) {
      return { models: [], error: "Kein Gemini API-Schlüssel hinterlegt (Einstellungen)" };
    }
    try {
      const models = await listGeminiModels(apiKey);
      return { models, error: null };
    } catch (e) {
      return { models: [], error: e instanceof Error ? e.message : String(e) };
    }
  });

export type DefaultModels = {
  defaultClaudeModel: string | null;
  defaultGeminiModel: string | null;
};

/** Settings-level default model for each provider — the fallback used
 * whenever a client has no per-provider override of its own (Claude has a
 * per-client override already; Gemini has none, so this is its only
 * choice). */
export const getDefaultModelSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<DefaultModels> => {
    const { data } = await getDefaultModels(context.supabase);
    return {
      defaultClaudeModel: data?.default_claude_model ?? null,
      defaultGeminiModel: data?.default_gemini_model ?? null,
    };
  });

export const saveDefaultModelSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        defaultClaudeModel: z.string().nullable(),
        defaultGeminiModel: z.string().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await upsertDefaultModels(supabase, {
      defaultClaudeModel: data.defaultClaudeModel,
      defaultGeminiModel: data.defaultGeminiModel,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "default_models_updated",
      detail: data,
    });
    return { ok: true };
  });
