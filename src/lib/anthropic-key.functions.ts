import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import {
  getAnthropicKeyRow,
  updateAnthropicKeyVerification,
  upsertAnthropicKey,
} from "./data/admin";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto.server";
import { listAvailableModels, resolveAnthropicApiKey } from "./anthropic.server";

export type AnthropicKeyStatus = {
  maskedKey: string | null;
  lastVerifiedAt: string | null;
  lastVerifyStatus: string | null;
  lastVerifyError: string | null;
  /** True if a key is configured via the ANTHROPIC_API_KEY env var and
   * nothing is stored here yet — the pipeline still works, Settings just
   * has nothing of its own to show or let you quick-swap. */
  envFallbackOnly: boolean;
};

export const getAnthropicKeyStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AnthropicKeyStatus> => {
    const { data: row } = await getAnthropicKeyRow(context.supabase);
    if (!row?.anthropic_api_key_encrypted) {
      return {
        maskedKey: null,
        lastVerifiedAt: null,
        lastVerifyStatus: null,
        lastVerifyError: null,
        envFallbackOnly: Boolean(process.env["ANTHROPIC_API_KEY"]),
      };
    }
    let masked = "••••••••";
    try {
      masked = maskSecret(await decryptSecret(row.anthropic_api_key_encrypted));
    } catch {
      // Keep the generic mask — the key still exists, just can't be read
      // back right now (e.g. CREDENTIAL_ENCRYPTION_KEY rotated).
    }
    return {
      maskedKey: masked,
      lastVerifiedAt: row.anthropic_key_last_verified_at,
      lastVerifyStatus: row.anthropic_key_last_verify_status,
      lastVerifyError: row.anthropic_key_last_verify_error,
      envFallbackOnly: false,
    };
  });

/** Stores a new Anthropic key (encrypted) after confirming it actually
 * works — calls the real /v1/models list, same check the model picker
 * uses, so a typo'd key is caught here rather than on the next pipeline
 * run. Overwrites whatever was stored before; the env var fallback is
 * untouched either way. */
export const saveAnthropicApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ apiKey: z.string().min(8) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    let status: "ok" | "failed" = "ok";
    let errorMessage: string | null = null;
    try {
      await listAvailableModels(data.apiKey);
    } catch (error) {
      status = "failed";
      errorMessage = error instanceof Error ? error.message : "Unbekannter Fehler";
    }
    if (status === "failed") throw new Error(`Schlüssel ungültig: ${errorMessage}`);

    const encrypted = await encryptSecret(data.apiKey);
    const { error } = await upsertAnthropicKey(supabase, {
      encryptedKey: encrypted,
      lastVerifiedAt: new Date().toISOString(),
      lastVerifyStatus: "ok",
      lastVerifyError: null,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "anthropic_key_rotated",
      detail: null,
    });
    return { ok: true };
  });

export type AnthropicKeyTestResult = {
  ok: boolean;
  error: string | null;
  modelCount: number | null;
  testedAt: string;
};

/** "Jetzt testen" — a real, on-demand call to Anthropic's live /v1/models
 * right now, not a cached/save-time status. Works whichever way the key is
 * actually configured (Settings-stored or ANTHROPIC_API_KEY env var), so
 * an env-only setup gets a real status too instead of never being checked.
 * Never touches the stored key itself — only the verify fields — so a
 * failed test can't accidentally look like "no key configured". */
export const testAnthropicKeyNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AnthropicKeyTestResult> => {
    const { supabase } = context;
    const testedAt = new Date().toISOString();
    const apiKey = await resolveAnthropicApiKey(supabase);
    if (!apiKey) {
      return {
        ok: false,
        error: "Kein Schlüssel hinterlegt (weder Settings noch Umgebungsvariable)",
        modelCount: null,
        testedAt,
      };
    }
    let status: "ok" | "failed" = "ok";
    let errorMessage: string | null = null;
    let modelCount: number | null = null;
    try {
      const models = await listAvailableModels(apiKey);
      modelCount = models.length;
    } catch (error) {
      status = "failed";
      errorMessage = error instanceof Error ? error.message : "Unbekannter Fehler";
    }
    await updateAnthropicKeyVerification(supabase, {
      lastVerifiedAt: testedAt,
      lastVerifyStatus: status,
      lastVerifyError: errorMessage,
    });
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "anthropic_key_tested",
      detail: { status },
    });
    return { ok: status === "ok", error: errorMessage, modelCount, testedAt };
  });
