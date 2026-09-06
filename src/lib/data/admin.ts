// Data-access layer for `admin_preferences`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export async function getAdminPreferencesRow(supabase: DB) {
  return supabase.from("admin_preferences").select("*").eq("singleton", true).maybeSingle();
}

export async function upsertAdminPreferences(
  supabase: DB,
  patch: { notifyOnExceptions: boolean; exceptionAgeThresholdDays: number },
) {
  return supabase.from("admin_preferences").upsert(
    {
      singleton: true,
      notify_on_exceptions: patch.notifyOnExceptions,
      exception_age_threshold_days: patch.exceptionAgeThresholdDays,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "singleton" },
  );
}

/** Just the encrypted Anthropic key + its verify status — used wherever the
 * pipeline or the model picker need to decrypt and call out to Claude. */
export async function getAnthropicKeyRow(supabase: DB) {
  return supabase
    .from("admin_preferences")
    .select(
      "anthropic_api_key_encrypted, anthropic_key_last_verified_at, anthropic_key_last_verify_status, anthropic_key_last_verify_error",
    )
    .eq("singleton", true)
    .maybeSingle();
}

export async function upsertAnthropicKey(
  supabase: DB,
  patch: {
    encryptedKey: string;
    lastVerifiedAt: string;
    lastVerifyStatus: "ok" | "failed";
    lastVerifyError: string | null;
  },
) {
  return supabase.from("admin_preferences").upsert(
    {
      singleton: true,
      anthropic_api_key_encrypted: patch.encryptedKey,
      anthropic_key_last_verified_at: patch.lastVerifiedAt,
      anthropic_key_last_verify_status: patch.lastVerifyStatus,
      anthropic_key_last_verify_error: patch.lastVerifyError,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "singleton" },
  );
}

/** Updates only the verify fields — used by the "test now" button, which
 * must never touch anthropic_api_key_encrypted itself: sometimes there's
 * nothing stored there at all (env-var-only setup) and a live test must
 * still be able to record its result without silently creating a stored
 * key where none exists. */
export async function updateAnthropicKeyVerification(
  supabase: DB,
  patch: {
    lastVerifiedAt: string;
    lastVerifyStatus: "ok" | "failed";
    lastVerifyError: string | null;
  },
) {
  return supabase.from("admin_preferences").upsert(
    {
      singleton: true,
      anthropic_key_last_verified_at: patch.lastVerifiedAt,
      anthropic_key_last_verify_status: patch.lastVerifyStatus,
      anthropic_key_last_verify_error: patch.lastVerifyError,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "singleton" },
  );
}

/** Settings-level default model choice for both providers — the fallback
 * everyone uses unless a client has its own claude_model override (Gemini
 * has no per-client override, so this is its only choice). */
export async function getDefaultModels(supabase: DB) {
  return supabase
    .from("admin_preferences")
    .select("default_claude_model, default_gemini_model")
    .eq("singleton", true)
    .maybeSingle();
}

export async function upsertDefaultModels(
  supabase: DB,
  patch: { defaultClaudeModel: string | null; defaultGeminiModel: string | null },
) {
  return supabase.from("admin_preferences").upsert(
    {
      singleton: true,
      default_claude_model: patch.defaultClaudeModel,
      default_gemini_model: patch.defaultGeminiModel,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "singleton" },
  );
}

export async function getPricingRefreshStatus(supabase: DB) {
  return supabase
    .from("admin_preferences")
    .select("pricing_last_refreshed_at, pricing_last_refresh_status, pricing_last_refresh_summary")
    .eq("singleton", true)
    .maybeSingle();
}

export async function updatePricingRefreshStatus(
  supabase: DB,
  patch: { refreshedAt: string; status: "ok" | "partial" | "failed"; summary: string },
) {
  return supabase.from("admin_preferences").upsert(
    {
      singleton: true,
      pricing_last_refreshed_at: patch.refreshedAt,
      pricing_last_refresh_status: patch.status,
      pricing_last_refresh_summary: patch.summary,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "singleton" },
  );
}

/** Same pattern as the Anthropic key, for Gemini Flash (Stage 2 extraction —
 * see gemini.server.ts). */
export async function getGeminiKeyRow(supabase: DB) {
  return supabase
    .from("admin_preferences")
    .select(
      "gemini_api_key_encrypted, gemini_key_last_verified_at, gemini_key_last_verify_status, gemini_key_last_verify_error",
    )
    .eq("singleton", true)
    .maybeSingle();
}

/** Same as updateAnthropicKeyVerification, for Gemini. */
export async function updateGeminiKeyVerification(
  supabase: DB,
  patch: {
    lastVerifiedAt: string;
    lastVerifyStatus: "ok" | "failed";
    lastVerifyError: string | null;
  },
) {
  return supabase.from("admin_preferences").upsert(
    {
      singleton: true,
      gemini_key_last_verified_at: patch.lastVerifiedAt,
      gemini_key_last_verify_status: patch.lastVerifyStatus,
      gemini_key_last_verify_error: patch.lastVerifyError,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "singleton" },
  );
}

export async function upsertGeminiKey(
  supabase: DB,
  patch: {
    encryptedKey: string;
    lastVerifiedAt: string;
    lastVerifyStatus: "ok" | "failed";
    lastVerifyError: string | null;
  },
) {
  return supabase.from("admin_preferences").upsert(
    {
      singleton: true,
      gemini_api_key_encrypted: patch.encryptedKey,
      gemini_key_last_verified_at: patch.lastVerifiedAt,
      gemini_key_last_verify_status: patch.lastVerifyStatus,
      gemini_key_last_verify_error: patch.lastVerifyError,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "singleton" },
  );
}
