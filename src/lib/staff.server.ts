// Server-only: staff role lookups.
//
// This is groundwork, not enforcement yet — no server function calls
// `requireOwner` and no RLS policy checks role/assignment. Once client-to-
// staff assignment exists, RLS on `clients` / `client_lexware_credentials` /
// `contacts` gets scoped through this, and owner-only actions (e.g. deleting
// a client, editing system-wide config) start calling `requireOwner`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { getStaffRoleRow } from "./data/staff";

export type StaffRole = Database["public"]["Enums"]["staff_role"];

export async function getStaffRole(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<StaffRole | null> {
  const { data, error } = await getStaffRoleRow(supabase, userId);
  if (error || !data) return null;
  return data.role;
}

export async function requireOwner(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<void> {
  const role = await getStaffRole(supabase, userId);
  if (role !== "owner") throw new Error("Nur Owner können diese Aktion ausführen");
}
