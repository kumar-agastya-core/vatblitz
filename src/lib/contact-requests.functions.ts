// Server functions backing the review queue (§4 "Human review — one
// inbox, three card types"): new-vendor approval, enrichment approval,
// and supervised/Tier-D pending-review approval. Every approve action
// re-books through resumeAndBookVoucher — no re-extraction, no model call.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getCredentialApiKeyEncrypted } from "./data/clients";
import { upsertContact } from "./data/contacts";
import {
  listPendingCreationRequests,
  getCreationRequestById,
  decideCreationRequest,
  insertContactAlias,
  listPendingEnrichments,
  getEnrichmentById,
  decideEnrichment,
} from "./data/identity";
import { decryptSecret } from "./crypto.server";
import {
  createLexwareVendorContact,
  searchLexwareContactByVat,
  updateLexwareVendorContact,
  getVoucherDetail,
  downloadVoucherFile,
} from "./lexware.server";
import { normName } from "./pipeline-contacts.server";
import { resumeAndBookVoucher, resumeWithCategorization } from "./resume-voucher.server";
import { getRunItemsByIds, listRunItems, updateRunItemOutcome } from "./data/runs";
import { bytesToBase64 } from "./pipeline-orchestrator.server";

// ---- New-vendor requests -------------------------------------------------

export const listVendorRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await listPendingCreationRequests(
      context.supabase,
      data.clientId,
    );
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const approveVendorRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: request } = await getCreationRequestById(supabase, data.requestId);
    if (!request) throw new Error("Anfrage nicht gefunden");
    const profile = request.proposed_profile as unknown as {
      name: string;
      vatId: string | null;
      taxNumber: string | null;
      iban: string | null;
      country: string | null;
    };

    const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, request.client_id);
    if (!credRow?.lexware_api_key_encrypted)
      throw new Error("Kein Lexware-API-Schlüssel hinterlegt");
    const apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);

    // Search-before-create — idempotent under retry (§2.3): a crash after
    // "created in Lexware" but before "written locally" must never create
    // the vendor twice.
    let contactId: string;
    const existing = await searchLexwareContactByVat(apiKey, {
      vatId: profile.vatId,
      name: profile.name,
    });
    if (existing) {
      contactId = existing.id;
    } else {
      const created = await createLexwareVendorContact(apiKey, {
        name: profile.name,
        vatId: profile.vatId,
        taxNumber: profile.taxNumber,
      });
      contactId = created.id;
    }

    await upsertContact(supabase, {
      id: contactId,
      client_id: request.client_id,
      name: profile.name,
      vat_id: profile.vatId,
      tax_number: profile.taxNumber,
      iban: profile.iban,
      country_code: profile.country,
      role_vendor: true,
      source: "auto_created",
    });
    await insertContactAlias(supabase, {
      clientId: request.client_id,
      contactId,
      aliasNorm: normName(profile.name),
      source: "human",
    });
    await decideCreationRequest(supabase, data.requestId, {
      status: "approved",
      decidedBy: actorFromClaims(context.claims),
      resultingContactId: contactId,
    });

    // Resume every voucher that was waiting on this vendor — categorisation
    // never ran for these (blocked before Stage 4), so each one goes
    // through Tier A/B/C for real now that the contact is known. None of
    // them need re-extraction — the cached data from the original run is
    // reused either way.
    await Promise.allSettled(
      request.voucher_ids.map((voucherId) =>
        resumeWithCategorization(supabase, request.client_id, voucherId, contactId),
      ),
    );

    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "vendor_request_approved",
      clientId: request.client_id,
      detail: { requestId: data.requestId, contactId },
    });
    return { ok: true, contactId, voucherCount: request.voucher_ids.length };
  });

export const rejectVendorRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: request } = await getCreationRequestById(context.supabase, data.requestId);
    if (!request) throw new Error("Anfrage nicht gefunden");
    await decideCreationRequest(context.supabase, data.requestId, {
      status: "rejected",
      decidedBy: actorFromClaims(context.claims),
    });
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "vendor_request_rejected",
      clientId: request.client_id,
      detail: { requestId: data.requestId },
    });
    return { ok: true };
  });

// ---- Enrichment suggestions ----------------------------------------------

