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
