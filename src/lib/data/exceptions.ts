// Data-access layer for `exceptions`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type ExceptionType = Database["public"]["Enums"]["exception_type"];

export async function listExceptions(
  supabase: DB,
  filters: {
    clientId?: string | undefined;
    type?: string | undefined;
    order: "oldest" | "newest";
    includeResolved: boolean;
  },
) {
  let query = supabase
    .from("exceptions")
    .select("*")
    .order("created_at", { ascending: filters.order === "oldest" })
    .limit(500);
  if (!filters.includeResolved) query = query.is("resolved_at", null);
  if (filters.clientId) query = query.eq("client_id", filters.clientId);
  if (filters.type) query = query.eq("type", filters.type as ExceptionType);
  return query;
}

export async function getExceptionById(supabase: DB, id: string) {
  return supabase.from("exceptions").select("*").eq("id", id).maybeSingle();
}

export async function getExceptionSummaryById(supabase: DB, id: string) {
  return supabase.from("exceptions").select("id, client_id, type").eq("id", id).maybeSingle();
}

export async function markExceptionResolvedById(supabase: DB, id: string) {
  return supabase.from("exceptions").update({ resolved_at: new Date().toISOString() }).eq("id", id);
}

export async function resolveExceptionWithNote(supabase: DB, id: string, note: string | null) {
  return supabase
    .from("exceptions")
    .update({ resolved_at: new Date().toISOString(), resolved_by_note: note })
    .eq("id", id);
}

/** Resolves the open `missing_vat_id` exception pointing at a given pending contact. */
export async function resolveMissingVatExceptionsByReference(supabase: DB, referenceId: string) {
  return supabase
    .from("exceptions")
    .update({ resolved_at: new Date().toISOString() })
    .eq("type", "missing_vat_id")
    .eq("reference_id", referenceId)
    .is("resolved_at", null);
}

/** Resolves any open exception pointing at a given run item (used on rebook). */
export async function resolveExceptionsByReferenceId(supabase: DB, referenceId: string) {
  return supabase
    .from("exceptions")
    .update({ resolved_at: new Date().toISOString() })
    .eq("reference_id", referenceId)
    .is("resolved_at", null);
}

export async function countOpenExceptionsWithClientIds(supabase: DB) {
  return supabase
    .from("exceptions")
    .select("id, client_id, created_at", { count: "exact" })
    .is("resolved_at", null);
}

/** Used by the clients list to compute open-exception counts per client. */
export async function listOpenExceptionClientIds(supabase: DB) {
  return supabase.from("exceptions").select("client_id").is("resolved_at", null);
}
