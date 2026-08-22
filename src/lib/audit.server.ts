// Server-only: GoBD audit trail writer.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

export async function writeAudit(
  supabase: SupabaseClient<Database>,
  entry: {
    actor: string;
    action: string;
    clientId?: string | null;
    detail?: Record<string, unknown> | null;
  },
): Promise<void> {
  const { error } = await supabase.from("audit_log").insert({
    actor: entry.actor,
    action: entry.action,
    client_id: entry.clientId ?? null,
    detail_json: (entry.detail ?? null) as Json,
  });
  if (error) console.error("audit_log insert failed", error);
}

export function actorFromClaims(claims: Record<string, unknown> | null | undefined): string {
  const email = claims?.["email"];
  return typeof email === "string" && email ? email : "admin";
}
