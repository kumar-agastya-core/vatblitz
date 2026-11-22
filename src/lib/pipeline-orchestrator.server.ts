// The processing engine — implements VatBlitz_Target_Solution.md end to
// end (minus Cloudflare Workflows: this still runs inline, in-process, on
// the same Workers deployment as admin-hub — see runs.functions.ts for
// that known tradeoff). Flow per voucher, mapped to the doc's stages:
//   1. Intake — list unchecked vouchers, download each PDF, dedupe by
//      sha256(pdf) against voucher_extractions (never re-extract the same
//      document twice).
//   2. Read — ZUGFeRD/XRechnung embedded XML (zero tokens) → Claude (every
//      other voucher goes straight here — extraction + a category guess,
//      reused directly if Tier C is needed anyway).
//   3. Identify — VAT ID → IBAN → tax number → learned alias → bigram-
//      similarity name match (≥0.92, same country) → borderline (one cheap
//      "same entity?" call) → new-vendor gate → contact_creation_requests
//      (blocked) or contact_enrichment_suggestions (non-blocking).
//   4. Categorise — duplicate-invoice guard, deterministic vat_treatment,
//      Tier A (pattern hit) → Tier B (vendor-dominant) → Tier C (Claude,
//      supervised-review gated) → Tier D (structural exception triggers).
//   5. Validate — math check + vat_treatment/mathCheck consistency.
//   6. Book — PUT to Lexware (unchecked → open), 403 → locked/skipped.
//   7. Record — run_items with full decision trace + real USD cost.
//
// Every step writes a `pipeline_run_logs` row (pipeline-log.server.ts),
// visible live in the client's Debug tab and mirrored to the console.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

import { getClientById, getCredentialApiKeyEncrypted } from "@/lib/data/clients";
import {
  getEnabledCategoryIds,
  getPostingCategoryByName,
  listPostingCategories,
  upsertPostingCategories,
} from "@/lib/data/categories";
import { listContactsForClient } from "@/lib/data/contacts";
import { listVendorRules } from "@/lib/data/rules";
import { listModelPricing } from "@/lib/data/ai-pricing";
import { getDefaultModels } from "@/lib/data/admin";
import {
  listContactAliasesForClient,
  insertContactAlias,
  findPendingCreationRequestByDedupeKey,
  insertCreationRequest,
  appendVoucherToCreationRequest,
  findPendingEnrichment,
  insertEnrichmentSuggestion,
  bumpEnrichmentEvidence,
} from "@/lib/data/identity";
import { listPatternsForContact, upsertPattern } from "@/lib/data/booking-patterns";
import {
  findBookedDuplicate,
  getVoucherResetAt,
  listRecentOutcomesForVoucher,
  getRunCancelRequested,
} from "@/lib/data/runs";
import { decryptSecret } from "@/lib/crypto.server";
import {
  downloadVoucherFile,
  attachVoucherFile,
  fetchUncheckedVouchers,
  fetchLexwarePostingCategories,
  getCategoryUuidByName,
  getVoucherDetail,
  updateVoucherFull,
  LexwareVoucherLockedError,
  LexwareCategoryNotFoundError,
} from "@/lib/lexware.server";
import {
  callClaudeWithPdf,
  callClaudeText,
  logClaudeRetry,
  DEFAULT_CLAUDE_MODEL,
  resolveAnthropicApiKey,
  type SystemBlock,
} from "@/lib/anthropic.server";
import { tryZugferdExtraction } from "@/lib/zugferd.server";
import {
  buildCachedPromptParts,
  buildCategorizeOnlyPromptParts,
  buildVendorRuleBlock,
  buildCategorizeUserPrompt,
  buildSameEntityPrompt,
  stripFences,
} from "@/lib/pipeline-prompt.server";
import {
  mathCheck,
  buildUpdatePayload,
  findRateCategorySiblings,
  type InvoiceData,
} from "@/lib/pipeline-tax.server";
import {
  lookupContactDebug,
  normName,
  type ContactCandidate,
} from "@/lib/pipeline-contacts.server";
import {
  checkSelfExclusion,
  minimumDataGate,
  computeDedupeKey,
  computeEnrichmentDiff,
  hashEnrichmentValues,
} from "@/lib/pipeline-identity";
import {
  vendorCountryFromVat,
  deriveVatTreatment,
  ibanChecksumValid,
  vatIdFormatValid,
} from "@/lib/pipeline-validators";
import { decideTier, type BookingPatternRow } from "@/lib/pipeline-tiers";
import { computeCostUsd, type ModelPricing } from "@/lib/ai-cost";
import { createRunLogger, errorDetail, type RunLogger } from "@/lib/pipeline-log.server";
import { applyPipelineReport, type ReportPayload } from "@/lib/pipeline-report-apply.server";
import { syncLexwareContactsAfterRun } from "@/lib/contact-sync.server";

type DB = SupabaseClient<Database>;
type ItemLog = ReturnType<RunLogger["forVoucher"]>;

// Exported (visibility only, logic unchanged) so Pipeline Lab's isolated
// per-step server actions (src/lib/pipeline-lab.server.ts) can reuse the
// exact same pure mappers instead of re-deriving this shape.
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer as ArrayBuffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type ClaudeExtractedJson = {
  vendor_name?: string | null;
  iban?: string | null;
  vat_id?: string | null;
  tax_number?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  due_date?: string | null;
  total_gross?: number | null;
  total_tax?: number | null;
  tax_items?: Array<{
    rate?: number;
    net?: number;
    tax?: number;
    gross?: number;
    category_hint?: "goods" | "deposit" | null;
    description?: string | null;
  }>;
  tax_type?: string;
  category_suggestion?: string | null;
  category_id?: string;
  category_name?: string;
  category_group?: string;
  confidence?: number;
  needs_human?: boolean;
  reason?: string;
};

/** Both extraction paths (Claude free-form JSON, Gemini structured output)
 * have been seen returning rate as a fraction (0.19) instead of a percent
 * (19) despite the prompt/schema saying otherwise — self-heal rather than
 * let a corrupted taxRatePercent reach the Lexware payload. A genuine rate
 * is never in (0, 1) for German VAT (0, 7, 19), so this can't misfire on a
 * real 0% or 19% line. */
export function normalizeRatePercent(rawRate: number): number {
  if (rawRate <= 0 || rawRate >= 1) return rawRate;
  // Round — 0.07 * 100 is 7.000000000000001 in floating point, and a real
  // VAT rate is always a clean number (0, 7, 19).
  return Math.round(rawRate * 100 * 100) / 100;
}

export function parseClaudeInvoice(json: ClaudeExtractedJson): InvoiceData {
  let taxItems = (json.tax_items ?? [])
    .filter((t) => t && typeof t === "object")
    .map((t) => {
      const rate = normalizeRatePercent(Number(t.rate ?? 0));
      return {
        rate,
        net: Number(t.net ?? 0),
        tax: Number(t.tax ?? 0),
        gross: Number(t.gross ?? 0),
        ...(t.category_hint === "deposit" ? { categoryHint: "deposit" as const } : {}),
        ...(t.description ? { description: t.description } : {}),
      };
    });

  const totalGross = typeof json.total_gross === "number" ? json.total_gross : null;
  const totalTax = typeof json.total_tax === "number" ? json.total_tax : null;

  if (taxItems.length === 0 && totalGross) {
    const gross = totalGross;
    const tax = totalTax ?? 0;
    const net = Math.round((gross - tax) * 100) / 100;
    const rate = net > 0 ? Math.round((tax / net) * 100) : 0;
    taxItems = [{ rate, net, tax, gross }];
  }

  return {
    vendorName: json.vendor_name ?? null,
    iban: json.iban ?? null,
    vatId: json.vat_id ?? null,
    taxNumber: json.tax_number ?? null,
    invoiceNumber: json.invoice_number ?? null,
    invoiceDate: json.invoice_date ?? null,
    dueDate: json.due_date ?? null,
    totalGross,
    totalTax,
    taxItems,
    taxType: normalizeTaxType(json.tax_type),
    categorySuggestion: json.category_suggestion ?? null,
  };
}

/** Claude has been seen returning a tax_type outside the schema's three
 * allowed values (e.g. "VAT" instead of gross/net/vatfree) despite the
 * prompt/schema saying otherwise — self-heal the same way
 * normalizeRatePercent does for a corrupted rate, rather than let a free-
 * form string silently pick the wrong branch in buildUpdatePayload's tax
 * math. "gross" is the safe default: every §13b/Zu-prüfen/normal path
 * already treats it as the common case. */
function normalizeTaxType(raw: string | undefined): InvoiceData["taxType"] {
  return raw === "gross" || raw === "net" || raw === "vatfree" ? raw : "gross";
}

