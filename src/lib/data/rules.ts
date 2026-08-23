// Data-access layer for `vendor_rules`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type VendorRuleInsert = Database["public"]["Tables"]["vendor_rules"]["Insert"];
type VendorRuleUpdate = Database["public"]["Tables"]["vendor_rules"]["Update"];

export async function listVendorRules(supabase: DB, clientId?: string) {
  let query = supabase.from("vendor_rules").select("*").order("updated_at", { ascending: false });
  if (clientId) query = query.eq("client_id", clientId);
  return query;
}

export async function insertVendorRule(supabase: DB, row: VendorRuleInsert) {
  return supabase.from("vendor_rules").insert(row).select().single();
}

export async function updateVendorRule(supabase: DB, id: string, patch: VendorRuleUpdate) {
  return supabase.from("vendor_rules").update(patch).eq("id", id);
}

export async function getVendorRuleSummary(supabase: DB, id: string) {
  return supabase.from("vendor_rules").select("client_id, vendor_match").eq("id", id).maybeSingle();
}

export async function deleteVendorRule(supabase: DB, id: string) {
  return supabase.from("vendor_rules").delete().eq("id", id);
}
