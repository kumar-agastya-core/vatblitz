// Data-access layer for `client_notes`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type ClientNoteInsert = Database["public"]["Tables"]["client_notes"]["Insert"];

export async function listClientNotes(supabase: DB, clientId: string) {
  return supabase
    .from("client_notes")
    .select("*")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false });
}

export async function insertClientNote(supabase: DB, row: ClientNoteInsert) {
  return supabase.from("client_notes").insert(row);
}