export type CategoryDecision = {
  categoryId: string;
  categoryName: string;
  categoryGroup: string | null;
  confidence: number;
  needsHuman: boolean;
  reason: string;
};

export function parseCategoryJson(
  raw: string,
  aliasToId: Map<string, string>,
  validCategoryIds: Set<string>,
  zuPruefenId: string,
  categoryLookup: Map<string, string>,
): CategoryDecision {
  const cleaned = stripFences(raw);
  const json = JSON.parse(cleaned) as {
    category_id?: string;
    category_name?: string;
    category_group?: string;
    confidence?: number;
    needs_human?: boolean;
    reason?: string;
  };
  const rawCategory = (json.category_id ?? "").trim().replace(/^"|"$/g, "");
  const resolvedId = aliasToId.get(rawCategory.toUpperCase()) ?? rawCategory;
  const valid = validCategoryIds.has(resolvedId);
  return {
    categoryId: valid ? resolvedId : zuPruefenId,
    categoryName: valid
      ? (categoryLookup.get(resolvedId) ?? json.category_name ?? "Zu prüfen")
      : "Zu prüfen",
    categoryGroup: json.category_group ?? null,
    confidence: typeof json.confidence === "number" ? json.confidence : 0.5,
    needsHuman: Boolean(json.needs_human),
    reason: json.reason ?? "",
  };
}

// A voucher that fails the same way N runs in a row (e.g. a stale category
// or a permanently locked Lexware voucher) gets circuit-broken instead of
// retried forever — otherwise it re-enters every single run, adding one
// more failed run_item (and one more open exception) each time, forever,
// with nothing ever actually fixing it. "Failure" here means a genuine
// booking failure, not an open/awaiting-decision state like pending_review.
export const CIRCUIT_BREAKER_THRESHOLD = 3;
export const BOOKING_FAILURE_OUTCOMES = new Set<string>([
  "failed_math_check",
  "failed_locked",
  "failed_parse_error",
  "failed_other",
  "failed_category",
]);

export type OrchestratorResult = {
  status: "completed" | "completed_with_errors" | "failed" | "cancelled";
  pdfsFound: number;
  pdfsBooked: number;
  pdfsSkipped: number;
  pdfsFailed: number;
  /** True when more unchecked vouchers were waiting beyond this
   * invocation's cap — the caller (triggerRun's continuation loop, or the
   * cron dispatcher) should call again with the same runId. */
  hasMore: boolean;
};

/** Per-invocation voucher cap — keeps a single Cloudflare Workers request
 * well under its duration limit regardless of how large a client's
 * unchecked-voucher backlog is. A fresh client with 60+ vouchers and zero
 * contacts (every one needs its own extraction call before it can even be
 * checked for a contact match) is exactly the case this protects against. */
const DEFAULT_MAX_VOUCHERS_PER_RUN = 20;

/** Runs the full pipeline for one client and writes the result into the
 * already-created `runId` row via applyPipelineReport. Never throws —
 * always resolves, writing a "failed" report on any setup error. */