export const listEnrichmentSuggestions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await listPendingEnrichments(context.supabase, data.clientId);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const approveEnrichment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ suggestionId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: suggestion } = await getEnrichmentById(supabase, data.suggestionId);
    if (!suggestion) throw new Error("Vorschlag nicht gefunden");
    const diffs = suggestion.diff as unknown as Array<{ field: string; proposed: string }>;

    const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, suggestion.client_id);
    if (!credRow?.lexware_api_key_encrypted)
      throw new Error("Kein Lexware-API-Schlüssel hinterlegt");
    const apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);

    const patch: Record<string, string> = {};
    for (const d of diffs) {
      if (d.field === "vatId") patch["vatId"] = d.proposed;
      else if (d.field === "taxNumber") patch["taxNumber"] = d.proposed;
      else if (d.field === "street") patch["street"] = d.proposed;
      else if (d.field === "zip") patch["zip"] = d.proposed;
      else if (d.field === "city") patch["city"] = d.proposed;
      else if (d.field === "email") patch["email"] = d.proposed;
      else if (d.field === "phone") patch["phone"] = d.proposed;
      // iban is deliberately excluded — Lexware's contact schema doesn't
      // expose it, so it's applied to the local mirror only, below.
    }
    if (Object.keys(patch).length > 0) {
      await updateLexwareVendorContact(apiKey, suggestion.contact_id, patch);
    }
    const ibanDiff = diffs.find((d) => d.field === "iban");
    await upsertContact(supabase, {
      id: suggestion.contact_id,
      client_id: suggestion.client_id,
      name: "", // upsert only patches provided columns via merge below
      ...(ibanDiff ? { iban: ibanDiff.proposed } : {}),
      ...(patch["vatId"] ? { vat_id: patch["vatId"] } : {}),
      ...(patch["taxNumber"] ? { tax_number: patch["taxNumber"] } : {}),
      ...(patch["street"] ? { street: patch["street"] } : {}),
      ...(patch["zip"] ? { zip: patch["zip"] } : {}),
      ...(patch["city"] ? { city: patch["city"] } : {}),
      ...(patch["email"] ? { email: patch["email"] } : {}),
      ...(patch["phone"] ? { phone: patch["phone"] } : {}),
    });
    await decideEnrichment(supabase, data.suggestionId, "approved");
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "enrichment_approved",
      clientId: suggestion.client_id,
      detail: { suggestionId: data.suggestionId },
    });
    return { ok: true };
  });

export const rejectEnrichment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ suggestionId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: suggestion } = await getEnrichmentById(context.supabase, data.suggestionId);
    if (!suggestion) throw new Error("Vorschlag nicht gefunden");
    await decideEnrichment(context.supabase, data.suggestionId, "rejected");
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "enrichment_rejected",
      clientId: suggestion.client_id,
      detail: { suggestionId: data.suggestionId },
    });
    return { ok: true };
  });

// ---- Supervised / Tier-D pending review ----------------------------------

export const listPendingReviewItems = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await listRunItems(context.supabase, {
      clientId: data.clientId,
      outcome: "pending_review",
    });
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export type CategoryRecommendation = {
  vendorName: string;
  count: number;
  lastReason: string | null;
  lastCategoryName: string | null;
  lastAt: string;
};

/** "The AI keeps landing on the same wall for the same vendor" recommendation
 * feed — every enabled category is already sent to Claude by default (an
 * empty enabled_category_ids list means "no restriction", not "nothing
 * allowed"), so this isn't about categories Claude never saw. It's built
 * entirely from real pending_review rows already on file (Tier D: Claude
 * genuinely unsure, or low confidence) — grouped by vendor so a real,
 * recurring pattern surfaces ("this vendor landed in review 4 times, here's
 * Claude's own reasoning each time") instead of one-off noise. A vendor that
 * only tripped this once is left out — not a pattern yet, just an outlier.
 * Creating a missing Lexware category itself stays a human action (Kategorien
 * page → Lexware) — this only surfaces the evidence, never invents an ID. */
export const getCategoryRecommendations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<CategoryRecommendation[]> => {
    const { data: rows, error } = await listRunItems(context.supabase, {
      clientId: data.clientId,
      outcome: "pending_review",
    });
    if (error) throw new Error(error.message);

    const groups = new Map<string, CategoryRecommendation & { key: string }>();
    for (const r of rows ?? []) {
      const vendorName = (r.vendor_name_extracted ?? "").trim() || "Unbekannter Lieferant";
      const key = vendorName.toLowerCase();
      const existing = groups.get(key);
      if (existing) {
        existing.count += 1;
        if (r.created_at > existing.lastAt) {
          existing.lastAt = r.created_at;
          existing.lastReason = r.blocked_reason;
          existing.lastCategoryName = r.category_name;
        }
      } else {
        groups.set(key, {
          key,
          vendorName,
          count: 1,
          lastReason: r.blocked_reason,
          lastCategoryName: r.category_name,
          lastAt: r.created_at,
        });
      }
    }

    return [...groups.values()]
      .filter((g) => g.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 15)
      .map(({ key: _key, ...rest }) => rest);
  });

