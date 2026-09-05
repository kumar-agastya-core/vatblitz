// Data-access layer for `ai_model_pricing` — admin-entered $/million-token
// rates per Claude model, used to compute real cost instead of a fake flat
// per-tier constant. Not seeded with guessed numbers; empty until an admin
// fills them in from Anthropic's own pricing page.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type PricingUpsert = Database["public"]["Tables"]["ai_model_pricing"]["Insert"];

export async function listModelPricing(supabase: DB) {
  return supabase.from("ai_model_pricing").select("*").order("model");
}

export async function upsertModelPricing(supabase: DB, row: PricingUpsert) {
  return supabase
    .from("ai_model_pricing")
    .upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "model" });
}

export async function deleteModelPricing(supabase: DB, model: string) {
  return supabase.from("ai_model_pricing").delete().eq("model", model);
}
