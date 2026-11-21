// Shared "resume" logic for the review-queue approvals — a plain function
// call instead of a Cloudflare Workflow (per this project's constraint),
// but the same guarantee: zero model calls, since extraction is already
// cached in voucher_extractions from the original run.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

import { getClientById, getCredentialApiKeyEncrypted } from "@/lib/data/clients";
import { decryptSecret } from "@/lib/crypto.server";
import {
  attachVoucherFile,
  checkLexwareContactExists,
  downloadVoucherFile,
  fetchLexwarePostingCategories,
  getCategoryUuidByName,
  getVoucherDetail,
  updateVoucherFull,
  LexwareVoucherLockedError,
} from "@/lib/lexware.server";
import {
  mathCheck,
  buildUpdatePayload,
  findRateCategorySiblings,
  type InvoiceData,
} from "@/lib/pipeline-tax.server";
import { insertRun } from "@/lib/data/runs";
import { applyPipelineReport } from "@/lib/pipeline-report-apply.server";
import { createRunLogger, errorDetail } from "@/lib/pipeline-log.server";
import {
  getEnabledCategoryIds,
  listPostingCategories,
  upsertPostingCategories,
} from "@/lib/data/categories";
import { getDefaultModels } from "@/lib/data/admin";
import { listVendorRules } from "@/lib/data/rules";
import { listPatternsForContact, upsertPattern } from "@/lib/data/booking-patterns";
import { decideTier, type BookingPatternRow } from "@/lib/pipeline-tiers";
import { vendorCountryFromVat, deriveVatTreatment } from "@/lib/pipeline-validators";
import {
  buildCategorizeOnlyPromptParts,
  buildCategorizeUserPrompt,
  buildVendorRuleBlock,
  stripFences,
} from "@/lib/pipeline-prompt.server";
import {
  callClaudeText,
  DEFAULT_CLAUDE_MODEL,
  resolveAnthropicApiKey,
} from "@/lib/anthropic.server";

type DB = SupabaseClient<Database>;

export type ResumeResult =
  | { ok: true; outcome: "booked" }
  | { ok: false; outcome: "failed_locked" | "failed_other"; error: string };

/** Re-books a voucher that was previously blocked (new-vendor approval) or
 * held for supervised review, now that a contact and category are known.
 * Re-reads the cached voucher_extractions row — no PDF re-extraction, no
 * model call. Creates its own run row so it shows up in the client's
 * run/debug history like any other booking. */