export async function runPipelineForClient(
  supabase: DB,
  clientId: string,
  runId: string,
  maxVouchers: number = DEFAULT_MAX_VOUCHERS_PER_RUN,
  mode: "full" | "contacts_only" = "full",
): Promise<OrchestratorResult> {
  const log = createRunLogger(supabase, runId, clientId);
  log.info("setup", "Lauf gestartet");

  const startedAt = new Date().toISOString();
  const items: ReportPayload["items"] = [];
  const pendingContacts: ReportPayload["pendingContacts"] = [];
  const exceptions: ReportPayload["exceptions"] = [];
  let tokensUsedTotal = 0;
  let tokensInputTotal = 0;
  let tokensOutputTotal = 0;
  let pdfsBooked = 0;
  let pdfsSkipped = 0;
  let pdfsFailed = 0;

  const fail = async (
    summary: string,
    detail?: Record<string, unknown>,
  ): Promise<OrchestratorResult> => {
    log.error("setup", `Lauf fehlgeschlagen: ${summary}`, detail);
    exceptions.push({ type: "hard_failure", summary });
    try {
      await applyPipelineReport({
        clientId,
        runId,
        status: "failed",
        startedAt,
        finishedAt: new Date().toISOString(),
        stats: {
          pdfsFound: 0,
          pdfsBooked,
          pdfsSkipped,
          pdfsFailed,
          tokensUsedTotal,
          tokensInputTotal,
          tokensOutputTotal,
        },
        items,
        pendingContacts,
        exceptions,
      });
    } catch (e) {
      log.error("report", "Fehler-Report konnte nicht gespeichert werden", errorDetail(e));
    }
    await log.flush();
    return { status: "failed", pdfsFound: 0, pdfsBooked, pdfsSkipped, pdfsFailed, hasMore: false };
  };

  const anthropicKey = await resolveAnthropicApiKey(supabase);
  if (!anthropicKey) return fail("Kein Claude API-Schlüssel hinterlegt (Einstellungen)");

  const { data: client, error: clientErr } = await getClientById(supabase, clientId);
  if (clientErr || !client) return fail(`Mandant nicht gefunden: ${clientErr?.message ?? ""}`);
  log.info("setup", `Mandant geladen: ${client.name}`, {
    status: client.status,
    supervised: client.supervised,
  });

  const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, clientId);
  if (!credRow?.lexware_api_key_encrypted) return fail("Kein Lexware-API-Schlüssel hinterlegt");

  let apiKey: string;
  try {
    apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);
  } catch (e) {
    return fail(
      `API-Schlüssel konnte nicht entschlüsselt werden: ${e instanceof Error ? e.message : String(e)}`,
      errorDetail(e),
    );
  }

  const zuPruefenId = client.zu_pruefen_category_id;
  if (!zuPruefenId)
    return fail("Keine 'Zu prüfen'-Kategorie hinterlegt — Kategorien zuerst synchronisieren");

  const { data: defaultModels } = await getDefaultModels(supabase);
  // Per-client override -> Settings-level default -> hardcoded fallback.
  const claudeModel =
    client.claude_model ?? defaultModels?.default_claude_model ?? DEFAULT_CLAUDE_MODEL;
  const ownNameNorm = normName(client.name);

  const { data: enabledRow } = await getEnabledCategoryIds(supabase, clientId);
  const enabledIds = new Set(enabledRow?.enabled_category_ids ?? []);
  const { data: allCategories } = await listPostingCategories(supabase);
  const outgoCategories = (allCategories ?? []).filter(
    (c) => c.type === "outgo" && (enabledIds.size === 0 || enabledIds.has(c.id)),
  );
  if (outgoCategories.length === 0)
    return fail("Keine aktivierten Ausgaben-Kategorien für diesen Mandanten");
  const categoryLookup = new Map(outgoCategories.map((c) => [c.id, c.name]));
  const categoryGroupLookup = new Map(outgoCategories.map((c) => [c.id, c.group_name]));
  // Lexware's own "can this category hold more than one voucherItem" flag,
  // mirrored locally already but never consulted before — the safety net
  // for compulsory mixed-rate split booking (see buildUpdatePayload's
  // splitAllowedForCategory/rateCategoryOverrides).
  const categorySplitAllowedLookup = new Map(
    outgoCategories.map((c) => [c.id, Boolean(c.split_allowed)]),
  );

  const { data: allRules } = await listVendorRules(supabase);
  const applicableRules = (allRules ?? []).filter(
    (r) => r.client_id === null || r.client_id === clientId,
  );
  const vendorRulesText = applicableRules
    .map((r) => `${r.vendor_match}: ${r.rule_text}`)
    .join("\n");

  const { data: contactRows } = await listContactsForClient(supabase, clientId);
  const contacts: ContactCandidate[] = (contactRows ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    vat_id: c.vat_id,
    iban: c.iban,
    tax_number: c.tax_number,
    country_code: c.country_code,
    role_vendor: c.role_vendor,
  }));
  const { data: aliasRows } = await listContactAliasesForClient(supabase, clientId);
  const aliases = (aliasRows ?? []).map((a) => ({
    contactId: a.contact_id,
    aliasNorm: a.alias_norm,
  }));
  const ownIbans = new Set((client.own_ibans ?? []).map((i) => i.replace(/\s/g, "").toUpperCase()));

  const { data: pricingRows } = await listModelPricing(supabase);
  const pricing = new Map<string, ModelPricing>(
    (pricingRows ?? []).map((p) => [
      p.model,
      {
        inputUsdPerMillion: p.input_usd_per_million,
        outputUsdPerMillion: p.output_usd_per_million,
      },
    ]),
  );

  const categoryArgs = {
    ownVat: client.own_vat_id ?? "",
    categories: outgoCategories.map((c) => ({ id: c.id, name: c.name, groupName: c.group_name })),
    zuPruefenUuid: zuPruefenId,
  };
  // Combined-extraction call (Claude — extraction hasn't run yet, so no
  // vendor is known to filter by) still gets every rule baked
  // into its cached block, unchanged. categorizeOnlyPrompt does NOT — Tier
  // C injects only the matching vendor's rule(s) per voucher instead (see
  // buildVendorRuleBlock at the call site below).
  const combinedPrompt = buildCachedPromptParts({ ...categoryArgs, vendorRulesText });
  const categorizeOnlyPrompt = buildCategorizeOnlyPromptParts(categoryArgs);
  const validCategoryIds = new Set(outgoCategories.map((c) => c.id));
  validCategoryIds.add(zuPruefenId);

  log.info("setup", "Konfiguration geladen", {
    claudeModel,
    enabledOutgoCategories: outgoCategories.length,
    contacts: contacts.length,
    aliases: aliases.length,
    vendorRules: applicableRules.length,
  });

  let allVouchers;
  try {
    allVouchers = await fetchUncheckedVouchers(apiKey);
    log.info("fetch_vouchers", `${allVouchers.length} offene Belege gefunden`, {
      count: allVouchers.length,
    });
  } catch (e) {
    return fail(
      `Beleg-Liste konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`,
      errorDetail(e),
    );
  }

  const vouchers = allVouchers.slice(0, maxVouchers);
  const hasMore = allVouchers.length > vouchers.length;
  if (hasMore) {
    log.info(
      "fetch_vouchers",
      `Verarbeite ${vouchers.length} von ${allVouchers.length} — Rest folgt im nächsten Batch`,
      { batchSize: vouchers.length, totalFound: allVouchers.length },
    );
  }

  let wasCancelled = false;
  for (const voucher of vouchers) {
    // Cooperative kill switch — checked once per voucher, not held from
    // the top of the function, so a cancellation requested mid-batch is
    // seen on the very next voucher. Can't interrupt a single
    // already-in-flight external API call (that's what the Gemini/Claude
    // fetch timeouts are for) — this only stops the run from *starting*
    // another one.
    const { data: cancelRow } = await getRunCancelRequested(supabase, runId);
    if (cancelRow?.cancel_requested) {
      log.info(
        "book",
        "Lauf durch Nutzer abgebrochen — verbleibende Belege werden nicht verarbeitet",
        {
          remaining: vouchers.length - items.length,
        },
      );
      wasCancelled = true;
      break;
    }

    const vlog = log.forVoucher(voucher.id);

    const { data: resetRow } = await getVoucherResetAt(supabase, clientId, voucher.id);
    const { data: recentItems } = await listRecentOutcomesForVoucher(
      supabase,
      clientId,
      voucher.id,
      CIRCUIT_BREAKER_THRESHOLD + 1,
      resetRow?.reset_at ?? undefined,
    );
    const recentOutcomes = (recentItems ?? []).map((r) => r.outcome);
    if (recentOutcomes[0] === "permanently_failed") {
      vlog.info("book", "Bereits dauerhaft blockiert — kein weiterer Versuch");
      pdfsSkipped++;
      continue;
    }
    let consecutiveFailures = 0;
    for (const outcome of recentOutcomes) {
      if (BOOKING_FAILURE_OUTCOMES.has(outcome)) consecutiveFailures++;
      else break;
    }
    if (consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      vlog.error(
        "book",
        `${consecutiveFailures}× in Folge fehlgeschlagen — dauerhaft blockiert, bitte manuell in Lexware prüfen`,
        { consecutiveFailures },
      );
      items.push({
        voucherId: voucher.id,
        outcome: "permanently_failed",
        errorDetail: `Nach ${consecutiveFailures} aufeinanderfolgenden Fehlversuchen dauerhaft blockiert`,
        tokensUsed: 0,
        inputTokens: 0,
        outputTokens: 0,
      });
      pdfsFailed++;
      continue;
    }

    try {
      await processVoucher({
        supabase,
        clientId,
        mode,
        apiKey,
        anthropicKey,
        claudeModel,
        client,
        zuPruefenId,
        ownNameNorm,
        ownIbans,
        contacts,
        aliases,
        outgoCategories,
        categorySplitAllowedLookup,
        categoryLookup,
        categoryGroupLookup,
        validCategoryIds,
        combinedPrompt,
        categorizeOnlyPrompt,
        applicableRules,
        pricing,
        voucher,
        vlog,
        items,
        pendingContacts,
        exceptions,
        onTokens: (input, output) => {
          tokensUsedTotal += input + output;
          tokensInputTotal += input;
          tokensOutputTotal += output;
        },
        onOutcome: (o) => {
          if (o === "booked") pdfsBooked++;
          else if (
            o === "failed_other" ||
            o === "failed_math_check" ||
            o === "failed_locked" ||
            o === "failed_parse_error" ||
            o === "failed_category" ||
            o === "unsupported_type"
          )
            pdfsFailed++;
          else pdfsSkipped++;
        },
      });
    } catch (e) {
      vlog.error("book", "Unbehandelter Fehler bei diesem Beleg — failed_other", errorDetail(e));
      items.push({
        voucherId: voucher.id,
        outcome: "failed_other",
        errorDetail: e instanceof Error ? e.message : String(e),
        tokensUsed: 0,
        inputTokens: 0,
        outputTokens: 0,
      });
      pdfsFailed++;
    }
  }

  const status: OrchestratorResult["status"] = wasCancelled
    ? "cancelled"
    : pdfsFailed > 0
      ? "completed_with_errors"
      : "completed";
  // A cancellation always finalizes the run, regardless of whether more
  // vouchers were technically waiting — the whole point is to stop, not
  // to have the client/cron continuation loop immediately call again.
  const effectiveHasMore = wasCancelled ? false : hasMore;
  log.info("report", `Lauf beendet: ${status}`, {
    status,
    pdfsBooked,
    pdfsSkipped,
    pdfsFailed,
    tokensUsedTotal,
  });

  try {
    await applyPipelineReport({
      clientId,
      runId,
      status,
      startedAt,
      finishedAt: new Date().toISOString(),
      stats: {
        pdfsFound: vouchers.length,
        pdfsBooked,
        pdfsSkipped,
        pdfsFailed,
        tokensUsedTotal,
        tokensInputTotal,
        tokensOutputTotal,
      },
      items,
      pendingContacts,
      exceptions,
      isFinalBatch: !effectiveHasMore,
    });
  } catch (e) {
    log.error("report", "Ergebnis-Report konnte nicht gespeichert werden", errorDetail(e));
  }

  // Best-effort contact mirror sync — only after the run's final status is
  // written above, never mid-run, never in parallel with booking calls. Only
  // on the last batch — an intermediate batch isn't "the run's final
  // status" yet, and re-syncing the full contact list on every one of N
  // batches would be pure waste. Sequential (awaited here, not
  // backgrounded) but internally timeout-guarded and fully
  // failure-isolated: it cannot change `status` or throw out of this
  // function. See contact-sync.server.ts.
  if (!effectiveHasMore) {
    await syncLexwareContactsAfterRun({ supabase, clientId, apiKey, log });
  }

  await log.flush();

  return {
    status,
    pdfsFound: vouchers.length,
    pdfsBooked,
    pdfsSkipped,
    pdfsFailed,
    hasMore: effectiveHasMore,
  };
}

type VoucherContext = {
  supabase: DB;
  clientId: string;
  /** "contacts_only": fetch + extract + contact match/new-vendor request
   * only — never reaches the duplicate check, categorisation, or booking.
   * Lets a client with a large backlog of unknown vendors get them ALL
   * into the New Vendors review queue in one pass, without spending a
   * second (categorize) model call or a Lexware PUT on any of them, and
   * without ever tripping the possible-duplicate guard (which only means
   * anything relative to an actual booking). */
  mode: "full" | "contacts_only";
  apiKey: string;
  anthropicKey: string;
  claudeModel: string;
  client: { name: string; own_vat_id: string | null; supervised: boolean };
  zuPruefenId: string;
  ownNameNorm: string;
  ownIbans: Set<string>;
  contacts: ContactCandidate[];
  aliases: Array<{ contactId: string; aliasNorm: string }>;
  outgoCategories: Array<{ id: string; name: string; group_name: string }>;
  categorySplitAllowedLookup: Map<string, boolean>;
  categoryLookup: Map<string, string>;
  categoryGroupLookup: Map<string, string>;
  validCategoryIds: Set<string>;
  combinedPrompt: ReturnType<typeof buildCachedPromptParts>;
  categorizeOnlyPrompt: ReturnType<typeof buildCategorizeOnlyPromptParts>;
  applicableRules: Array<{ vendor_match: string; rule_text: string }>;
  pricing: Map<string, ModelPricing>;
  voucher: { id: string };
  vlog: ItemLog;
  items: ReportPayload["items"];
  pendingContacts: ReportPayload["pendingContacts"];
  exceptions: ReportPayload["exceptions"];
  onTokens: (input: number, output: number) => void;
  onOutcome: (outcome: string) => void;
};

