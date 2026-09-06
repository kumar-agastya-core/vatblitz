// Data-access layer for `lexware_contacts` — the raw, unfiltered post-run
// mirror of every Lexware contact. See contact-sync.server.ts for the sync
// that populates it.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type LexwareContactInsert = Database["public"]["Tables"]["lexware_contacts"]["Insert"];

export async function upsertLexwareContacts(supabase: DB, rows: LexwareContactInsert[]) {
  return supabase.from("lexware_contacts").upsert(rows, { onConflict: "id" });
}
