import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getGeminiKeyRow, upsertGeminiKey } from "./data/admin";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto.server";
import { listGeminiModels } from "./gemini.server";

export type GeminiKeyStatus = {
  maskedKey: string | null;
  lastVerifiedAt: string | null;
  lastVerifyStatus: string | null;
  lastVerifyError: string | null;
  /** True if GEMINI_API_KEY is set via env and nothing is stored here yet —
   * extraction still works, Settings just has nothing of its own to show. */
  envFallbackOnly: boolean;
};

export const getGeminiKeyStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GeminiKeyStatus> => {
    const { data: row } = await getGeminiKeyRow(context.supabase);
    if (!row?.gemini_api_key_encrypted) {
      return {
        maskedKey: null,
        lastVerifiedAt: null,
        lastVerifyStatus: null,
        lastVerifyError: null,
        envFallbackOnly: Boolean(process.env["GEMINI_API_KEY"]),
      };
    }
    let masked = "••••••••";
    try {
      masked = maskSecret(await decryptSecret(row.gemini_api_key_encrypted));
    } catch {
      // Key exists but can't be read back right now — keep the generic mask.
    }
    return {
      maskedKey: masked,
      lastVerifiedAt: row.gemini_key_last_verified_at,
      lastVerifyStatus: row.gemini_key_last_verify_status,
      lastVerifyError: row.gemini_key_last_verify_error,
      envFallbackOnly: false,
    };
  });

/** Stores a new Gemini key (encrypted) after confirming it actually works —
 * calls the real /v1beta/models list first, same verify-before-save pattern
 * as the Anthropic key. */
export const saveGeminiApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ apiKey: z.string().min(8) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    let status: "ok" | "failed" = "ok";
    let errorMessage: string | null = null;
    try {
      await listGeminiModels(data.apiKey);
    } catch (error) {
      status = "failed";
      errorMessage = error instanceof Error ? error.message : "Unbekannter Fehler";
    }
    if (status === "failed") throw new Error(`Schlüssel ungültig: ${errorMessage}`);

    const encrypted = await encryptSecret(data.apiKey);
    const { error } = await upsertGeminiKey(supabase, {
      encryptedKey: encrypted,
      lastVerifiedAt: new Date().toISOString(),
      lastVerifyStatus: "ok",
      lastVerifyError: null,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "gemini_key_rotated",
      detail: null,
    });
    return { ok: true };
  });