export const approvePendingReviewItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        itemId: z.string().uuid(),
        // Lets the reviewer correct a wrong category at approval time
        // instead of only accept/reject — approving the AI's original pick
        // as-is would otherwise teach booking_patterns the wrong category
        // permanently (the exact gap that let Reclay/pikantum/Hansepack24
        // stay wrong). Both must be given together or not at all.
        categoryOverrideId: z.string().optional(),
        categoryOverrideName: z.string().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: items } = await getRunItemsByIds(context.supabase, [data.itemId]);
    const item = items?.[0];
    if (!item) throw new Error("Beleg nicht gefunden");
    if (!item.voucher_id || !item.contact_id || !item.category_id) {
      throw new Error("Datensatz unvollständig — fehlende Beleg-/Kontakt-/Kategorie-ID");
    }
    const categoryId = data.categoryOverrideId ?? item.category_id;
    const categoryName = data.categoryOverrideName ?? item.category_name ?? "Zu prüfen";
    const result = await resumeAndBookVoucher(
      context.supabase,
      item.client_id,
      item.voucher_id,
      item.contact_id,
      categoryId,
      categoryName,
    );
    // resumeAndBookVoucher reports the actual booking result as a *new*
    // run_item under its own run — this original pending_review row would
    // otherwise sit there forever (the Needs Review queue filters on
    // outcome="pending_review"), reappearing even after a successful
    // approval. Close the loop on this row too.
    await updateRunItemOutcome(
      context.supabase,
      data.itemId,
      result.outcome,
      result.ok ? undefined : result.error,
    );
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "pending_review_approved",
      clientId: item.client_id,
      detail: { itemId: data.itemId, outcome: result.outcome },
    });
    return result;
  });

export const rejectPendingReviewItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ itemId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: items } = await getRunItemsByIds(context.supabase, [data.itemId]);
    const item = items?.[0];
    if (!item) throw new Error("Beleg nicht gefunden");
    // Same fix as approve: without this, a rejected item kept reappearing
    // in the Needs Review queue since nothing ever moved it out of
    // outcome="pending_review".
    // Surface a write failure instead of swallowing it — a silently failed
    // update leaves the card in the queue with a success toast.
    const { error: rejectError } = await updateRunItemOutcome(
      context.supabase,
      data.itemId,
      "rejected",
    );
    if (rejectError) throw new Error(rejectError.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "pending_review_rejected",
      clientId: item.client_id,
      detail: { itemId: data.itemId },
    });
    return { ok: true };
  });

// ---- Source-document preview (§4 — "let me see the actual PDF before I
// approve a contact change") ------------------------------------------------
//
// None of the three review-queue rows carry a stored PDF — a vendor request/
// enrichment suggestion is created for a voucher that was BLOCKED before
// booking, and the pipeline only uploads to Storage on a successful booking
// (pipeline-orchestrator.server.ts, right before outcome:"booked"). So this
// fetches live from Lexware on demand, same as the voucher's own extraction
// step did, using whichever voucher first triggered the pending item — not
// stored anywhere, not cached, just fetched fresh each time the reviewer
// actually asks to see it.

async function fetchVoucherPdfBase64(
  supabase: Parameters<typeof getCredentialApiKeyEncrypted>[0],
  clientId: string,
  voucherId: string,
): Promise<{ pdfBase64: string | null; filename: string }> {
  const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, clientId);
  if (!credRow?.lexware_api_key_encrypted) throw new Error("Kein Lexware-API-Schlüssel hinterlegt");
  const apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);
  const detail = await getVoucherDetail(apiKey, voucherId);
  if (detail.files.length === 0) return { pdfBase64: null, filename: `${voucherId}.pdf` };
  const bytes = await downloadVoucherFile(apiKey, detail.files[0]!.id);
  return { pdfBase64: bytesToBase64(bytes), filename: `${voucherId}.pdf` };
}

export const getVendorRequestDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: request } = await getCreationRequestById(context.supabase, data.requestId);
    if (!request) throw new Error("Anfrage nicht gefunden");
    const voucherId = request.voucher_ids[0];
    if (!voucherId) throw new Error("Kein Beleg mit dieser Anfrage verknüpft");
    return fetchVoucherPdfBase64(context.supabase, request.client_id, voucherId);
  });

export const getEnrichmentDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ suggestionId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: suggestion } = await getEnrichmentById(context.supabase, data.suggestionId);
    if (!suggestion) throw new Error("Vorschlag nicht gefunden");
    const voucherId = suggestion.source_voucher_ids[0];
    if (!voucherId) throw new Error("Kein Beleg mit diesem Vorschlag verknüpft");
    return fetchVoucherPdfBase64(context.supabase, suggestion.client_id, voucherId);
  });

/** Not specific to pending_review — works for any run_item (booked,
 * failed, pending_review, whatever), which is why the voucher detail
 * drawer reuses this too. */
export const getRunItemDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ itemId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: items } = await getRunItemsByIds(context.supabase, [data.itemId]);
    const item = items?.[0];
    if (!item) throw new Error("Beleg nicht gefunden");
    if (!item.voucher_id) throw new Error("Kein Lexware-Beleg mit diesem Eintrag verknüpft");
    return fetchVoucherPdfBase64(context.supabase, item.client_id, item.voucher_id);
  });
