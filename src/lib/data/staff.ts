// Data-access layer for `staff_roles`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export async function getStaffRoleRow(supabase: DB, userId: string) {
  return supabase.from("staff_roles").select("role").eq("user_id", userId).maybeSingle();
}

export async function listStaffRoster(supabase: DB) {
  return supabase.from("staff_roles").select("user_id, role, created_at").order("created_at");
}

export async function insertStaffRole(
  supabase: DB,
  row: { user_id: string; role: Database["public"]["Enums"]["staff_role"] },
) {
  return supabase.from("staff_roles").insert(row);
}
