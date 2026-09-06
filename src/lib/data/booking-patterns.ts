// Data-access layer for `booking_patterns` — the category-learning tier
// cache (§3 Stage 4, §5.2).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export async function listPatternsForContact(supabase: DB, clientId: string, contactId: string) {
  return supabase
    .from("booking_patterns")
    .select("*")
    .eq("client_id", clientId)
    .eq("contact_id", contactId);
}

/** Upserts a pattern after a Claude answer or a human decision — running
 * mean/variance for amount_typical/amount_cv (§5.2), hit_count += 1 on a
 * reused pattern or =1 on a brand-new one. */
export async function upsertPattern(
  supabase: DB,
  row: {
    clientId: string;
    contactId: string;
    billKind: string;
    vatTreatment: string;
    categoryId: string;
    categoryGroup: string | null;
    descriptionTerms: string | null;
    amount: number | null;
    source: "ai" | "human" | "lexware_history" | "human_correction";
    flags: string[];
  },
) {
  const { data: existing } = await supabase
    .from("booking_patterns")
    .select("*")
    .eq("client_id", row.clientId)
    .eq("contact_id", row.contactId)
    .eq("bill_kind", row.billKind)
    .eq("vat_treatment", row.vatTreatment)
    .eq("category_id", row.categoryId)
    .maybeSingle();

  const mergedFlags = Array.from(new Set([...(existing?.flags_seen ?? []), ...row.flags]));

  let amountTypical = row.amount;
  let amountCv = 0;
  if (existing && existing.amount_typical != null && row.amount != null) {
    // Incremental mean/variance (Welford-ish, good enough at this scale):
    // blend the new observation in proportion to hit_count so one outlier
    // doesn't swing a long-established average.
    const n = existing.hit_count + 1;
    const prevMean = existing.amount_typical;
    const newMean = prevMean + (row.amount - prevMean) / n;
    const prevVar = (existing.amount_cv ?? 0) * prevMean;
    const newVar = prevVar + (row.amount - prevMean) * (row.amount - newMean);
    amountTypical = Math.round(newMean * 100) / 100;
    amountCv = newMean > 0 ? Math.min(1, Math.abs(newVar / n) / newMean) : 0;
  } else if (existing) {
    amountTypical = existing.amount_typical;
    amountCv = existing.amount_cv ?? 0;
  }

  return supabase.from("booking_patterns").upsert(
    {
      client_id: row.clientId,
      contact_id: row.contactId,
      bill_kind: row.billKind,
      vat_treatment: row.vatTreatment,
      category_id: row.categoryId,
      category_group: row.categoryGroup,
      description_terms: row.descriptionTerms,
      amount_typical: amountTypical,
      amount_cv: amountCv,
      hit_count: (existing?.hit_count ?? 0) + 1,
      conflict_count: existing?.conflict_count ?? 0,
      source: row.source,
      flags_seen: mergedFlags,
      last_used_at: new Date().toISOString(),
    },
    { onConflict: "client_id,contact_id,bill_kind,vat_treatment,category_id" },
  );
}

/** Correction sync (§5.3): the pattern that produced a since-corrected
 * booking is no longer trustworthy — bump conflict_count so it stops
 * qualifying for Tier A (hit_count≥3 AND conflict_count==0). */
export async function recordPatternConflict(
  supabase: DB,
  clientId: string,
  contactId: string,
  categoryId: string,
) {
  const { data: rows } = await supabase
    .from("booking_patterns")
    .select("id, conflict_count")
    .eq("client_id", clientId)
    .eq("contact_id", contactId)
    .eq("category_id", categoryId);
  for (const row of rows ?? []) {
    await supabase
      .from("booking_patterns")
      .update({ conflict_count: row.conflict_count + 1 })
      .eq("id", row.id);
  }
}

export async function insertHistoryPattern(
  supabase: DB,
  row: {
    clientId: string;
    contactId: string;
    categoryId: string;
    categoryGroup: string | null;
    hitCount: number;
  },
) {
  return supabase.from("booking_patterns").upsert(
    {
      client_id: row.clientId,
      contact_id: row.contactId,
      bill_kind: "_history",
      vat_treatment: "std_19",
      category_id: row.categoryId,
      category_group: row.categoryGroup,
      hit_count: row.hitCount,
      conflict_count: 0,
      source: "lexware_history",
      flags_seen: [],
    },
    { onConflict: "client_id,contact_id,bill_kind,vat_treatment,category_id" },
  );
}
