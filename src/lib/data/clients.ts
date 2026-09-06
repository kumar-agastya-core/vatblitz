// Data-access layer for the `clients`, `client_lexware_credentials` and
// `client_profiles` tables. No business logic, no HTTP/zod concerns —
// just named wrappers around the raw Supabase queries.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Client } from "@/lib/types";

type DB = SupabaseClient<Database>;
type ClientInsert = Database["public"]["Tables"]["clients"]["Insert"];
type ClientUpdate = Database["public"]["Tables"]["clients"]["Update"];
type ClientCredentialInsert = Database["public"]["Tables"]["client_lexware_credentials"]["Insert"];
type ClientCredentialUpdate = Database["public"]["Tables"]["client_lexware_credentials"]["Update"];
type ClientProfileInsert = Database["public"]["Tables"]["client_profiles"]["Insert"];

// ---- clients ---------------------------------------------------------

// NOTE: does not yet filter out archived clients (`.is("archived_at", null)`)
// — the archived_at column is added by this same migration, and filtering
// on a column that doesn't exist yet errors PostgREST's query entirely,
// silently breaking this list with no error surfaced anywhere (confirmed
// live before merging). Add that filter in a follow-up once the migration
// is confirmed published, not bundled into the same window as the column
// being created.
/** §2.5 Scheduling: clients whose automation is due — active, not
 * manual-only, and next_run_at has passed (or was never set, so a newly
 * scheduled client runs on the very next cron tick instead of waiting a
 * full cycle). The "not already running" half of the guard is applied by
 * the caller (a separate pipeline_runs query), since Supabase's query
 * builder can't express a clean NOT EXISTS subquery here. */
export async function listDueClients(supabase: DB, nowIso: string) {
  return supabase
    .from("clients")
    .select("id, name, automation_schedule, next_run_at, timezone")
    .eq("status", "active")
    .neq("automation_schedule", "manual_only")
    .or(`next_run_at.is.null,next_run_at.lte.${nowIso}`);
}

export async function updateClientNextRunAt(supabase: DB, id: string, nextRunAt: string) {
  return supabase.from("clients").update({ next_run_at: nextRunAt }).eq("id", id);
}

export async function listClientRows(supabase: DB) {
  return supabase.from("clients").select("*").order("name");
}

export async function getClientById(supabase: DB, id: string) {
  return supabase.from("clients").select("*").eq("id", id).maybeSingle();
}

export async function insertClient(supabase: DB, row: ClientInsert) {
  return supabase.from("clients").insert(row).select().single();
}

export async function updateClient(supabase: DB, id: string, patch: ClientUpdate) {
  return supabase.from("clients").update(patch).eq("id", id);
}

export async function updateClientStatus(supabase: DB, id: string, status: Client["status"]) {
  return supabase.from("clients").update({ status }).eq("id", id);
}

export async function updateClientZuPruefenCategory(
  supabase: DB,
  id: string,
  zuPruefenCategoryId: string,
) {
  return supabase
    .from("clients")
    .update({ zu_pruefen_category_id: zuPruefenCategoryId })
    .eq("id", id);
}

/** Every client with a zu_pruefen_category_id on file — used by
 * syncCategories to detect one that's gone stale (points at a category
 * UUID Lexware no longer recognizes, e.g. it was deleted/recreated there
 * after the credential was first saved) and re-resolve it, instead of
 * leaving every fallback booking to 406 forever with nothing to notice. */
export async function listClientsWithZuPruefenCategory(supabase: DB) {
  return supabase
    .from("clients")
    .select("id, zu_pruefen_category_id")
    .not("zu_pruefen_category_id", "is", null);
}

export async function getClientNameById(supabase: DB, id: string) {
  return supabase.from("clients").select("name").eq("id", id).maybeSingle();
}

/** Soft delete — the default "delete" action from the UI. Reversible by an
 * operator with direct DB access; there is no UI to un-archive yet. */
export async function archiveClient(supabase: DB, id: string) {
  return supabase.from("clients").update({ archived_at: new Date().toISOString() }).eq("id", id);
}

/** Real, irreversible delete — owner-only, a separate and rarer action from
 * archiving. Cascades to every table with a client_id foreign key. */
export async function purgeClientRow(supabase: DB, id: string) {
  return supabase.from("clients").delete().eq("id", id);
}

/** Used by analytics: id, name, monthly_fee for every client. */
export async function listClientsIdNameFee(supabase: DB) {
  return supabase.from("clients").select("id, name, monthly_fee");
}

/** Used by audit log, rules, runs, run items and exceptions listings. */
export async function listClientsIdName(supabase: DB) {
  return supabase.from("clients").select("id, name");
}

/** Used by the credentials list (ordered by name). */
export async function listClientsIdNameStatusOrdered(supabase: DB) {
  return supabase.from("clients").select("id, name, status").order("name");
}

/** Used by the dashboard (no ordering). */
export async function listClientsIdNameStatus(supabase: DB) {
  return supabase.from("clients").select("id, name, status");
}

export async function getClientIdNameStatusById(supabase: DB, id: string) {
  return supabase.from("clients").select("id, name, status").eq("id", id).maybeSingle();
}

// ---- client_lexware_credentials ---------------------------------------

export async function insertClientCredential(supabase: DB, row: ClientCredentialInsert) {
  return supabase.from("client_lexware_credentials").insert(row);
}

export async function getClientDetailCredential(supabase: DB, clientId: string) {
  return supabase
    .from("client_lexware_credentials")
    .select(
      "id, lexware_api_key_encrypted, last_verified_at, last_verify_status, last_verify_error",
    )
    .eq("client_id", clientId)
    .maybeSingle();
}

/** Just the encrypted key, used wherever we need to call out to Lexware. */
export async function getCredentialApiKeyEncrypted(supabase: DB, clientId: string) {
  return supabase
    .from("client_lexware_credentials")
    .select("lexware_api_key_encrypted")
    .eq("client_id", clientId)
    .maybeSingle();
}

export async function listAllCredentials(supabase: DB) {
  return supabase.from("client_lexware_credentials").select("*");
}

export async function getFullCredentialForClient(supabase: DB, clientId: string) {
  return supabase
    .from("client_lexware_credentials")
    .select("*")
    .eq("client_id", clientId)
    .maybeSingle();
}

export async function updateCredentialVerification(
  supabase: DB,
  clientId: string,
  patch: ClientCredentialUpdate,
) {
  return supabase.from("client_lexware_credentials").update(patch).eq("client_id", clientId);
}

export async function upsertCredential(supabase: DB, row: ClientCredentialInsert) {
  return supabase.from("client_lexware_credentials").upsert(row, { onConflict: "client_id" });
}

/** Used by category sync: all creds, or scoped to one client. */
export async function listCredentialsForSync(supabase: DB, clientId?: string) {
  let query = supabase
    .from("client_lexware_credentials")
    .select("client_id, lexware_api_key_encrypted, last_verify_status");
  if (clientId) query = query.eq("client_id", clientId);
  return query;
}

/** client_id -> last_verify_status, for every client. */
export async function listCredentialStatuses(supabase: DB) {
  return supabase.from("client_lexware_credentials").select("client_id, last_verify_status");
}

// ---- client_profiles ---------------------------------------------------

export async function insertClientProfile(supabase: DB, row: ClientProfileInsert) {
  return supabase.from("client_profiles").insert(row);
}

export async function getClientProfile(supabase: DB, clientId: string) {
  return supabase.from("client_profiles").select("*").eq("client_id", clientId).maybeSingle();
}