/** Everything from "download this one voucher's PDF" through "record the
 * result" — split out of the main loop purely for readability; still runs
 * inline, sequentially, same as before. */
async function processVoucher(ctx: VoucherContext): Promise<void> {
  const {
    supabase,
    clientId,
    mode,
    apiKey,
    anthropicKey,
    claudeModel,
    client,
    zuPruefenId,
    ownNameNorm,
    ownIbans,
    contacts,
    aliases,
    outgoCategories,
    categorySplitAllowedLookup,
    categoryLookup,
    categoryGroupLookup,
    validCategoryIds,
    combinedPrompt,
    categorizeOnlyPrompt,
    applicableRules,
    pricing,
    voucher,
    vlog,
    items,
    pendingContacts,
    exceptions,
    onTokens,
    onOutcome,
  } = ctx;

  // Per-model token/cost tracking — a voucher can spend tokens on Gemini
  // (extraction) AND Claude (categorization) in the same run, and they must
  // never be merged: each is billed at its own model's price. (Previously
  // every Gemini token was folded into a variable literally named
  // claudeTokensIn and reported as claudeModel — invisible to per-model
  // cost tracking and silently priced at Claude's rate. Fixed here.)
  const costItems: Array<{ model: string | null; inputTokens: number; outputTokens: number }> = [];
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  const addUsage = (model: string | null, input: number, output: number) => {
    if (input === 0 && output === 0) return;
    costItems.push({ model, inputTokens: input, outputTokens: output });
    totalTokensIn += input;
    totalTokensOut += output;
    onTokens(input, output);
  };
  // run_items.model_used is one column even though a voucher may have spent
  // tokens on two providers — Claude's name wins whenever any Claude tokens
  // were spent (it's the compliance-weighted call, per §7), else whichever
  // model actually ran, else undefined (a fully free ZUGFeRD+Tier-A/B voucher).
  const primaryModel = (): string | undefined => {
    if (costItems.some((c) => c.model === claudeModel)) return claudeModel;
    return costItems.find((c) => c.model)?.model ?? undefined;
  };
  const pushItem = (item: (typeof items)[number]) => {
    items.push(item);
    onOutcome(item.outcome);
  };

  vlog.info("voucher_detail", "Schritt 1: Beleg-Details laden");
  const detail = await getVoucherDetail(apiKey, voucher.id);
  if (detail.files.length === 0) {
    vlog.error("voucher_detail", "Beleg hat keine angehängte Datei — failed_other");
    pushItem({
      voucherId: voucher.id,
      outcome: "failed_other",
      errorDetail: "Beleg hat keine angehängte Datei",
      tokensUsed: 0,
      inputTokens: 0,
      outputTokens: 0,
    });
    return;
  }

  vlog.info("download", "Schritt 2: PDF herunterladen");
  const pdfBytes = await downloadVoucherFile(apiKey, detail.files[0]!.id);
  const pdfHash = await sha256Hex(pdfBytes);
  vlog.info("download", `PDF heruntergeladen (${pdfBytes.length} Bytes)`, {
    pdfHash: pdfHash.slice(0, 12),
  });

  // ── Stage 1 dedupe + Stage 2 extraction cascade ─────────────────────────
  let inv: InvoiceData;
  let extractionSource: "zugferd" | "claude" | "cached";
  let flags: string[] = [];
  let categoryGroupHint: string | null = null;
  let billKind = "";
  let claudeCategoryGuess: CategoryDecision | null = null;
  let vendorCountryHint: string | null = null;

  const { data: cachedExtraction } = await supabase
    .from("voucher_extractions")
    .select("*")
    .eq("client_id", clientId)
    .eq("pdf_hash", pdfHash)
    .maybeSingle();

  if (cachedExtraction) {
    vlog.info(
      "claude",
      "Stufe 2: bereits extrahiert (pdf_hash-Cache-Treffer) — kein erneuter Aufruf",
      { source: cachedExtraction.source },
    );
    const cached = cachedExtraction.extracted as unknown as InvoiceData & {
      flags?: string[];
      vendorCountry?: string | null;
    };
    inv = cached;
    extractionSource = "cached";
    flags = cachedExtraction.flags ?? [];
    categoryGroupHint = cachedExtraction.category_group;
    billKind = cachedExtraction.bill_kind ?? "";
    vendorCountryHint = cached.vendorCountry ?? null;
  } else {
    const extracted = await extractInvoice({
      pdfBytes,
      apiKey,
      anthropicKey,
      claudeModel,
      ownVat: client.own_vat_id ?? "",
      combinedPrompt,
      validCategoryIds,
      zuPruefenId,
      categoryLookup,
      aliasToId: combinedPrompt.aliasToId,
      vlog,
    });
    inv = extracted.invoice;
    extractionSource = extracted.source;
    flags = extracted.flags;
    categoryGroupHint = extracted.categoryGroup;
    billKind = extracted.billKind;
    vendorCountryHint = extracted.vendorCountry;
    claudeCategoryGuess = extracted.claudeCategoryGuess;
    addUsage(extracted.model, extracted.inputTokens, extracted.outputTokens);

    // Self-exclusion (§3 Stage 3 rule 5): one retry with an explicit hint if
    // the "vendor" turned out to be the client itself.
    const selfCheck = checkSelfExclusion({
      extractedVat: inv.vatId,
      extractedIban: inv.iban,
      extractedName: inv.vendorName,
      ownVat: client.own_vat_id ?? "",
      ownIbans,
      ownNameNorm,
    });
    if (selfCheck.isSelfMatch && extractionSource !== "zugferd") {
      vlog.warn(
        "parse",
        `Selbstbezug erkannt (${selfCheck.reason}) — einmaliger Wiederholungsversuch`,
        {},
      );
      const retry = await extractInvoice({
        pdfBytes,
        apiKey,
        anthropicKey,
        claudeModel,
        ownVat: client.own_vat_id ?? "",
        combinedPrompt,
        validCategoryIds,
        zuPruefenId,
        categoryLookup,
        aliasToId: combinedPrompt.aliasToId,
        vlog,
        selfExclusionHint: client.name,
      });
      addUsage(retry.model, retry.inputTokens, retry.outputTokens);
      const retryCheck = checkSelfExclusion({
        extractedVat: retry.invoice.vatId,
        extractedIban: retry.invoice.iban,
        extractedName: retry.invoice.vendorName,
        ownVat: client.own_vat_id ?? "",
        ownIbans,
        ownNameNorm,
      });
      if (retryCheck.isSelfMatch) {
        vlog.error("parse", "Selbstbezug bestätigt nach Wiederholung — self_match", {});
        pushItem({
          voucherId: voucher.id,
          outcome: "self_match",
          errorDetail: retryCheck.reason ?? undefined,
          tokensUsed: totalTokensIn + totalTokensOut,
          inputTokens: totalTokensIn,
          outputTokens: totalTokensOut,
          model: primaryModel(),
        });
        return;
      }
      inv = retry.invoice;
      extractionSource = retry.source;
      flags = retry.flags;
      claudeCategoryGuess = retry.claudeCategoryGuess;
    } else if (selfCheck.isSelfMatch) {
      vlog.error(
        "parse",
        "Selbstbezug in ZUGFeRD-Daten — deterministisch, kein Wiederholungsversuch möglich",
        {},
      );
      pushItem({
        voucherId: voucher.id,
        outcome: "self_match",
        errorDetail: selfCheck.reason ?? undefined,
        tokensUsed: 0,
        inputTokens: 0,
        outputTokens: 0,
      });
      return;
    }

    // Cache the extraction regardless of source, so a re-scanned duplicate
    // upload never triggers another model call.
    await supabase
      .from("voucher_extractions")
      .insert({
        client_id: clientId,
        lexware_voucher_id: voucher.id,
        pdf_hash: pdfHash,
        source: extractionSource,
        extracted: { ...inv, vendorCountry: vendorCountryHint } as unknown as Json,
        category_group: categoryGroupHint,
        bill_kind: billKind,
        flags,
        model: extracted.model,
        input_tokens: extracted.inputTokens,
        output_tokens: extracted.outputTokens,
      })
      .then(({ error }) => {
        if (error)
          vlog.warn("claude", "Extraktions-Cache konnte nicht gespeichert werden", {
            error: error.message,
          });
      });
  }

  if (!inv.invoiceNumber && extractionSource !== "cached") {
    vlog.error("parse", "Keine Rechnungsnummer extrahiert — failed_other");
    pushItem({
      voucherId: voucher.id,
      vendorName: inv.vendorName ?? undefined,
      outcome: "failed_other",
      errorDetail: "Keine Rechnungsnummer gefunden",
      tokensUsed: totalTokensIn + totalTokensOut,
      inputTokens: totalTokensIn,
      outputTokens: totalTokensOut,
      model: primaryModel(),
    });
    return;
  }

  // ── Stage 3: identify vendor ─────────────────────────────────────────────
  const vendorCountry = vendorCountryFromVat(inv.vatId, vendorCountryHint);
  const lookup = lookupContactDebug(
    {
      vendorName: inv.vendorName,
      iban: inv.iban,
      vatId: inv.vatId,
      taxNumber: inv.taxNumber,
      country: vendorCountry === "UNKNOWN" ? null : vendorCountry,
    },
    contacts,
    aliases,
    client.own_vat_id ?? "",
    ownIbans,
    ownNameNorm,
  );
  vlog.info(
    "contact",
    lookup.contactId
      ? `Kontakt gefunden via ${lookup.method}`
      : lookup.borderline
        ? "Grenzfall — Rückfrage nötig"
        : "Kein Kontakt gefunden",
    { method: lookup.method, score: lookup.bestNameScore, borderline: lookup.borderline },
  );

  let contactId = lookup.contactId;
  if (!contactId && lookup.borderline) {
    const candidate = contacts.find((c) => c.id === lookup.borderline!.contactId);
    const same = await disambiguateSameEntity({
      apiKey: anthropicKey,
      model: claudeModel,
      a: { name: inv.vendorName ?? "", country: vendorCountry },
      b: {
        name: candidate?.name ?? lookup.borderline.name,
        country: candidate?.country_code ?? null,
      },
    });
    addUsage(claudeModel, same.inputTokens, same.outputTokens);
    if (same.sameEntity) {
      contactId = lookup.borderline.contactId;
      vlog.info("contact", "Rückfrage bestätigt: gleiche Entität — Alias gelernt", {});
      await insertContactAlias(supabase, {
        clientId,
        contactId,
        aliasNorm: normName(inv.vendorName),
        source: "ai",
      });
    } else {
      vlog.info(
        "contact",
        "Rückfrage: unterschiedliche Entitäten — als neuer Lieferant behandelt",
        {},
      );
    }
  }

  if (!contactId) {
    const gate = minimumDataGate({
      legalName: inv.vendorName,
      vatId: inv.vatId,
      taxNumber: inv.taxNumber,
      ownName: client.name,
      kleinunternehmer: flags.includes("kleinunternehmer_19UStG"),
    });
    if (!gate.ok) {
      vlog.warn(
        "contact",
        `Mindestdaten-Prüfung fehlgeschlagen — insufficient_data: ${gate.reason}`,
        {},
      );
      pushItem({
        voucherId: voucher.id,
        vendorName: inv.vendorName ?? undefined,
        outcome: "insufficient_data",
        errorDetail: gate.reason,
        tokensUsed: totalTokensIn + totalTokensOut,
        inputTokens: totalTokensIn,
        outputTokens: totalTokensOut,
        model: primaryModel(),
      });
      if (!inv.vatId)
        exceptions.push({
          type: "missing_vat_id",
          summary: `Keine USt-IdNr. für "${inv.vendorName ?? "unbekannt"}" gefunden`,
        });
      return;
    }
    const dedupeKey = computeDedupeKey({
      vatId: inv.vatId,
      iban: inv.iban,
      name: inv.vendorName ?? "",
    });
    const { data: existingRequest } = await findPendingCreationRequestByDedupeKey(
      supabase,
      clientId,
      dedupeKey,
    );
    if (existingRequest) {
      await appendVoucherToCreationRequest(supabase, existingRequest.id, [
        ...existingRequest.voucher_ids,
        voucher.id,
      ]);
      vlog.info("contact", "Zu bestehender Lieferanten-Anfrage hinzugefügt (dedupe)", {
        dedupeKey,
      });
    } else {
      await insertCreationRequest(supabase, {
        clientId,
        dedupeKey,
        voucherIds: [voucher.id],
        extractionIds: [],
        proposedProfile: {
          name: inv.vendorName,
          vatId: inv.vatId,
          taxNumber: inv.taxNumber,
          iban: inv.iban,
          country: vendorCountry,
        } as unknown as Json,
        validation: {
          vatFormatValid: vatIdFormatValid(inv.vatId),
          ibanChecksumValid: ibanChecksumValid(inv.iban),
        } as unknown as Json,
      });
      vlog.info("contact", "Neue Lieferanten-Anfrage angelegt — wartet auf Freigabe", {
        dedupeKey,
      });
    }
    if (inv.vendorName) pendingContacts.push({ vendorName: inv.vendorName, invoiceCount: 1 });
    pushItem({
      voucherId: voucher.id,
      vendorName: inv.vendorName ?? undefined,
      outcome: "blocked_contact",
      errorDetail: "Neuer Lieferant — wartet auf Freigabe",
      tokensUsed: totalTokensIn + totalTokensOut,
      inputTokens: totalTokensIn,
      outputTokens: totalTokensOut,
      model: primaryModel(),
    });
    return;
  }

  // Enrichment diff — non-blocking, booking continues either way.
  const localContact = contacts.find((c) => c.id === contactId);
  if (localContact) {
    const diffs = computeEnrichmentDiff(
      {
        vatId: localContact.vat_id,
        iban: localContact.iban,
        taxNumber: localContact.tax_number ?? null,
      },
      { vatId: inv.vatId, iban: inv.iban, taxNumber: inv.taxNumber },
    );
    if (diffs.length > 0) {
      const valuesHash = hashEnrichmentValues(diffs);
      const { data: existingSuggestion } = await findPendingEnrichment(
        supabase,
        clientId,
        contactId,
        valuesHash,
      );
      if (existingSuggestion) {
        await bumpEnrichmentEvidence(
          supabase,
          existingSuggestion.id,
          existingSuggestion.evidence_count + 1,
          [...existingSuggestion.source_voucher_ids, voucher.id],
        );
      } else {
        await insertEnrichmentSuggestion(supabase, {
          clientId,
          contactId,
          diff: diffs as unknown as Json,
          sourceVoucherIds: [voucher.id],
          valuesHash,
        });
      }
      vlog.info(
        "contact",
        `${diffs.length} Anreicherungsvorschlag/-vorschläge erfasst (nicht blockierend)`,
        {},
      );
    }
  }

  // Contacts-only run: the contact is known (or was just requested above,
  // which already returned) — stop here on purpose. Never runs the
  // duplicate-booking guard below (meaningless without an actual booking),
  // never spends a second model call on categorisation, never touches
  // Lexware at all beyond the read-only fetch already done upstream.
  if (mode === "contacts_only") {
    vlog.info("contact", "Kontakt bekannt — contacts-only Lauf, keine Buchung", {});
    pushItem({
      voucherId: voucher.id,
      vendorName: inv.vendorName ?? undefined,
      contactId,
      outcome: "contact_checked",
      tokensUsed: totalTokensIn + totalTokensOut,
      inputTokens: totalTokensIn,
      outputTokens: totalTokensOut,
      model: primaryModel(),
    });
    return;
  }

  // ── Stage 4 guard: duplicate invoice ────────────────────────────────────
  const { data: duplicate } = await findBookedDuplicate(supabase, clientId, contactId, {
    invoiceNumber: inv.invoiceNumber,
    totalGross: inv.totalGross,
    issueDate: inv.invoiceDate,
  });
  if (duplicate) {
    vlog.warn(
      "category",
      "Möglicherweise bereits gebucht (gleiche Rechnungsnummer/Betrag+Datum) — possible_duplicate",
      {},
    );
    pushItem({
      voucherId: voucher.id,
      vendorName: inv.vendorName ?? undefined,
      contactId,
      invoiceNumber: inv.invoiceNumber ?? undefined,
      outcome: "possible_duplicate",
      tokensUsed: totalTokensIn + totalTokensOut,
      inputTokens: totalTokensIn,
      outputTokens: totalTokensOut,
      model: primaryModel(),
    });
    return;
  }

  // ── Stage 4: categorise (tiers) ──────────────────────────────────────────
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
    billKind: billKind || (inv.categorySuggestion ?? "unknown"),
    vatTreatment,
    categoryGroup: categoryGroupHint,
    amount: inv.totalGross,
    flags,
    enabledCategoryIds: validCategoryIds,
  });
  vlog.info(
    "category",
    `Tier-Entscheidung: ${decision.tier}`,
    decision.tier === "claude" ? { reason: decision.reason } : { categoryId: decision.categoryId },
  );

  let categoryId: string;
  let categoryName: string;
  let classificationTier: "pattern" | "vendor_dominant" | "claude" | "human" = "claude";
  let needsSupervisedReview = false;
  let blockedReason: string | null = null;

  if (decision.tier === "pattern" || decision.tier === "vendor_dominant") {
    categoryId = decision.categoryId;
    categoryName = categoryLookup.get(categoryId) ?? "Zu prüfen";
    classificationTier = decision.tier;
  } else {
    let catDecision = claudeCategoryGuess;
    if (!catDecision) {
      vlog.info("claude", "Tier C: Claude-Kategorisierung (kompakter Aufruf, kein PDF erneut)", {});
      const userPrompt = buildCategorizeUserPrompt({
        vendorName: inv.vendorName,
        legalForm: null,
        vendorCountry,
        vatTreatment,
        description: inv.categorySuggestion ?? billKind,
        billKind: billKind || "unknown",
        // Real per-rate-group content from extraction, not an empty array —
        // this is what lets the category decision reason about what was
        // actually bought instead of guessing from one squashed sentence.
        lineItems: inv.taxItems
          .filter((t) => t.description)
          .map((t) => ({ desc: t.description!, net: t.net, rate: t.rate })),
        totalGross: inv.totalGross,
        flags,
        categoryGroupHint,
        priorCategories: [],
      });
      // Resolved contact name, not the raw PDF-extracted vendorName — the
      // former is stable per vendor (one canonical name in Lexware), the
      // latter varies invoice to invoice ("Deutsche Post AG" vs "Deutsche
      // Post" vs "DP AG"), which would make rule matching unreliable.
      // localContact was already resolved above (Stage 3); fall back to
      // the raw name only if that lookup came up empty.
      const resolvedContactName = localContact?.name ?? inv.vendorName ?? "";
      const vendorRuleBlock = buildVendorRuleBlock(resolvedContactName, applicableRules);
      const systemBlocksForThisCall = vendorRuleBlock
        ? [...categorizeOnlyPrompt.systemBlocks, { type: "text" as const, text: vendorRuleBlock }]
        : categorizeOnlyPrompt.systemBlocks;
      const catRes = await callClaudeText({
        apiKey: anthropicKey,
        model: claudeModel,
        system: systemBlocksForThisCall,
        prompt: userPrompt,
        onRetry: logClaudeRetry(vlog),
      });
      addUsage(claudeModel, catRes.inputTokens, catRes.outputTokens);
      try {
        catDecision = parseCategoryJson(
          catRes.text,
          categorizeOnlyPrompt.aliasToId,
          validCategoryIds,
          zuPruefenId,
          categoryLookup,
        );
      } catch (e) {
        vlog.error("claude", "Tier-C-Antwort war kein gültiges JSON — failed_parse_error", {
          raw: catRes.text.slice(0, 300),
          ...errorDetail(e),
        });
        pushItem({
          voucherId: voucher.id,
          vendorName: inv.vendorName ?? undefined,
          contactId,
          outcome: "failed_parse_error",
          tokensUsed: totalTokensIn + totalTokensOut,
          inputTokens: totalTokensIn,
          outputTokens: totalTokensOut,
          model: primaryModel(),
        });
        return;
      }
    }
    categoryId = catDecision.categoryId;
    categoryName = catDecision.categoryName;
    classificationTier = "claude";

    const firstEver = patterns.length === 0;
    const tierDTriggered =
      catDecision.needsHuman ||
      catDecision.confidence < 0.6 ||
      (firstEver && (flags.includes("reverse_charge_text") || flags.includes("foreign_vendor")));
    if (tierDTriggered || client.supervised) {
      needsSupervisedReview = true;
      blockedReason = tierDTriggered
        ? `Tier D: ${catDecision.reason || "niedrige Konfidenz"} (${catDecision.confidence})`
        : "Supervised-Modus: Freigabe erforderlich";
    }

    // Write-back happens regardless of the review gate (§5.2) — the cache
    // learns from the decision even while a human still confirms booking.
    await upsertPattern(supabase, {
      clientId,
      contactId,
      billKind: billKind || "unknown",
      vatTreatment,
      categoryId,
      categoryGroup: categoryGroupLookup.get(categoryId) ?? null,
      descriptionTerms: billKind || null,
      amount: inv.totalGross,
      source: "ai",
      flags,
    });
  }

  // Pattern-cache picks (Tier A/B) can go stale if a category was removed
  // from posting_categories after the pattern was learned — Claude's own
  // picks are already constrained to categoryLookup's current keys at parse
  // time (parseCategoryJson), so this mainly guards Tier A/B. Catching a
  // categoryId Lexware would 406 on here — falling back to the safe "Zu
  // prüfen" bucket — beats sending a guaranteed-to-fail PUT.
  if (categoryId !== zuPruefenId && !categoryLookup.has(categoryId)) {
    vlog.warn(
      "category",
      `Kategorie-ID nicht mehr lokal bekannt (${categoryId}) — Fallback auf Zu prüfen`,
      { categoryId, tier: classificationTier },
    );
    categoryId = zuPruefenId;
    categoryName = categoryLookup.get(zuPruefenId) ?? "Zu prüfen";
  }

  if (needsSupervisedReview) {
    vlog.warn("category", `Zur Prüfung markiert: ${blockedReason}`, {});
    pushItem({
      voucherId: voucher.id,
      vendorName: inv.vendorName ?? undefined,
      contactId,
      categoryId,
      categoryName,
      invoiceNumber: inv.invoiceNumber ?? undefined,
      issueDate: inv.invoiceDate ?? undefined,
      totalGross: inv.totalGross ?? undefined,
      tier: classificationTier,
      outcome: "pending_review",
      blockedReason: blockedReason ?? undefined,
      tokensUsed: totalTokensIn + totalTokensOut,
      inputTokens: totalTokensIn,
      outputTokens: totalTokensOut,
      model: primaryModel(),
    });
    return;
  }

  // ── Stage 5/6: validate + book ───────────────────────────────────────────
  let isCreditNote = false;
  if (inv.totalGross != null && inv.totalGross < 0) {
    isCreditNote = true;
    inv.totalGross = Math.abs(inv.totalGross);
    inv.totalTax = inv.totalTax != null ? Math.abs(inv.totalTax) : 0;
    inv.taxItems = inv.taxItems.map((t) => ({
      ...t,
      gross: Math.abs(t.gross),
      net: Math.abs(t.net),
      tax: Math.abs(t.tax),
    }));
  }
  const { ok: mathOk, reason: mathReason } = mathCheck(inv);

  // Never trust a cached UUID at the moment of booking — Lexware issues a
  // brand-new UUID whenever a category is deleted/recreated, even with the
  // exact same name (e.g. "Porto und Versand"), so the local mirror check
  // above (which only catches a category deleted from *our* copy) isn't
  // enough. Resolve the live UUID by name right here, for every voucher
  // that actually reaches a PUT, regardless of which tier picked the
  // category — including "Zu prüfen" itself, which is just as capable of
  // going stale as any other category. Supervised-review vouchers skip this
  // (they return before this point) since resumeAndBookVoucher re-resolves
  // live again at approval time anyway — no point paying for it twice.
  let liveCategoryId: string | null = null;
  let categoryFetchFailed = false;
  try {
    liveCategoryId = await getCategoryUuidByName(apiKey, categoryName);
  } catch (e) {
    categoryFetchFailed = true;
    vlog.warn(
      "category",
      "Live-Kategorienabruf fehlgeschlagen — versuche 'Zu prüfen' erneut",
      errorDetail(e),
    );
  }

  if (liveCategoryId) {
    if (liveCategoryId !== categoryId) {
      vlog.info("category", `Kategorie-UUID live aufgelöst: "${categoryName}"`, {
        cachedId: categoryId,
        liveId: liveCategoryId,
      });
    }
    categoryId = liveCategoryId;
  } else {
    // Either the name genuinely doesn't exist in Lexware right now, or the
    // live fetch itself just failed (network/API down) — either way, never
    // fall back to the stale cached categoryId. Try one more fresh lookup
    // for "Zu prüfen"; if that also comes up empty, fail this voucher
    // cleanly instead of guessing — never crash the run.
    if (!categoryFetchFailed) {
      vlog.warn(
        "category",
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
      vlog.error("category", "Live-Abruf für 'Zu prüfen' ebenfalls fehlgeschlagen", errorDetail(e));
    }
    if (!liveZuPruefenId) {
      const errMsg = zuPruefenFetchFailed
        ? "Live-Kategorienabruf für 'Zu prüfen' fehlgeschlagen (Lexware nicht erreichbar?)"
        : "Weder die AI-Kategorie noch 'Zu prüfen' konnten live in Lexware gefunden werden";
      vlog.error("category", `${errMsg} — Buchung abgebrochen`, {});
      pushItem({
        voucherId: voucher.id,
        vendorName: inv.vendorName ?? undefined,
        contactId,
        categoryId,
        categoryName,
        outcome: "failed_category",
        errorDetail: errMsg,
        tier: classificationTier,
        tokensUsed: totalTokensIn + totalTokensOut,
        inputTokens: totalTokensIn,
        outputTokens: totalTokensOut,
        model: primaryModel(),
      });
      return;
    }
    categoryId = liveZuPruefenId;
    categoryName = "Zu prüfen";
  }

  // Pfand/Leergut lines (categoryHint: "deposit") book to "Durchlaufende
  // Posten" instead of the invoice's main category — resolved live, same
  // as every other category, but only when this invoice actually has one
  // (skips the extra throttled Lexware call on every other voucher).
  let durchlaufendePostenCategoryId: string | undefined;
  if (inv.taxItems.some((t) => t.categoryHint === "deposit")) {
    try {
      durchlaufendePostenCategoryId =
        (await getCategoryUuidByName(apiKey, "Durchlaufende Posten")) ?? undefined;
      if (!durchlaufendePostenCategoryId) {
        vlog.warn(
          "category",
          "Pfand/Leergut erkannt, aber Kategorie 'Durchlaufende Posten' nicht in Lexware gefunden — Position bleibt in der Hauptkategorie",
          {},
        );
      }
    } catch (e) {
      vlog.warn(
        "category",
        "Live-Abruf für 'Durchlaufende Posten' fehlgeschlagen — Position bleibt in der Hauptkategorie",
        errorDetail(e),
      );
    }
  }

  // Mixed-rate split booking is unconditional (buildUpdatePayload always
  // emits one line per distinct rate) — this only decides whether those
  // lines can share categoryId, by asking Lexware's own split_allowed flag,
  // with an opportunistic same-family sibling lookup as the fallback.
  const distinctInvoiceRates = new Set(inv.taxItems.map((t) => Math.round(t.rate)));
  const splitAllowedForCategory =
    distinctInvoiceRates.size > 1 ? categorySplitAllowedLookup.get(categoryId) : undefined;
  const rateCategoryOverrides =
    splitAllowedForCategory === false
      ? findRateCategorySiblings(outgoCategories, categoryName)
      : undefined;

  const payload = buildUpdatePayload({
    inv,
    contactId,
    categoryId,
    categoryName,
    mathOk,
    mathReason,
    isCreditNote,
    zuPruefenCategoryId: zuPruefenId,
    durchlaufendePostenCategoryId,
    splitAllowedForCategory,
    rateCategoryOverrides,
  });

  vlog.info("book", "PUT an Lexware", { payload: payload as unknown as Record<string, unknown> });
  try {
    await updateVoucherFull(apiKey, voucher.id, payload);
  } catch (e) {
    // Last-resort safety net, not the primary defense anymore — the live
    // getCategoryUuidByName resolve right before buildUpdatePayload above
    // should already prevent this 406 in the normal case. This only fires
    // on a genuine race (the category got deleted/recreated again in the
    // gap between that live GET and this PUT) or if the live resolve above
    // itself failed and silently fell through to a stale id. Keeps the
    // same retry-once-then-repair-the-cache behavior either way.
    if (e instanceof LexwareCategoryNotFoundError) {
      // Our *local* posting_categories copy can be just as stale as the
      // cached decision, so resolve against LIVE Lexware first (and refresh
      // the local table while we're at it), then fall back to the local
      // lookup, then to "Zu prüfen" so the voucher still gets booked.
      let freshId: string | null = null;
      // zuPruefenId (client.zu_pruefen_category_id) can be just as stale as
      // the original categoryId — it's only ever set once, at credential-
      // save time, and never refreshed after (see syncCategories' own
      // zu_pruefen self-heal for the same problem elsewhere). Resolve the
      // *live* "Zu prüfen" id here too instead of trusting that stored
      // value blindly, so the fallback itself can't be the thing that 406s.
      let livePruefenId: string = zuPruefenId;
      let remote: Awaited<ReturnType<typeof fetchLexwarePostingCategories>> = [];
      try {
        remote = await fetchLexwarePostingCategories(apiKey);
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
          const want = (categoryName ?? "").trim().toLowerCase();
          freshId = remote.find((c) => c.name.trim().toLowerCase() === want)?.id ?? null;
          livePruefenId =
            remote.find((c) => c.name.trim().toLowerCase() === "zu prüfen")?.id ?? zuPruefenId;
        }
      } catch (syncErr) {
        vlog.warn("book", "Kategorien-Neusynchronisierung fehlgeschlagen", errorDetail(syncErr));
      }
      if (!freshId && categoryName) {
        const { data: fresh } = await getPostingCategoryByName(supabase, categoryName);
        freshId = fresh?.id ?? null;
      }
      let retryName = categoryName;
      if (!freshId || freshId === categoryId) {
        freshId = livePruefenId;
        retryName = "Zu prüfen";
      }
      // No "if freshId === categoryId, give up" guard here anymore — that
      // used to skip the retry outright whenever the voucher was already
      // pointed at a stale zuPruefenId (freshId ending up equal to the
      // original categoryId in that exact case), instead of trying the
      // now-live-resolved id. Let the retry actually run; its own try/catch
      // below is what decides success or a real, visible failure.

      vlog.warn("book", `Kategorie-ID veraltet — erneuter Versuch mit "${retryName}"`, {
        staleCategoryId: categoryId,
        newCategoryId: freshId,
      });
      const staleCategoryId = categoryId;
      categoryId = freshId;
      categoryName = retryName;
      // categoryId just changed to a live-refetched id that may not be in
      // categorySplitAllowedLookup's original snapshot — re-derive from the
      // just-synced `remote` list (same source) when available; best-effort
      // only, this retry path is already a rare edge case.
      const retrySplitAllowedForCategory =
        distinctInvoiceRates.size > 1
          ? remote.find((c) => c.id === categoryId)?.splitAllowed
          : undefined;
      const retryRateCategoryOverrides =
        retrySplitAllowedForCategory === false
          ? findRateCategorySiblings(remote, categoryName)
          : undefined;
      const retryPayload = buildUpdatePayload({
        inv,
        contactId,
        categoryId,
        categoryName,
        mathOk,
        mathReason,
        isCreditNote,
        zuPruefenCategoryId: zuPruefenId,
        durchlaufendePostenCategoryId,
        splitAllowedForCategory: retrySplitAllowedForCategory,
        rateCategoryOverrides: retryRateCategoryOverrides,
      });
      try {
        await updateVoucherFull(apiKey, voucher.id, retryPayload);
      } catch (retryErr) {
        // Even the live-resolved fallback (including "Zu prüfen" itself)
        // 406'd — a real, distinct failure mode from the original stale-id
        // case, so it gets its own outcome instead of falling through to
        // the generic per-voucher catch as an undifferentiated failed_other.
        vlog.error(
          "book",
          "Wiederholung mit korrigierter Kategorie ebenfalls fehlgeschlagen",
          errorDetail(retryErr),
        );
        pushItem({
          voucherId: voucher.id,
          vendorName: inv.vendorName ?? undefined,
          contactId,
          categoryId,
          categoryName,
          outcome: "failed_category",
          errorDetail: retryErr instanceof Error ? retryErr.message : String(retryErr),
          tier: classificationTier,
          tokensUsed: totalTokensIn + totalTokensOut,
          inputTokens: totalTokensIn,
          outputTokens: totalTokensOut,
          model: primaryModel(),
        });
        return;
      }
      // Repair the caches that produced the stale id.
      await supabase
        .from("booking_patterns")
        .update({ category_id: categoryId })
        .eq("client_id", clientId)
        .eq("category_id", staleCategoryId)
        .then(({ error }) => {
          if (error)
            vlog.warn("book", "Muster-Cache-Update fehlgeschlagen", {
              error: error.message,
            });
        });
      const cachedJson = JSON.stringify(cachedExtraction?.extracted ?? null);
      if (cachedExtraction?.id && cachedJson.includes(staleCategoryId)) {
        await supabase
          .from("voucher_extractions")
          .update({
            extracted: JSON.parse(
              cachedJson.split(staleCategoryId).join(categoryId),
            ) as unknown as Json,
          })
          .eq("id", cachedExtraction.id)
          .then(({ error }) => {
            if (error)
              vlog.warn("book", "Extraktions-Cache-Update fehlgeschlagen", {
                error: error.message,
              });
          });
      }
      vlog.info("book", "Wiederholung mit korrigierter Kategorie erfolgreich ✓", {
        categoryId,
      });
    } else if (e instanceof LexwareVoucherLockedError) {
      pushItem({
        voucherId: voucher.id,
        vendorName: inv.vendorName ?? undefined,
        contactId,
        categoryId,
        categoryName,
        outcome: "failed_locked",
        errorDetail: e.message,
        tier: classificationTier,
        tokensUsed: totalTokensIn + totalTokensOut,
        inputTokens: totalTokensIn,
        outputTokens: totalTokensOut,
        model: primaryModel(),
      });
      return;
    } else {
      throw e;
    }
  }

  // ── Attach the source PDF to the now-booked voucher ─────────────────────
  // Cosmetic only — a failure here never affects the booking outcome, which
  // is already final by this point. MUST re-check against a fresh GET here,
  // not the `detail.files` snapshot from Step 1 (before the PUT above): per
  // Lexware's own voucher-update docs, omitting `files` on a PUT — which
  // updateVoucherFull always does — strips whatever file was already
  // attached, even though the voucher had one when `detail` was first
  // fetched. Trusting that stale snapshot meant this skipped re-attaching
  // on almost every booking (the voucher normally arrives with its source
  // file already attached from Lexware's own inbox/import), silently
  // leaving the now-booked voucher with no file at all. resumeAndBookVoucher
  // (resume-voucher.server.ts) already re-fetches for this exact reason —
  // this mirrors that.
  let filesAfterBooking = detail.files;
  try {
    filesAfterBooking = (await getVoucherDetail(apiKey, voucher.id)).files;
  } catch (e) {
    vlog.warn(
      "book",
      "Beleg-Status nach Buchung konnte nicht erneut geladen werden — PDF-Anhang wird dennoch versucht",
      errorDetail(e),
    );
    filesAfterBooking = [];
  }
  if (filesAfterBooking.length === 0) {
    try {
      await attachVoucherFile(apiKey, voucher.id, pdfBytes, `${voucher.id}.pdf`);
      vlog.info("book", "PDF an Lexware-Beleg angehängt ✓");
    } catch (e) {
      vlog.warn(
        "book",
        "PDF-Anhang an Lexware fehlgeschlagen (nicht kritisch — Beleg bleibt gebucht)",
        errorDetail(e),
      );
    }
  } else {
    vlog.info("book", "Beleg hat bereits eine angehängte Datei — kein erneuter Upload");
  }

  // Deliberately not uploaded to Supabase Storage — the PDF is already
  // attached to the Lexware voucher itself (above), which is the real
  // system of record for it. Nothing is kept on our end; the voucher
  // detail drawer and Approvals dialogs fetch the source document live
  // from Lexware, on demand, instead of reading a stored copy.
  const cost = computeCostUsd(costItems, pricing);
  vlog.info("book", "Gebucht ✓", { costUsd: cost.fullyPriced ? cost.costUsd : null });
  pushItem({
    voucherId: voucher.id,
    vendorName: inv.vendorName ?? undefined,
    contactId,
    categoryId,
    categoryName,
    invoiceNumber: inv.invoiceNumber ?? undefined,
    issueDate: inv.invoiceDate ?? undefined,
    totalGross: inv.totalGross ?? undefined,
    taxType: "gross",
    tier: classificationTier,
    outcome: "booked",
    tokensUsed: totalTokensIn + totalTokensOut,
    inputTokens: totalTokensIn,
    outputTokens: totalTokensOut,
    model: primaryModel(),
    costUsd: cost.fullyPriced ? cost.costUsd : undefined,
    ...(!mathOk ? { errorDetail: `Gebucht mit Hinweis: ${mathReason}` } : {}),
  });
  void outgoCategories; // kept in context for future use (e.g. group cross-checks)
}

