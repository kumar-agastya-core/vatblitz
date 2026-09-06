import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getGeminiKeyRow, updateGeminiKeyVerification, upsertGeminiKey } from "./data/admin";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto.server";
import { listGeminiModels, resolveGeminiApiKey } from "./gemini.server";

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
  .inputValidator((input: unknown) =>
    z
      .object({ apiKey: z.string().transform((v) => v.trim()).pipe(z.string().min(8)) })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean; error: string | null }> => {
    const { supabase } = context;
    const apiKey = data.apiKey.trim();
    try {
      await listGeminiModels(apiKey);
    } catch (error) {
      const raw = error instanceof Error ? error.message : "Unbekannter Fehler";
      const message = /API key not valid|API_KEY_INVALID|\b400\b/.test(raw)
        ? "Google hat den Schlüssel abgelehnt. Bitte im Google AI Studio auf „Copy key“ klicken (die im Dialog angezeigte Zeichenfolge ist gekürzt) und den vollständigen Schlüssel ohne Leerzeichen einfügen. Beide Formate („AIza…“ und „AQ.…“) werden unterstützt; im zugehörigen Google-Projekt muss die Generative Language API aktiviert sein."
        : /\b403\b|PERMISSION_DENIED|SERVICE_DISABLED/.test(raw)
          ? "Google verweigert den Zugriff: Die Generative Language API ist im Projekt des Schlüssels nicht aktiviert oder der Schlüssel ist eingeschränkt (API-/Referrer-Beschränkungen)."
          : raw;
      // Returned, not thrown: an invalid key is normal user input, and a
      // thrown server-function error blanks the Settings page.
      return { ok: false, error: message };
    }

    const encrypted = await encryptSecret(apiKey);
    const { error } = await upsertGeminiKey(supabase, {
      encryptedKey: encrypted,
      lastVerifiedAt: new Date().toISOString(),
      lastVerifyStatus: "ok",
      lastVerifyError: null,
    });
    if (error) return { ok: false, error: error.message };
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "gemini_key_rotated",
      detail: null,
    });
    return { ok: true, error: null };
  });

export type GeminiKeyTestResult = {
  ok: boolean;
  error: string | null;
  modelCount: number | null;
  testedAt: string;
};

/** "Jetzt testen" — a real, on-demand call to Gemini's live /v1beta/models
 * right now. Same reasoning as testAnthropicKeyNow: works for either
 * storage path, never touches the stored key itself. */
export const testGeminiKeyNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GeminiKeyTestResult> => {
    const { supabase } = context;
    const testedAt = new Date().toISOString();
    const apiKey = await resolveGeminiApiKey(supabase);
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
      const models = await listGeminiModels(apiKey);
      modelCount = models.length;
    } catch (error) {
      status = "failed";
      errorMessage = error instanceof Error ? error.message : "Unbekannter Fehler";
    }
    await updateGeminiKeyVerification(supabase, {
      lastVerifiedAt: testedAt,
      lastVerifyStatus: status,
      lastVerifyError: errorMessage,
    });
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "gemini_key_tested",
      detail: { status },
    });
    return { ok: status === "ok", error: errorMessage, modelCount, testedAt };
  });
