// Data-access layer for `contact_aliases`, `contact_creation_requests`,
// `contact_enrichment_suggestions` — the identity-learning tables from
// VatBlitz_Target_Solution.md §6.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

// ---- contact_aliases -------------------------------------------------

export async function listContactAliasesForClient(supabase: DB, clientId: string) {
  return supabase.from("contact_aliases").select("*").eq("client_id", clientId);
}

export async function insertContactAlias(
  supabase: DB,
  row: { clientId: string; contactId: string; aliasNorm: string; source: "ai" | "human" },
) {
  return supabase.from("contact_aliases").upsert(
    {
      client_id: row.clientId,
      contact_id: row.contactId,
      alias_norm: row.aliasNorm,
      source: row.source,
    },
    { onConflict: "client_id,alias_norm" },
  );
}

export async function deleteContactAlias(supabase: DB, clientId: string, aliasNorm: string) {
  return supabase
    .from("contact_aliases")
    .delete()
    .eq("client_id", clientId)
    .eq("alias_norm", aliasNorm);
}

// ---- contact_creation_requests -----------------------------------------

export async function findPendingCreationRequestByDedupeKey(
  supabase: DB,
  clientId: string,
  dedupeKey: string,
) {
  return supabase
    .from("contact_creation_requests")
    .select("*")
    .eq("client_id", clientId)
    .eq("dedupe_key", dedupeKey)
    .eq("status", "pending")
    .maybeSingle();
}

export async function insertCreationRequest(
  supabase: DB,
  row: {
    clientId: string;
    proposedProfile: Json;
    dedupeKey: string;
    voucherIds: string[];
    extractionIds: string[];
    validation: Json;
  },
) {
  return supabase
    .from("contact_creation_requests")
    .insert({
      client_id: row.clientId,
      proposed_profile: row.proposedProfile,
      dedupe_key: row.dedupeKey,
      voucher_ids: row.voucherIds,
      extraction_ids: row.extractionIds,
      validation: row.validation,
    })
    .select("id")
    .single();
}

/** Attaches another voucher to an already-pending request instead of
 * creating a second one for the same unknown vendor (§3 "New vendor path"
 * step 2). */
export async function appendVoucherToCreationRequest(
  supabase: DB,
  id: string,
  voucherIds: string[],
) {
  return supabase
    .from("contact_creation_requests")
    .update({ voucher_ids: voucherIds })
    .eq("id", id);
}

export async function listPendingCreationRequests(supabase: DB, clientId: string) {
  return supabase
    .from("contact_creation_requests")
    .select("*")
    .eq("client_id", clientId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });
}

export async function getCreationRequestById(supabase: DB, id: string) {
  return supabase.from("contact_creation_requests").select("*").eq("id", id).maybeSingle();
}

export async function decideCreationRequest(
  supabase: DB,
  id: string,
  patch: {
    status: "approved" | "rejected" | "merged";
    decidedBy: string;
    resultingContactId?: string | null;
  },
) {
  return supabase
    .from("contact_creation_requests")
    .update({
      status: patch.status,
      decided_at: new Date().toISOString(),
      decided_by: patch.decidedBy,
      resulting_contact_id: patch.resultingContactId ?? null,
    })
    .eq("id", id);
}

// ---- contact_enrichment_suggestions -------------------------------------

export async function findPendingEnrichment(
  supabase: DB,
  clientId: string,
  contactId: string,
  valuesHash: string,
) {
  return supabase
    .from("contact_enrichment_suggestions")
    .select("*")
    .eq("client_id", clientId)
    .eq("contact_id", contactId)
    .eq("values_hash", valuesHash)
    .eq("status", "pending")
    .maybeSingle();
}

export async function insertEnrichmentSuggestion(
  supabase: DB,
  row: {
    clientId: string;
    contactId: string;
    diff: Json;
    sourceVoucherIds: string[];
    valuesHash: string;
  },
) {
  return supabase.from("contact_enrichment_suggestions").insert({
    client_id: row.clientId,
    contact_id: row.contactId,
    diff: row.diff,
    source_voucher_ids: row.sourceVoucherIds,
    values_hash: row.valuesHash,
  });
}

export async function bumpEnrichmentEvidence(
  supabase: DB,
  id: string,
  evidenceCount: number,
  sourceVoucherIds: string[],
) {
  return supabase
    .from("contact_enrichment_suggestions")
    .update({ evidence_count: evidenceCount, source_voucher_ids: sourceVoucherIds })
    .eq("id", id);
}

export async function listPendingEnrichments(supabase: DB, clientId: string) {
  return supabase
    .from("contact_enrichment_suggestions")
    .select("*")
    .eq("client_id", clientId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });
}

export async function getEnrichmentById(supabase: DB, id: string) {
  return supabase.from("contact_enrichment_suggestions").select("*").eq("id", id).maybeSingle();
}

export async function decideEnrichment(supabase: DB, id: string, status: "approved" | "rejected") {
  return supabase
    .from("contact_enrichment_suggestions")
    .update({ status, decided_at: new Date().toISOString() })
    .eq("id", id);
}
