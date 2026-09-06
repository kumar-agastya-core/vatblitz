// Data-access layer for `posting_categories`, `business_type_templates`
// and the category-related bits of `client_profiles`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
type PostingCategoryUpsert = Database["public"]["Tables"]["posting_categories"]["Insert"];

// ---- posting_categories --------------------------------------------------

export async function listPostingCategories(supabase: DB) {
  return supabase.from("posting_categories").select("*").order("group_name").order("name");
}

export async function upsertPostingCategories(supabase: DB, rows: PostingCategoryUpsert[]) {
  return supabase.from("posting_categories").upsert(rows);
}

export async function getPostingCategoryById(supabase: DB, id: string) {
  return supabase.from("posting_categories").select("id, name").eq("id", id).maybeSingle();
}

/** Resolves a category by its (case-insensitive) name — used to repair a
 * stale, cached category UUID that Lexware rejects with
 * `referenced_category_does_not_exist`. */
export async function getPostingCategoryByName(supabase: DB, name: string) {
  return supabase
    .from("posting_categories")
    .select("id, name")
    .ilike("name", name)
    .limit(1)
    .maybeSingle();
}

// ---- client_profiles (category bits) -------------------------------------

/** enabled_category_ids for every client profile, used to compute "used by" counts. */
export async function listAllEnabledCategoryIds(supabase: DB) {
  return supabase.from("client_profiles").select("enabled_category_ids");
}

export async function getEnabledCategoryIds(supabase: DB, clientId: string) {
  return supabase
    .from("client_profiles")
    .select("enabled_category_ids")
    .eq("client_id", clientId)
    .maybeSingle();
}

export async function upsertClientProfileCategories(
  supabase: DB,
  clientId: string,
  categoryIds: string[],
) {
  return supabase.from("client_profiles").upsert(
    {
      client_id: clientId,
      enabled_category_ids: categoryIds,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "client_id" },
  );
}

// ---- business_type_templates ----------------------------------------------

export async function listBusinessTypeTemplates(supabase: DB) {
  return supabase.from("business_type_templates").select("*").order("label");
}

export async function updateBusinessTypeTemplate(
  supabase: DB,
  businessType: string,
  categoryIds: string[],
) {
  return supabase
    .from("business_type_templates")
    .update({ category_ids: categoryIds })
    .eq("business_type", businessType);
}

export async function getBusinessTypeTemplateCategoryIds(supabase: DB, businessType: string) {
  return supabase
    .from("business_type_templates")
    .select("category_ids")
    .eq("business_type", businessType)
    .maybeSingle();
}