export async function resumeAndBookVoucher(
  supabase: DB,
  clientId: string,
  lexwareVoucherId: string,
  contactId: string,
  categoryId: string,
  categoryName: string,
): Promise<ResumeResult> {
  const { data: run, error: runErr } = await insertRun(supabase, clientId);
  const runId = run?.id;
  const log = createRunLogger(supabase, runId ?? "manual", clientId);
  log.info("setup", "Manuelle Freigabe — Beleg wird fortgesetzt", {
    lexwareVoucherId,
    contactId,
    categoryId,
  });
  if (runErr)
    log.warn("setup", "Konnte keinen Lauf-Datensatz anlegen (nicht kritisch)", {
      error: runErr.message,
    });

  const fail = async (msg: string): Promise<ResumeResult> => {
    log.error("book", msg);
    if (runId) {
      await applyPipelineReport({
        clientId,
        runId,
        status: "failed",
        stats: {
          pdfsFound: 1,
          pdfsBooked: 0,
          pdfsSkipped: 0,
          pdfsFailed: 1,
          tokensUsedTotal: 0,
          tokensInputTotal: 0,
          tokensOutputTotal: 0,
        },
        items: [
          {
            voucherId: lexwareVoucherId,
            outcome: "failed_other",
            errorDetail: msg,
            tokensUsed: 0,
            inputTokens: 0,
            outputTokens: 0,
          },
        ],
        pendingContacts: [],
        exceptions: [{ type: "hard_failure", summary: msg }],
      }).catch(() => {});
    }
    await log.flush();
    return { ok: false, outcome: "failed_other", error: msg };
  };

  const { data: client } = await getClientById(supabase, clientId);
  if (!client) return fail("Mandant nicht gefunden");
  const zuPruefenId = client.zu_pruefen_category_id;
  if (!zuPruefenId) return fail("Keine 'Zu prüfen'-Kategorie hinterlegt");

  const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, clientId);
  if (!credRow?.lexware_api_key_encrypted) return fail("Kein Lexware-API-Schlüssel hinterlegt");
  let apiKey: string;
  try {
    apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);
  } catch (e) {
    return fail(
      `API-Schlüssel konnte nicht entschlüsselt werden: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  const { data: extractionRow } = await supabase
    .from("voucher_extractions")
    .select("*")
    .eq("client_id", clientId)
    .eq("lexware_voucher_id", lexwareVoucherId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!extractionRow)
    return fail("Keine zwischengespeicherte Extraktion für diesen Beleg gefunden");
  const inv = extractionRow.extracted as unknown as InvoiceData;

  let detail;
  try {
    detail = await getVoucherDetail(apiKey, lexwareVoucherId);
  } catch (e) {
    return fail(`Beleg konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (detail.voucherStatus !== "unchecked") {
    return fail(
      `Beleg ist nicht mehr 'unchecked' (aktuell: ${detail.voucherStatus}) — vermutlich bereits manuell bearbeitet`,
    );
  }

  let isCreditNote = false;
  const invCopy: InvoiceData = { ...inv, taxItems: inv.taxItems.map((t) => ({ ...t })) };
  if (invCopy.totalGross != null && invCopy.totalGross < 0) {
    isCreditNote = true;
    invCopy.totalGross = Math.abs(invCopy.totalGross);
    invCopy.totalTax = invCopy.totalTax != null ? Math.abs(invCopy.totalTax) : 0;
    invCopy.taxItems = invCopy.taxItems.map((t) => ({
      ...t,
      gross: Math.abs(t.gross),
      net: Math.abs(t.net),
      tax: Math.abs(t.tax),
    }));
  }
  const { ok: mathOk, reason: mathReason } = mathCheck(invCopy);

  // Same "decide now, act later" gap as the category staleness handling
  // below — contactId here also came from a run_item that may have sat in
  // the supervised-review/pending-contact queue for days. Unlike a
  // category, there's no safe way to re-resolve a vanished contact by name
  // (risks silently picking the wrong vendor), so this only fails clearly
  // and early instead of letting a cryptic Lexware error surface from the
  // PUT below.
  try {
    const contactStillExists = await checkLexwareContactExists(apiKey, contactId);
    if (!contactStillExists) {
      return fail(
        `Kontakt ${contactId} existiert nicht mehr in Lexware — bitte Beleg manuell in Lexware prüfen`,
      );
    }
  } catch (e) {
    log.warn("book", "Kontakt-Existenzprüfung fehlgeschlagen (nicht kritisch, wird versucht)", {
      error: e instanceof Error ? e.message : String(e),
    });
  }

  // Stored category UUIDs go stale the moment someone deletes/recreates a
  // category in Lexware, and a manual approval may run days after the id was
  // cached — so resolve everything against a LIVE GET /posting-categories
  // right here, by name, instead of trusting anything stored. The local
  // mirror is refreshed with the same response so the next run starts clean
  // (still useful for AI-category-name → Lexware-category-name mapping and
  // the Categories UI page — just never trusted for the UUID itself below).
  let remoteCategories: Awaited<ReturnType<typeof fetchLexwarePostingCategories>> = [];
  try {
    const remote = await fetchLexwarePostingCategories(apiKey);
    remoteCategories = remote;
    if (remote.length > 0) {
      await upsertPostingCategories(
        supabase,
        remote.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          group_name: c.groupName,
          split_allowed: c.splitAllowed,
          contact_required: c.contactRequired,
          last_synced_at: new Date().toISOString(),
        })),
      );
    }
  } catch (e) {
    log.warn(
      "book",
      "Kategorien-Mirror konnte nicht aktualisiert werden (nicht kritisch)",
      errorDetail(e),
    );
  }

  // Never trust the stored UUID at booking time — resolve live by name
  // through the same shared helper the automated pipeline uses
  // (pipeline-orchestrator.server.ts), for every category including
  // "Zu prüfen" itself.
  let resolvedCategoryId = categoryId;
  let resolvedCategoryName = categoryName;
  let liveCategoryId: string | null = null;
  let categoryFetchFailed = false;
  try {
    liveCategoryId = await getCategoryUuidByName(apiKey, categoryName);
  } catch (e) {
    categoryFetchFailed = true;
    log.warn(
      "book",
      "Live-Kategorienabruf fehlgeschlagen — versuche 'Zu prüfen' erneut",
      errorDetail(e),
    );
  }

  if (liveCategoryId) {
    if (liveCategoryId !== categoryId) {
      log.warn("book", `Kategorie-UUID live aufgelöst: "${categoryName}"`, {
        stale: categoryId,
        fresh: liveCategoryId,
      });
    }
    resolvedCategoryId = liveCategoryId;
  } else {
    // Either the name genuinely doesn't exist in Lexware right now, or the
    // live fetch itself just failed — either way, never fall back to the
    // stale cached categoryId. Try one more fresh lookup for "Zu prüfen";
    // if that also fails, fail this booking cleanly instead of guessing.
    if (!categoryFetchFailed) {
      log.warn(
        "book",
        `Kategorie "${categoryName}" nicht (mehr) in Lexware gefunden — Fallback auf Zu prüfen`,
        { categoryName },
      );
    }
    let liveZuPruefenId: string | null = null;
    let zuPruefenFetchFailed = false;
    try {
      liveZuPruefenId = await getCategoryUuidByName(apiKey, "Zu prüfen");
    } catch (e) {
      zuPruefenFetchFailed = true;
      log.error("book", "Live-Abruf für 'Zu prüfen' ebenfalls fehlgeschlagen", errorDetail(e));
    }
    if (!liveZuPruefenId) {
      return fail(
        zuPruefenFetchFailed
          ? "Live-Kategorienabruf für 'Zu prüfen' fehlgeschlagen (Lexware nicht erreichbar?)"
          : "Weder die AI-Kategorie noch 'Zu prüfen' konnten live in Lexware gefunden werden",
      );
    }
    resolvedCategoryId = liveZuPruefenId;
    resolvedCategoryName = "Zu prüfen";
  }

  // Keep the client's stored "Zu prüfen" id in sync whenever we resolve it
  // live and it's drifted — so future defaults start closer to correct too,
  // not just this one booking. Best-effort, never blocks the booking.
  if (resolvedCategoryName === "Zu prüfen" && resolvedCategoryId !== zuPruefenId) {
    await supabase
      .from("clients")
      .update({ zu_pruefen_category_id: resolvedCategoryId })
      .eq("id", clientId)
      .then(({ error }) => {
        if (error)
          log.warn("book", "'Zu prüfen'-ID im Mandanten konnte nicht aktualisiert werden", {
            error: error.message,
          });
      });
  }

  // buildUpdatePayload only uses this to detect "is this booking going into
  // the Zu-prüfen bucket" (categoryId === zuPruefenCategoryId) — when it is,
  // resolvedCategoryId is already that live id; otherwise the exact value
  // doesn't matter since it won't match a real category's resolvedCategoryId.
  const effectiveZuPruefenId =
    resolvedCategoryName === "Zu prüfen" ? resolvedCategoryId : zuPruefenId;

  // Same Pfand/Leergut → "Durchlaufende Posten" live-resolve as the
  // automated pipeline, only when this invoice actually has a
  // deposit-hinted line.
  let durchlaufendePostenCategoryId: string | undefined;
  if (invCopy.taxItems.some((t) => t.categoryHint === "deposit")) {
    try {
      durchlaufendePostenCategoryId =
        (await getCategoryUuidByName(apiKey, "Durchlaufende Posten")) ?? undefined;
    } catch (e) {
      log.warn(
        "book",
        "Live-Abruf für 'Durchlaufende Posten' fehlgeschlagen — Position bleibt in der Hauptkategorie",
        errorDetail(e),
      );
    }
  }

  const distinctInvoiceRates = new Set(invCopy.taxItems.map((t) => Math.round(t.rate)));
  const splitAllowedForCategory =
    distinctInvoiceRates.size > 1
      ? remoteCategories.find((c) => c.id === resolvedCategoryId)?.splitAllowed
      : undefined;
  const rateCategoryOverrides =
    splitAllowedForCategory === false
      ? findRateCategorySiblings(remoteCategories, resolvedCategoryName)
      : undefined;

  const payload = buildUpdatePayload({
    inv: invCopy,
    contactId,
    categoryId: resolvedCategoryId,
    categoryName: resolvedCategoryName,
    mathOk,
    mathReason,
    isCreditNote,
    zuPruefenCategoryId: effectiveZuPruefenId,
    durchlaufendePostenCategoryId,
    splitAllowedForCategory,
    rateCategoryOverrides,
  });

  // Debug aid requested for verifying the categoryId sent on this exact PUT
  // call — traced already (see comment on buildUpdatePayload's caller in
  // pipeline-orchestrator.server.ts): this categoryId is a posting_categories.id,
  // synced from Lexware's real /v1/posting-categories (the only categories
  // endpoint that exists — verified against Lexware's actual docs, no
  // separate "chart of accounts" endpoint/namespace exists to reconcile
  // against). If this ID 406s, it's a stale/deleted category in Lexware,
  // not a wrong-endpoint bug — see syncCategories' zu_pruefen self-heal.
  log.info("book", "PUT an Lexware", {
    lexwareVoucherId,
    categoryId: resolvedCategoryId,
    payload: payload as unknown as Record<string, unknown>,
  });
  try {
    await updateVoucherFull(apiKey, lexwareVoucherId, payload);
  } catch (e) {
    // No category-406 retry branch here — the live-resolve block above
    // already re-fetches the category from Lexware and rewrites
    // resolvedCategoryId/resolvedCategoryName *before* this PUT ever fires,
    // so referenced_category_does_not_exist should already be prevented,
    // not caught-and-retried. (An earlier version of this catch duplicated
    // that self-heal here too, after the fact — redundant with the above,
    // and it had its own bug: a successful retry still fell through to the
    // generic `fail()` below instead of continuing. Removed rather than
    // fixed in place, since the proactive resolve above makes it dead code
    // in the first place.)
    if (e instanceof LexwareVoucherLockedError) {
      log.warn("book", "Beleg gesperrt (403)");
      if (runId) {
        await applyPipelineReport({
          clientId,
          runId,
          status: "completed_with_errors",
          stats: {
            pdfsFound: 1,
            pdfsBooked: 0,
            pdfsSkipped: 1,
            pdfsFailed: 0,
            tokensUsedTotal: 0,
            tokensInputTotal: 0,
            tokensOutputTotal: 0,
          },
          items: [
            {
              voucherId: lexwareVoucherId,
              contactId,
              categoryId,
              categoryName,
              outcome: "failed_locked",
              errorDetail: e.message,
              tokensUsed: 0,
              inputTokens: 0,
              outputTokens: 0,
            },
          ],
          pendingContacts: [],
          exceptions: [],
        }).catch(() => {});
      }
      await log.flush();
      return { ok: false, outcome: "failed_locked", error: e.message };
    }
    return fail(e instanceof Error ? e.message : String(e));
  }

  // Deliberately not uploaded to Supabase Storage — nothing kept on our
  // end; only downloaded here to re-attach to the Lexware voucher below if
  // needed. The voucher detail drawer fetches the source document live
  // from Lexware on demand instead of reading a stored copy.
  let pdfBytes: Uint8Array | null = null;
  try {
    pdfBytes = await downloadVoucherFile(apiKey, detail.files[0]?.id ?? "");
  } catch (e) {
    log.warn("book", "PDF-Download fehlgeschlagen (nicht kritisch)", errorDetail(e));
  }

  // Re-assign the PDF to the booked voucher. Lexware checksums uploads and
  // returns the existing file id for a duplicate, so this is a no-op when the
  // file is still attached and a repair when it isn't.
  if (pdfBytes) {
    try {
      const after = await getVoucherDetail(apiKey, lexwareVoucherId);
      if (after.files.length === 0) {
        const fileId = await attachVoucherFile(apiKey, lexwareVoucherId, pdfBytes);
        log.info("book", "PDF an Beleg angehängt ✓", { fileId });
      }
    } catch (e) {
      log.warn("book", "PDF konnte nicht angehängt werden (nicht kritisch)", errorDetail(e));
    }
  }

  log.info("book", "Manuell freigegeben und gebucht ✓");
  if (runId) {
    await applyPipelineReport({
      clientId,
      runId,
      status: "completed",
      stats: {
        pdfsFound: 1,
        pdfsBooked: 1,
        pdfsSkipped: 0,
        pdfsFailed: 0,
        tokensUsedTotal: 0,
        tokensInputTotal: 0,
        tokensOutputTotal: 0,
      },
      items: [
        {
          voucherId: lexwareVoucherId,
          vendorName: inv.vendorName ?? undefined,
          contactId,
          // The category actually sent to Lexware — may differ from the
          // caller's requested categoryId/categoryName if the local-mirror
          // check or the live 406 self-heal above swapped it out.
          categoryId: resolvedCategoryId,
          categoryName: resolvedCategoryName,
          invoiceNumber: inv.invoiceNumber ?? undefined,
          issueDate: inv.invoiceDate ?? undefined,
          totalGross: inv.totalGross ?? undefined,
          taxType: "gross",
          tier: "human",
          outcome: "booked",
          tokensUsed: 0,
          inputTokens: 0,
          outputTokens: 0,
        },
      ],
      pendingContacts: [],
      exceptions: [],
    }).catch(() => {});
  }
  await log.flush();
  return { ok: true, outcome: "booked" };
}