type ExtractResult = {
  invoice: InvoiceData;
  source: "zugferd" | "claude";
  flags: string[];
  categoryGroup: string | null;
  billKind: string;
  vendorCountry: string | null;
  claudeCategoryGuess: CategoryDecision | null;
  /** The model these tokens actually belong to — null for ZUGFeRD (zero
   * tokens, no model call at all). Distinct from claudeModel: a "gemini"
   * source's tokens belong to Gemini, never to Claude, so they must never
   * be priced/labeled as a Claude call (see the bug this field fixes:
   * every Gemini token used to be silently merged into "claudeTokensIn"
   * and reported as claudeModel — invisible to per-model cost tracking). */
  model: string | null;
  inputTokens: number;
  outputTokens: number;
};

/** Stage 2 extraction cascade: ZUGFeRD (zero tokens) → Claude (extraction +
 * a category guess we can reuse for Tier C, avoiding a second Claude call).
 * Gemini was removed from this cascade — every non-ZUGFeRD voucher now
 * goes straight to Claude. */
async function extractInvoice(opts: {
  pdfBytes: Uint8Array;
  apiKey: string;
  anthropicKey: string;
  claudeModel: string;
  ownVat: string;
  combinedPrompt: ReturnType<typeof buildCachedPromptParts>;
  validCategoryIds: Set<string>;
  zuPruefenId: string;
  categoryLookup: Map<string, string>;
  aliasToId: Map<string, string>;
  vlog: ItemLog;
  selfExclusionHint?: string;
}): Promise<ExtractResult> {
  const zugferd = await tryZugferdExtraction(opts.pdfBytes);
  if (zugferd) {
    opts.vlog.info("claude", "Stufe 2: ZUGFeRD/XRechnung erkannt — 0 Tokens", {
      vendor: zugferd.invoice.vendorName,
    });
    return {
      invoice: zugferd.invoice,
      source: "zugferd",
      flags: zugferd.flags,
      categoryGroup: null,
      billKind: zugferd.invoice.categorySuggestion ?? "",
      vendorCountry: zugferd.vendorCountry,
      claudeCategoryGuess: null,
      model: null,
      inputTokens: 0,
      outputTokens: 0,
    };
  }

  const prompt = opts.selfExclusionHint
    ? `${opts.combinedPrompt.userPrompt}\n\nHINWEIS: Der vorherige Versuch identifizierte fälschlicherweise "${opts.selfExclusionHint}" (unser eigenes Unternehmen) als Lieferant. Der Lieferant ist der AUSSTELLER der Rechnung, nicht der Empfänger.`
    : opts.combinedPrompt.userPrompt;
  // Checkpoint before the call, not just after — without this, a slow/
  // rate-limited Claude call (its own retry ladder can run several
  // minutes) left the live progress panel showing the prior step
  // ("Downloading PDF") the entire time, making an in-progress call look
  // like a hung download instead of what it actually was.
  opts.vlog.info("claude", "Stufe 2: Claude Extraktion (PDF)", {});
  const { text, inputTokens, outputTokens } = await callClaudeWithPdf({
    apiKey: opts.anthropicKey,
    model: opts.claudeModel,
    system: opts.combinedPrompt.systemBlocks,
    prompt,
    onRetry: logClaudeRetry(opts.vlog),
    pdfBase64: bytesToBase64(opts.pdfBytes),
  });
  const json = JSON.parse(stripFences(text)) as ClaudeExtractedJson;
  const invoice = parseClaudeInvoice(json);
  let claudeCategoryGuess: CategoryDecision | null = null;
  try {
    claudeCategoryGuess = parseCategoryJson(
      text,
      opts.aliasToId,
      opts.validCategoryIds,
      opts.zuPruefenId,
      opts.categoryLookup,
    );
  } catch {
    // Extraction JSON parsed but category sub-fields didn't — Tier C will
    // just run its own lean call instead of reusing a guess.
  }
  return {
    invoice,
    source: "claude",
    flags: [],
    categoryGroup: json.category_group ?? null,
    billKind: json.category_suggestion ?? "",
    vendorCountry: null,
    claudeCategoryGuess,
    model: opts.claudeModel,
    inputTokens,
    outputTokens,
  };
}

/** One cheap "are these the same legal entity?" call for a borderline
 * name-similarity match (§3 Stage 3 step 6). */
export async function disambiguateSameEntity(opts: {
  apiKey: string;
  model: string;
  a: { name: string; country: string | null };
  b: { name: string; country: string | null };
}): Promise<{ sameEntity: boolean; inputTokens: number; outputTokens: number }> {
  const system: SystemBlock[] = [
    {
      type: "text",
      text: "You determine whether two company name strings refer to the same real-world legal entity. Answer only in JSON.",
    },
  ];
  const prompt = buildSameEntityPrompt(opts.a, opts.b);
  try {
    const res = await callClaudeText({
      apiKey: opts.apiKey,
      model: opts.model,
      system,
      prompt,
      maxTokens: 50,
    });
    const json = JSON.parse(stripFences(res.text)) as { same_entity?: boolean };
    return {
      sameEntity: Boolean(json.same_entity),
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
    };
  } catch {
    return { sameEntity: false, inputTokens: 0, outputTokens: 0 };
  }
}
