// Data-access layer for `billing_profile` and `invoices`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type InvoiceInsert = Database["public"]["Tables"]["invoices"]["Insert"];
type BillingProfileUpsert = Database["public"]["Tables"]["billing_profile"]["Insert"];

// ---- billing_profile ---------------------------------------------------

export async function getBillingProfileRow(supabase: DB) {
  return supabase.from("billing_profile").select("*").eq("singleton", true).maybeSingle();
}

export async function upsertBillingProfile(supabase: DB, patch: BillingProfileUpsert) {
  return supabase
    .from("billing_profile")
    .upsert(
      { ...patch, singleton: true, updated_at: new Date().toISOString() },
      { onConflict: "singleton" },
    );
}

// ---- invoices ------------------------------------------------------------

export async function nextInvoiceNumber(supabase: DB) {
  return supabase.rpc("next_invoice_number");
}

export async function insertInvoice(supabase: DB, row: InvoiceInsert) {
  return supabase.from("invoices").insert(row).select().single();
}

export async function listInvoicesForClient(supabase: DB, clientId: string) {
  return supabase
    .from("invoices")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
}

export async function getInvoiceById(supabase: DB, id: string) {
  return supabase.from("invoices").select("*").eq("id", id).maybeSingle();
}

export async function markInvoiceSent(supabase: DB, id: string) {
  return supabase
    .from("invoices")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", id);
}

export async function markInvoicePaid(supabase: DB, id: string) {
  return supabase
    .from("invoices")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("id", id);
}
