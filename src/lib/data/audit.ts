// Data-access layer for `audit_log`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export async function insertAuditLogRow(
  supabase: DB,
  entry: { actor: string; action: string; clientId: string | null; detail: Json },
) {
  return supabase.from("audit_log").insert({
    actor: entry.actor,
    action: entry.action,
    client_id: entry.clientId,
    detail_json: entry.detail,
  });
}

export async function listAuditLogRows(
  supabase: DB,
  filters: {
    from?: string | undefined;
    to?: string | undefined;
    action?: string | undefined;
    clientId?: string | undefined;
  },
) {
  let query = supabase
    .from("audit_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);
  if (filters.from) query = query.gte("created_at", filters.from);
  if (filters.to) query = query.lte("created_at", filters.to);
  if (filters.action) query = query.eq("action", filters.action);
  if (filters.clientId) query = query.eq("client_id", filters.clientId);
  return query;
}
