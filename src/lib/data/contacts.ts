// Data-access layer for `contacts` and `pending_contacts`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type ContactInsert = Database["public"]["Tables"]["contacts"]["Insert"];
type PendingContactUpdate = Database["public"]["Tables"]["pending_contacts"]["Update"];

// ---- contacts ------------------------------------------------------------

export async function listContactsForClient(supabase: DB, clientId: string) {
  return supabase.from("contacts").select("*").eq("client_id", clientId).order("name");
}

/** Bulk upsert used when importing contacts from Lexware. */
export async function upsertContacts(supabase: DB, rows: ContactInsert[]) {
  return supabase.from("contacts").upsert(rows, { onConflict: "id" });
}

/** Single-row upsert used when auto-creating a vendor contact. */
export async function upsertContact(supabase: DB, row: ContactInsert) {
  return supabase.from("contacts").upsert(row, { onConflict: "id" });
}

// ---- pending_contacts ------------------------------------------------

export async function listWaitingPendingContacts(supabase: DB, clientId: string) {
  return supabase
    .from("pending_contacts")
    .select("*")
    .eq("client_id", clientId)
    .eq("status", "waiting")
    .order("first_seen_at", { ascending: false });
}

export async function getPendingContactById(supabase: DB, id: string) {
  return supabase.from("pending_contacts").select("*").eq("id", id).maybeSingle();
}

export async function resolvePendingContactRow(
  supabase: DB,
  id: string,
  patch: PendingContactUpdate,
) {
  return supabase.from("pending_contacts").update(patch).eq("id", id);
}

export async function getPendingContactsByIds(supabase: DB, ids: string[]) {
  return supabase.from("pending_contacts").select("*").in("id", ids);
}