/** For a voucher that was blocked *before* categorisation ever ran (a
 * brand-new vendor, per §3 "New vendor path" rule 1: "no categorisation,
 * no booking"). Now that the contact is known, runs Tier A/B/C for real —
 * still zero extra Claude calls if a pattern already exists for this
 * contact from another approved voucher in the same batch — then books
 * via resumeAndBookVoucher. */
export async function resumeWithCategorization(
  supabase: DB,
  clientId: string,
  lexwareVoucherId: string,
  contactId: string,
): Promise<ResumeResult> {
  const { data: client } = await getClientById(supabase, clientId);
  if (!client) return { ok: false, outcome: "failed_other", error: "Mandant nicht gefunden" };
  const zuPruefenId = client.zu_pruefen_category_id;
  if (!zuPruefenId)
    return { ok: false, outcome: "failed_other", error: "Keine 'Zu prüfen'-Kategorie hinterlegt" };
  const anthropicKey = await resolveAnthropicApiKey(supabase);
  if (!anthropicKey)
    return { ok: false, outcome: "failed_other", error: "Kein Claude API-Schlüssel hinterlegt" };
  const { data: defaultModels } = await getDefaultModels(supabase);
  const claudeModel =
    client.claude_model ?? defaultModels?.default_claude_model ?? DEFAULT_CLAUDE_MODEL;

  const { data: extractionRow } = await supabase
    .from("voucher_extractions")
    .select("*")
    .eq("client_id", clientId)
    .eq("lexware_voucher_id", lexwareVoucherId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!extractionRow)
    return {
      ok: false,
      outcome: "failed_other",
      error: "Keine zwischengespeicherte Extraktion gefunden",
    };
  const inv = extractionRow.extracted as unknown as InvoiceData & { vendorCountry?: string | null };
  const flags = extractionRow.flags ?? [];

  const { data: enabledRow } = await getEnabledCategoryIds(supabase, clientId);
  const enabledIds = new Set(enabledRow?.enabled_category_ids ?? []);
  const { data: allCategories } = await listPostingCategories(supabase);
  const outgoCategories = (allCategories ?? []).filter(
    (c) => c.type === "outgo" && (enabledIds.size === 0 || enabledIds.has(c.id)),
  );
  const categoryLookup = new Map(outgoCategories.map((c) => [c.id, c.name]));
  const categoryGroupLookup = new Map(outgoCategories.map((c) => [c.id, c.group_name]));
  const validCategoryIds = new Set(outgoCategories.map((c) => c.id));
  validCategoryIds.add(zuPruefenId);

  const vendorCountry = vendorCountryFromVat(inv.vatId, inv.vendorCountry ?? null);
  const vatTreatment = deriveVatTreatment({ taxItems: inv.taxItems, vendorCountry, flags });
  const { data: patternRows } = await listPatternsForContact(supabase, clientId, contactId);
  const patterns: BookingPatternRow[] = (patternRows ?? []).map((p) => ({
    bill_kind: p.bill_kind,
    vat_treatment: p.vat_treatment,
    category_id: p.category_id,
    category_group: p.category_group,
    description_terms: p.description_terms,
    amount_typical: p.amount_typical,
    amount_cv: p.amount_cv,
    hit_count: p.hit_count,
    conflict_count: p.conflict_count,
    flags_seen: p.flags_seen,
  }));
  const decision = decideTier({
    patterns,
    billKind: extractionRow.bill_kind || "unknown",
    vatTreatment,
    categoryGroup: extractionRow.category_group,
    amount: inv.totalGross,
    flags,
    enabledCategoryIds: validCategoryIds,
  });

  let categoryId: string;
  let categoryName: string;
  if (decision.tier === "pattern" || decision.tier === "vendor_dominant") {
    categoryId = decision.categoryId;
    categoryName = categoryLookup.get(categoryId) ?? "Zu prüfen";
  } else {
    // Resolved contact name, not the raw PDF-extracted vendorName — same
    // reasoning as pipeline-orchestrator.server.ts's Tier-C call: contactId
    // here is already known (passed into this function), but there's no
    // pre-loaded `contacts` array in this path, so look it up directly.
    // Falls back to the raw extracted name only if that lookup comes up
    // empty — never crashes on a missing contact.
    const { data: contactRow } = await supabase
      .from("contacts")
      .select("name")
      .eq("id", contactId)
      .maybeSingle();
    const resolvedContactName = contactRow?.name ?? inv.vendorName ?? "";

    const { data: allRules } = await listVendorRules(supabase);
    const applicableRules = (allRules ?? []).filter(
      (r) => r.client_id === null || r.client_id === clientId,
    );
    const promptParts = buildCategorizeOnlyPromptParts({
      ownVat: client.own_vat_id ?? "",
      categories: outgoCategories.map((c) => ({ id: c.id, name: c.name, groupName: c.group_name })),
      zuPruefenUuid: zuPruefenId,
    });
    const userPrompt = buildCategorizeUserPrompt({
      vendorName: inv.vendorName,
      legalForm: null,
      vendorCountry,
      vatTreatment,
      description: inv.categorySuggestion ?? extractionRow.bill_kind ?? "",
      billKind: extractionRow.bill_kind || "unknown",
      lineItems: inv.taxItems
        .filter((t) => t.description)
        .map((t) => ({ desc: t.description!, net: t.net, rate: t.rate })),
      totalGross: inv.totalGross,
      flags,
      categoryGroupHint: extractionRow.category_group,
      priorCategories: [],
    });
    // Same shared helper as the automated pipeline — only the matching
    // vendor's rule(s), built fresh for this one call, never baked into
    // the cached base prompt above.
    const vendorRuleBlock = buildVendorRuleBlock(resolvedContactName, applicableRules);
    const systemBlocksForThisCall = vendorRuleBlock
      ? [...promptParts.systemBlocks, { type: "text" as const, text: vendorRuleBlock }]
      : promptParts.systemBlocks;
    const res = await callClaudeText({
      apiKey: anthropicKey,
      model: claudeModel,
      system: systemBlocksForThisCall,
      prompt: userPrompt,
    });
    const json = JSON.parse(stripFences(res.text)) as {
      category_id?: string;
      category_name?: string;
    };
    const rawCategory = (json.category_id ?? "").trim();
    const resolvedId = promptParts.aliasToId.get(rawCategory.toUpperCase()) ?? rawCategory;
    if (validCategoryIds.has(resolvedId)) {
      categoryId = resolvedId;
      categoryName = categoryLookup.get(resolvedId) ?? json.category_name ?? "Zu prüfen";
    } else {
      categoryId = zuPruefenId;
      categoryName = "Zu prüfen";
    }
    await upsertPattern(supabase, {
      clientId,
      contactId,
      billKind: extractionRow.bill_kind || "unknown",
      vatTreatment,
      categoryId,
      categoryGroup: categoryGroupLookup.get(categoryId) ?? null,
      descriptionTerms: extractionRow.bill_kind || null,
      amount: inv.totalGross,
      source: "human",
      flags,
    });
  }

  return resumeAndBookVoucher(
    supabase,
    clientId,
    lexwareVoucherId,
    contactId,
    categoryId,
    categoryName,
  );
}
