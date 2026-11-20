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

/** Removes local contacts that no longer exist in Lexware, so the mirror
 * stays a live 1:1 copy instead of only ever growing. `keepIds` is the
 * full, just-fetched vendor-contact id list for this client; everything
 * else on our side for this client is gone from Lexware and gets deleted
 * too (an empty `keepIds` — Lexware genuinely has none — wipes all of
 * them, by design). Safe: contacts.id cascades only into the AI-learning
 * cache (contact_aliases, contact_enrichment_suggestions, booking_patterns),
 * never into run_items/audit, which store contact_id as a plain snapshot
 * column — so deleting a removed vendor never touches booking history. */
export async function deleteContactsNotIn(supabase: DB, clientId: string, keepIds: string[]) {
  const { data: existing, error: fetchError } = await supabase
    .from("contacts")
    .select("id")
    .eq("client_id", clientId);
  if (fetchError) return { error: fetchError, deletedIds: [] as string[] };

  const keep = new Set(keepIds);
  const toDelete = (existing ?? []).map((r) => r.id).filter((id) => !keep.has(id));
  if (toDelete.length === 0) return { error: null, deletedIds: [] as string[] };

  const { error } = await supabase
    .from("contacts")
    .delete()
    .eq("client_id", clientId)
    .in("id", toDelete);
  return { error, deletedIds: toDelete };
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
