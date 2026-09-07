// Pipeline Lab — isolated per-step test harness for ONE sandbox client only.
//
// Every exported function here re-uses the exact same primitives the real
// pipeline uses (src/lib/pipeline-orchestrator.server.ts,
// src/lib/resume-voucher.server.ts) — it never re-implements extraction,
// tax math, categorization tiers, or contact matching. Those two files are
// NOT modified by this feature (only three pure, side-effect-free helpers
// in pipeline-orchestrator.server.ts had their visibility changed from
// module-private to exported — no logic changed there).
//
// HARD CONSTRAINT: every function below starts by checking clientId against
// SANDBOX_CLIENT_ID and throws immediately otherwise. This file must never
// be reachable for any other client.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/integrations/supabase/types";
import { decryptSecret } from "@/lib/crypto.server";
import { getCredentialApiKeyEncrypted, getClientById } from "@/lib/data/clients";
import { getEnabledCategoryIds, listPostingCategories } from "@/lib/data/categories";
import { getDefaultModels } from "@/lib/data/admin";
import { listVendorRules } from "@/lib/data/rules";
import { listContactsForClient, upsertContact } from "@/lib/data/contacts";
import {
  listContactAliasesForClient,
  insertContactAlias,
  findPendingCreationRequestByDedupeKey,
  insertCreationRequest,
  appendVoucherToCreationRequest,
  listPendingCreationRequests,
  getCreationRequestById,
  decideCreationRequest,
  findPendingEnrichment,
  insertEnrichmentSuggestion,
  bumpEnrichmentEvidence,
  listPendingEnrichments,
  getEnrichmentById,
  decideEnrichment,
} from "@/lib/data/identity";
import { listPatternsForContact } from "@/lib/data/booking-patterns";
import {
  findBookedDuplicate,
  listRunItems,
  getRunItemsByIds,
  updateRunItemOutcome,
  listRecentOutcomesForVoucher,
  getVoucherResetAt,
} from "@/lib/data/runs";
import {
  attachVoucherFile,
  getCategoryUuidByName,
  getVoucherDetail,
  downloadVoucherFile,
  fetchLexwarePostingCategories,
  fetchUncheckedVouchers,
  searchLexwareContactByVat,
  createLexwareVendorContact,
  updateLexwareVendorContact,
} from "@/lib/lexware.server";
import {
  normName,
  lookupContactDebug,
  type ContactCandidate,
} from "@/lib/pipeline-contacts.server";
import {
  buildVendorRuleBlock,
  buildCategorizeOnlyPromptParts,
  buildCategorizeUserPrompt,
  stripFences,
} from "@/lib/pipeline-prompt.server";
import {
  computeDedupeKey,
  computeEnrichmentDiff,
  hashEnrichmentValues,
  type EnrichmentField,
} from "@/lib/pipeline-identity";
import { vatIdFormatValid, ibanChecksumValid } from "@/lib/pipeline-validators";
import { tryZugferdExtraction } from "@/lib/zugferd.server";
import { callGeminiExtract, resolveGeminiApiKey, DEFAULT_GEMINI_MODEL } from "@/lib/gemini.server";
import {
  callClaudeWithPdf,
  callClaudeText,
  resolveAnthropicApiKey,
  DEFAULT_CLAUDE_MODEL,
} from "@/lib/anthropic.server";
import { decideTier, type TierInput } from "@/lib/pipeline-tiers";
import { mathCheck, buildUpdatePayload, type InvoiceData } from "@/lib/pipeline-tax.server";
import { capPdfPages } from "@/lib/pdf-pages.server";
import { resumeAndBookVoucher, resumeWithCategorization } from "@/lib/resume-voucher.server";
import {
  bytesToBase64,
  parseClaudeInvoice,
  invoiceFromGemini,
  parseCategoryJson,
  disambiguateSameEntity,
  CIRCUIT_BREAKER_THRESHOLD,
  BOOKING_FAILURE_OUTCOMES,
  type ClaudeExtractedJson,
} from "@/lib/pipeline-orchestrator.server";

type DB = SupabaseClient<Database>;

export const SANDBOX_CLIENT_ID = "74c94f1f-a77e-4993-b6b1-5d0201d32c0b";

function assertSandbox(clientId: string): void {
  if (clientId !== SANDBOX_CLIENT_ID) {
    throw new Error("Pipeline Lab is only available for the sandbox client");
  }
}

async function getSandboxApiKey(supabase: DB, clientId: string): Promise<string> {
  const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, clientId);
  if (!credRow?.lexware_api_key_encrypted) {
    throw new Error("No Lexware credential stored for the sandbox client");
  }
  return decryptSecret(credRow.lexware_api_key_encrypted);
}

// ─────────────────────────────────────────────────────────────────────────
// Step 0 — Lexware Fetch
// ─────────────────────────────────────────────────────────────────────────

/** Whatever's actually sitting in Lexware's "Zu prüfen" section right now —
 * GET /voucherlist?voucherStatus=unchecked, same call the real pipeline
 * uses to find work. Lets Step 0 offer a pick-list instead of making you
 * type a voucher UUID by hand. */
export async function labListPendingVouchers(supabase: DB, clientId: string) {
  assertSandbox(clientId);
  const apiKey = await getSandboxApiKey(supabase, clientId);
  return fetchUncheckedVouchers(apiKey);
}

export async function labFetchVoucher(supabase: DB, clientId: string, voucherId: string) {
  assertSandbox(clientId);
  const apiKey = await getSandboxApiKey(supabase, clientId);
  const detail = await getVoucherDetail(apiKey, voucherId);

  const voucher = detail.raw as unknown as Json;
  if (detail.files.length === 0) {
    return { voucher, pdfBase64: null, filename: null, hasFile: false };
  }
  const fileId = detail.files[0]!.id;
  const bytes = await downloadVoucherFile(apiKey, fileId);
  return {
    voucher,
    pdfBase64: bytesToBase64(bytes),
    filename: `${voucherId}.pdf`,
    hasFile: true,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 1 — Extraction (ZUGFeRD → Gemini → Claude, same cascade order as
// extractInvoice() in the orchestrator, run standalone here since that
// function also needs a live RunLogger/combinedPrompt from a full run).
// ─────────────────────────────────────────────────────────────────────────

export async function labExtract(supabase: DB, clientId: string, pdfBase64: string) {
  assertSandbox(clientId);
  const pdfBytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));

  const zugferd = await tryZugferdExtraction(pdfBytes);
  if (zugferd) {
    return {
      method: "zugferd" as const,
      result: zugferd.invoice,
      flags: zugferd.flags,
      fallbackUsed: false,
    };
  }

  // Diagnostics for why extraction fell through to Claude — the real
  // pipeline swallows this on purpose (fail-soft), but the lab exists to
  // show exactly what happened, so surface it instead of hiding it.
  const { data: defaultModels } = await getDefaultModels(supabase);
  let geminiError: string | null = null;
  const geminiKey = await resolveGeminiApiKey(supabase);
  if (geminiKey) {
    try {
      const capped = await capPdfPages(pdfBytes);
      const { extraction, inputTokens, outputTokens } = await callGeminiExtract({
        apiKey: geminiKey,
        model: defaultModels?.default_gemini_model ?? DEFAULT_GEMINI_MODEL,
        pdfBase64: bytesToBase64(capped),
      });
      return {
        method: "gemini" as const,
        result: invoiceFromGemini(extraction),
        flags: extraction.flags,
        confidence: extraction.confidence,
        fallbackUsed: false,
        inputTokens,
        outputTokens,
      };
    } catch (e) {
      geminiError = e instanceof Error ? e.message : String(e);
    }
  } else {
    geminiError = "No Gemini API key configured (Settings, or GEMINI_API_KEY env var)";
  }

  const client = await getClientById(supabase, clientId);
  const ownVat = client.data?.own_vat_id ?? "";
  const anthropicKey = await resolveAnthropicApiKey(supabase);
  if (!anthropicKey) throw new Error("No Claude API key configured");

  const prompt =
    "Extract vendor_name, iban, vat_id, tax_number, invoice_number, invoice_date, due_date, " +
    "total_gross, total_tax, tax_items (rate/net/tax/gross/category_hint), tax_type, " +
    "category_suggestion as JSON only, no markdown fences. Deposit/Pfand/Leergut charges " +
    "are always their own separate tax_item (category_hint: 'deposit'), even at the same " +
    "VAT rate as regular goods — never merge them.\n\n" +
    "rate is a PERCENT NUMBER, not a fraction — e.g. a 19% line is " +
    "rate: 19 (never 0.19), a 7% line is rate: 7 (never 0.07). Example tax_items entry: " +
    '{"rate": 19.0, "net": 100.00, "tax": 19.00, "gross": 119.00, "category_hint": "goods"}.';
  const { text, inputTokens, outputTokens } = await callClaudeWithPdf({
    apiKey: anthropicKey,
    model: client.data?.claude_model ?? defaultModels?.default_claude_model ?? DEFAULT_CLAUDE_MODEL,
    system: `Own company VAT: ${ownVat}. Extract this German invoice's data as strict JSON.`,
    prompt,
    pdfBase64,
  });
  const json = JSON.parse(stripFences(text)) as ClaudeExtractedJson;
  return {
    method: "claude" as const,
    result: parseClaudeInvoice(json),
    flags: [],
    fallbackUsed: true,
    geminiError,
    rawResponse: text,
    inputTokens,
    outputTokens,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 2 — Contact Matching (the exact ladder used live, lookupContactDebug)
// ─────────────────────────────────────────────────────────────────────────

export async function labMatchContact(supabase: DB, clientId: string, vendorName: string) {
  assertSandbox(clientId);
  const client = await getClientById(supabase, clientId);
  const [{ data: contacts }, { data: aliases }] = await Promise.all([
    listContactsForClient(supabase, clientId),
    listContactAliasesForClient(supabase, clientId),
  ]);

  const candidates: ContactCandidate[] = (contacts ?? []) as unknown as ContactCandidate[];
  const aliasCandidates = (aliases ?? []).map((a) => ({
    contactId: a.contact_id,
    aliasNorm: a.alias_norm,
  }));
  const ownIbans = new Set(
    (client.data?.own_ibans ?? []).map((i) => i.replace(/\s/g, "").toUpperCase()),
  );

  const debug = lookupContactDebug(
    { vendorName, iban: null, vatId: null, taxNumber: null, country: null },
    candidates,
    aliasCandidates,
    client.data?.own_vat_id ?? "",
    ownIbans,
    client.data?.own_name_norm ?? null,
  );
  return { normalisedInput: normName(vendorName), debug, contactsChecked: candidates.length };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 3 — Vendor Rules (buildVendorRuleBlock, exactly as Tier C calls it)
// ─────────────────────────────────────────────────────────────────────────

export async function labVendorRules(supabase: DB, clientId: string, resolvedContactName: string) {
  assertSandbox(clientId);
  const { data: allRules, error } = await listVendorRules(supabase);
  if (error) throw new Error(error.message);
  const applicable = (allRules ?? []).filter(
    (r) => r.client_id === null || r.client_id === clientId,
  );

  const target = normName(resolvedContactName);
  const rulesChecked = applicable.map((r) => ({
    vendor_match: r.vendor_match,
    normMatch: normName(r.vendor_match),
  }));
  const rulesFired = applicable.filter((r) => normName(r.vendor_match) === target);
  const blockText = buildVendorRuleBlock(resolvedContactName, applicable);

  return {
    totalRulesLoaded: applicable.length,
    rulesChecked,
    rulesFired: rulesFired.map((r) => ({ vendor_match: r.vendor_match, rule_text: r.rule_text })),
    blockText,
    normalisedInput: target,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 4 — Categorization (decideTier for A/B, Claude for C — same tier
// ladder as the real pipeline, invoked standalone).
// ─────────────────────────────────────────────────────────────────────────

type LabInvoice = {
  vendorName?: string | null;
  contactId?: string | null;
  legalForm?: string | null;
  vendorCountry?: string | null;
  vatTreatment?: string;
  description?: string;
  billKind?: string;
  categoryGroup?: string | null;
  lineItems?: Array<{ desc: string; net: number; rate: number }>;
  totalGross?: number | null;
  flags?: string[];
};

export async function labCategorize(supabase: DB, clientId: string, invoiceJson: string) {
  assertSandbox(clientId);
  const inv = JSON.parse(invoiceJson) as LabInvoice;

  const [{ data: enabledRow }, { data: catRows }, client] = await Promise.all([
    getEnabledCategoryIds(supabase, clientId),
    listPostingCategories(supabase),
    getClientById(supabase, clientId),
  ]);
  const enabledIds = new Set(enabledRow?.enabled_category_ids ?? []);
  const zuPruefenId = client.data?.zu_pruefen_category_id ?? "";
  const categories = (catRows ?? [])
    .filter((c) => c.type === "outgo" && enabledIds.has(c.id))
    .map((c) => ({ id: c.id, name: c.name, groupName: c.group_name }));
  const categoryLookup = new Map(categories.map((c) => [c.id, c.name]));

  let patterns: TierInput["patterns"] = [];
  if (inv.contactId) {
    const { data: patternRows } = await listPatternsForContact(supabase, clientId, inv.contactId);
    patterns = (patternRows ?? []) as unknown as TierInput["patterns"];
  }

  const tierDecision = decideTier({
    patterns,
    billKind: inv.billKind ?? "",
    vatTreatment: inv.vatTreatment ?? "standard",
    categoryGroup: inv.categoryGroup ?? null,
    amount: inv.totalGross ?? null,
    flags: inv.flags ?? [],
    enabledCategoryIds: enabledIds,
  });

  if (tierDecision.tier !== "claude") {
    return {
      tier: tierDecision.tier === "pattern" ? ("A" as const) : ("B" as const),
      tierReason: `matched booking pattern (hit_count=${tierDecision.pattern.hit_count})`,
      categoryId: tierDecision.categoryId,
      categoryName: categoryLookup.get(tierDecision.categoryId) ?? null,
    };
  }

  const anthropicKey = await resolveAnthropicApiKey(supabase);
  if (!anthropicKey) throw new Error("No Claude API key configured");

  const resolvedContactName = inv.vendorName ?? "";
  const { data: allRules } = await listVendorRules(supabase);
  const applicableRules = (allRules ?? []).filter(
    (r) => r.client_id === null || r.client_id === clientId,
  );
  const promptParts = buildCategorizeOnlyPromptParts({
    ownVat: client.data?.own_vat_id ?? "",
    categories,
    zuPruefenUuid: zuPruefenId,
  });
  const vendorRuleBlock = buildVendorRuleBlock(resolvedContactName, applicableRules);
  const systemBlocks = vendorRuleBlock
    ? [...promptParts.systemBlocks, { type: "text" as const, text: vendorRuleBlock }]
    : promptParts.systemBlocks;
  const userPrompt = buildCategorizeUserPrompt({
    vendorName: inv.vendorName ?? null,
    legalForm: inv.legalForm ?? null,
    vendorCountry: inv.vendorCountry ?? null,
    vatTreatment: inv.vatTreatment ?? "standard",
    description: inv.description ?? "",
    billKind: inv.billKind ?? "",
    lineItems: inv.lineItems ?? [],
    totalGross: inv.totalGross ?? null,
    flags: inv.flags ?? [],
    categoryGroupHint: inv.categoryGroup ?? null,
    priorCategories: [],
  });

  const { data: defaultModels } = await getDefaultModels(supabase);
  const validCategoryIds = new Set([...categories.map((c) => c.id), zuPruefenId]);
  const { text } = await callClaudeText({
    apiKey: anthropicKey,
    model: client.data?.claude_model ?? defaultModels?.default_claude_model ?? DEFAULT_CLAUDE_MODEL,
    system: systemBlocks,
    prompt: userPrompt,
  });
  const decision = parseCategoryJson(
    text,
    promptParts.aliasToId,
    validCategoryIds,
    zuPruefenId,
    categoryLookup,
  );

  return {
    tier: "C" as const,
    tierReason: tierDecision.reason,
    categoryId: decision.categoryId,
    categoryName: decision.categoryName,
    confidence: decision.confidence,
    needsHuman: decision.needsHuman,
    vendorRuleBlockUsed: vendorRuleBlock,
    claudePrompt: userPrompt,
    claudeResponse: text,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 5 — Duplicate Check (findBookedDuplicate — the real check against
// run_items; voucher_extractions has no per-invoice-number/amount columns
// to query directly, this is the actual dedupe query the pipeline runs)
// ─────────────────────────────────────────────────────────────────────────

export async function labDuplicateCheck(supabase: DB, clientId: string, invoiceJson: string) {
  assertSandbox(clientId);
  const inv = JSON.parse(invoiceJson) as {
    contactId?: string;
    invoiceNumber?: string | null;
    totalGross?: number | null;
    invoiceDate?: string | null;
  };
  if (!inv.contactId) {
    return {
      isDuplicate: false,
      matchedBy: null as "invoice-number" | "amount-date" | null,
      conflictingRunItemId: null as string | null,
      note: "no contactId given — cannot check",
    };
  }
  const result = await findBookedDuplicate(supabase, clientId, inv.contactId, {
    invoiceNumber: inv.invoiceNumber ?? null,
    totalGross: inv.totalGross ?? null,
    issueDate: inv.invoiceDate ?? null,
  });
  const matchedBy: "invoice-number" | "amount-date" | null = !result.data
    ? null
    : inv.invoiceNumber
      ? "invoice-number"
      : "amount-date";
  return {
    isDuplicate: Boolean(result.data),
    matchedBy,
    conflictingRunItemId: result.data?.id ?? null,
    note: null as string | null,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 6 — Math Check (pure — mathCheck() as used by the real pipeline)
// ─────────────────────────────────────────────────────────────────────────

export function labMathCheck(invoiceJson: string) {
  const inv = JSON.parse(invoiceJson) as InvoiceData;
  const sum = (inv.taxItems ?? []).reduce((acc, li) => acc + li.gross, 0);
  const result = mathCheck(inv);
  const diff = inv.totalGross != null ? Math.abs(Math.round(sum * 100) / 100 - inv.totalGross) : 0;
  return {
    computedSum: Math.round(sum * 100) / 100,
    statedTotal: inv.totalGross,
    difference: Math.round(diff * 100) / 100,
    lineItemCount: (inv.taxItems ?? []).length,
    ok: result.ok,
    reason: result.reason,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 7 — Live Category Resolution (getCategoryUuidByName, exactly as
// used right before every real PUT)
// ─────────────────────────────────────────────────────────────────────────

export async function labResolveCategory(supabase: DB, clientId: string, categoryName: string) {
  assertSandbox(clientId);
  const apiKey = await getSandboxApiKey(supabase, clientId);
  const [resolvedUuid, allCategories] = await Promise.all([
    getCategoryUuidByName(apiKey, categoryName),
    fetchLexwarePostingCategories(apiKey),
  ]);
  const matched = allCategories.find((c) => c.id === resolvedUuid) ?? null;
  return {
    inputName: categoryName,
    resolvedUuid,
    allCategories: allCategories.map((c) => ({ id: c.id, name: c.name })),
    matchedCategory: matched ? { id: matched.id, name: matched.name } : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 8 — Payload Preview. NEVER calls Lexware.
// ─────────────────────────────────────────────────────────────────────────
// IMPORTANT: this function must never call lexwareFetch or make any HTTP
// request to Lexware — it only assembles and returns the JSON that a real
// booking would PUT, so it can be inspected before anything is sent.

export async function labPreviewPayload(supabase: DB, clientId: string, invoiceJson: string) {
  assertSandbox(clientId);
  const parsed = JSON.parse(invoiceJson) as {
    inv: InvoiceData;
    contactId: string;
    categoryId: string;
    categoryName: string;
    isCreditNote?: boolean;
    // Not live-resolved here on purpose — Step 8 never calls Lexware, even
    // a GET. Get this id from Step 7 (live category resolution) first and
    // paste it in, if you want to preview a Pfand/Leergut split.
    durchlaufendePostenCategoryId?: string;
  };
  const client = await getClientById(supabase, clientId);
  const zuPruefenId = client.data?.zu_pruefen_category_id ?? "";
  const math = mathCheck(parsed.inv);

  const payload = buildUpdatePayload({
    inv: parsed.inv,
    contactId: parsed.contactId,
    categoryId: parsed.categoryId,
    categoryName: parsed.categoryName,
    mathOk: math.ok,
    mathReason: math.reason,
    isCreditNote: parsed.isCreditNote ?? false,
    zuPruefenCategoryId: zuPruefenId,
    durchlaufendePostenCategoryId: parsed.durchlaufendePostenCategoryId,
  });

  const warnings: string[] = [];
  if (!parsed.contactId) warnings.push("contactId missing");
  if (!parsed.categoryId) warnings.push("categoryId missing");
  if (payload.totalGrossAmount == null) warnings.push("totalGrossAmount is null");
  if (
    !parsed.durchlaufendePostenCategoryId &&
    parsed.inv.taxItems.some((t) => t.categoryHint === "deposit")
  )
    warnings.push(
      "deposit-hinted tax item present but no durchlaufendePostenCategoryId given — it will book to the main category",
    );

  return { payload, warnings, note: "PREVIEW ONLY — NOT SENT TO LEXWARE" };
}

// ─────────────────────────────────────────────────────────────────────────
// Step 9 — PDF Attachment (attachVoucherFile, then re-fetch to confirm)
// ─────────────────────────────────────────────────────────────────────────

export async function labAttachPdf(
  supabase: DB,
  clientId: string,
  voucherId: string,
  pdfBase64: string,
  filename: string,
) {
  assertSandbox(clientId);
  const apiKey = await getSandboxApiKey(supabase, clientId);
  const bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));

  let uploadedFileId: string | null = null;
  let attachError: string | null = null;
  try {
    uploadedFileId = await attachVoucherFile(apiKey, voucherId, bytes, filename);
  } catch (e) {
    attachError = e instanceof Error ? e.message : String(e);
  }

  const after = await getVoucherDetail(apiKey, voucherId);
  const fileFoundAfterAttach = after.files.length > 0;

  return {
    attachError,
    uploadedFileId,
    voucherAfter: after.raw as unknown as Json,
    fileFoundAfterAttach,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Full Chain — cascading, stop-on-first-failure runner. Always starts from
// the same point (pulling the voucher, exactly like Step 0), then runs
// extraction → contact match → vendor rules → categorize → live category
// resolve → assembled payload IN ORDER, and stops the instant one stage
// fails — reporting exactly which stage broke and every stage's result up
// to that point, rather than either silently limping forward on bad data
// or throwing away everything that DID work. STOPS at payload preview —
// never calls attachVoucherFile or updateVoucherFull (Step 8's own "never
// sends" boundary, unchanged here). Every stage reuses the exact same
// functions the individual step cards call — nothing is reimplemented,
// only chained.
// ─────────────────────────────────────────────────────────────────────────

export type ChainStageName =
  | "fetch"
  | "extraction"
  | "contactMatch"
  | "vendorRules"
  | "categorize"
  | "categoryResolve"
  | "payload";

export type ChainStage<T> =
  { status: "pass" | "warn"; data: T } | { status: "fail"; error: string };

export async function labFullChain(
  supabase: DB,
  clientId: string,
  opts: {
    voucherId?: string | undefined;
    pdfBase64?: string | undefined;
    stopAfter?: ChainStageName | undefined;
  },
): Promise<Json> {
  const result = await labFullChainInner(supabase, clientId, opts);
  return result as unknown as Json;
}

const CHAIN_STAGE_ORDER: ChainStageName[] = [
  "fetch",
  "extraction",
  "contactMatch",
  "vendorRules",
  "categorize",
  "categoryResolve",
  "payload",
];

async function labFullChainInner(
  supabase: DB,
  clientId: string,
  opts: {
    voucherId?: string | undefined;
    pdfBase64?: string | undefined;
    /** Run only through this stage, then stop cleanly — this is a
     * requested boundary, not a failure. Lets you grow the tested prefix
     * one stage at a time (run just "extraction", read it, decide if it's
     * correct, then re-run through "contactMatch", etc.) instead of an
     * all-or-nothing run where "didn't throw" gets called a pass even
     * when the data itself is wrong. */
    stopAfter?: ChainStageName | undefined;
  },
) {
  assertSandbox(clientId);
  if (!opts.voucherId && !opts.pdfBase64) {
    throw new Error("labFullChain needs either a voucherId or a pdfBase64");
  }
  const stopAfterIndex = opts.stopAfter ? CHAIN_STAGE_ORDER.indexOf(opts.stopAfter) : -1;

  const stages: Partial<Record<ChainStageName, ChainStage<unknown>>> = {};
  const stoppedAt: ChainStageName | null = null;

  function fail(
    stage: ChainStageName,
    e: unknown,
  ): { stages: typeof stages; stoppedAt: ChainStageName; haltedByRequest: null } {
    stages[stage] = { status: "fail", error: e instanceof Error ? e.message : String(e) };
    return { stages, stoppedAt: stage, haltedByRequest: null };
  }

  /** Returns a stop result if the caller only asked to run through this
   * stage; otherwise null (keep going). */
  function requestedStop(
    stage: ChainStageName,
  ): { stages: typeof stages; stoppedAt: null; haltedByRequest: ChainStageName } | null {
    if (stopAfterIndex >= 0 && CHAIN_STAGE_ORDER.indexOf(stage) >= stopAfterIndex) {
      return { stages, stoppedAt: null, haltedByRequest: stage };
    }
    return null;
  }

  // Stage 1: fetch (same call as Step 0) — skipped if a PDF was uploaded directly.
  let pdfBase64 = opts.pdfBase64 ?? null;
  if (opts.voucherId) {
    try {
      const fetched = await labFetchVoucher(supabase, clientId, opts.voucherId);
      stages.fetch = {
        status: fetched.hasFile ? "pass" : "warn",
        // pdfBase64 included so the PDF viewer can actually show it —
        // the chain's own use of it below is separate from what's
        // returned to the client here.
        data: {
          hasFile: fetched.hasFile,
          voucherId: opts.voucherId,
          pdfBase64: fetched.pdfBase64,
        },
      };
      if (!fetched.pdfBase64)
        return { stages, stoppedAt: "fetch" as ChainStageName, haltedByRequest: null };
      pdfBase64 = fetched.pdfBase64;
    } catch (e) {
      return fail("fetch", e);
    }
  }
  if (!pdfBase64) return fail("fetch", new Error("no PDF available (voucher has no file)"));
  {
    const stop = requestedStop("fetch");
    if (stop) return stop;
  }

  // Stage 2: extraction
  let extraction: Awaited<ReturnType<typeof labExtract>>;
  try {
    extraction = await labExtract(supabase, clientId, pdfBase64);
    stages.extraction = {
      status: extraction.method === "claude" ? "warn" : "pass",
      data: extraction,
    };
  } catch (e) {
    return fail("extraction", e);
  }
  {
    const stop = requestedStop("extraction");
    if (stop) return stop;
  }
  const inv = extraction.result;

  // Stage 3: contact matching (same ladder as the real pipeline).
  let contactId = "";
  let resolvedContactName = "";
  let client: Awaited<ReturnType<typeof getClientById>>;
  try {
    client = await getClientById(supabase, clientId);
    const [{ data: contacts }, { data: aliases }] = await Promise.all([
      listContactsForClient(supabase, clientId),
      listContactAliasesForClient(supabase, clientId),
    ]);
    const candidates: ContactCandidate[] = (contacts ?? []) as unknown as ContactCandidate[];
    const aliasCandidates = (aliases ?? []).map((a) => ({
      contactId: a.contact_id,
      aliasNorm: a.alias_norm,
    }));
    const ownIbans = new Set(
      (client.data?.own_ibans ?? []).map((i) => i.replace(/\s/g, "").toUpperCase()),
    );
    const contactDebug = lookupContactDebug(
      {
        vendorName: inv.vendorName,
        iban: inv.iban,
        vatId: inv.vatId,
        taxNumber: inv.taxNumber,
        country: null,
      },
      candidates,
      aliasCandidates,
      client.data?.own_vat_id ?? "",
      ownIbans,
      client.data?.own_name_norm ?? null,
    );
    const matchedContact = candidates.find((c) => c.id === contactDebug.contactId);
    contactId = contactDebug.contactId ?? "";
    resolvedContactName = matchedContact?.name ?? inv.vendorName ?? "";
    stages.contactMatch = {
      status: contactId ? "pass" : "warn",
      data: { contactId, resolvedContactName, method: contactDebug.method },
    };
  } catch (e) {
    return fail("contactMatch", e);
  }
  {
    const stop = requestedStop("contactMatch");
    if (stop) return stop;
  }

  // Stage 4: vendor rules (informational — same as Step 3).
  let vendorRuleBlock: string | null = null;
  try {
    const { data: allRules } = await listVendorRules(supabase);
    const applicableRules = (allRules ?? []).filter(
      (r) => r.client_id === null || r.client_id === clientId,
    );
    vendorRuleBlock = buildVendorRuleBlock(resolvedContactName, applicableRules);
    stages.vendorRules = { status: "pass", data: { vendorRuleBlock } };
  } catch (e) {
    return fail("vendorRules", e);
  }
  {
    const stop = requestedStop("vendorRules");
    if (stop) return stop;
  }

  // Stage 5: categorize — reuses labCategorize's own tier ladder wholesale.
  let categorize: Awaited<ReturnType<typeof labCategorize>>;
  try {
    const catInput = JSON.stringify({
      vendorName: resolvedContactName,
      contactId: contactId || undefined,
      description: inv.categorySuggestion ?? "",
      billKind: "",
      totalGross: inv.totalGross,
      flags: extraction.flags,
      lineItems: inv.taxItems.map((t) => ({
        desc: t.categoryHint === "deposit" ? "Pfand/Leergut" : "Ware",
        net: t.net,
        rate: t.rate,
      })),
    });
    categorize = await labCategorize(supabase, clientId, catInput);
    const needsHuman = Boolean((categorize as { needsHuman?: boolean }).needsHuman);
    stages.categorize = { status: needsHuman ? "warn" : "pass", data: categorize };
  } catch (e) {
    return fail("categorize", e);
  }
  {
    const stop = requestedStop("categorize");
    if (stop) return stop;
  }

  // Stage 6: live category resolution (same call Step 7 makes), plus
  // "Durchlaufende Posten" if this invoice has a deposit-hinted line.
  let liveCategoryId: string | null = null;
  let durchlaufendePostenCategoryId: string | undefined;
  try {
    const apiKey = await getSandboxApiKey(supabase, clientId);
    liveCategoryId = categorize.categoryName
      ? await getCategoryUuidByName(apiKey, categorize.categoryName)
      : null;
    if (inv.taxItems.some((t) => t.categoryHint === "deposit")) {
      durchlaufendePostenCategoryId =
        (await getCategoryUuidByName(apiKey, "Durchlaufende Posten")) ?? undefined;
    }
    stages.categoryResolve = {
      status: liveCategoryId ? "pass" : "warn",
      data: {
        liveCategoryId,
        durchlaufendePostenCategoryId: durchlaufendePostenCategoryId ?? null,
      },
    };
  } catch (e) {
    return fail("categoryResolve", e);
  }
  {
    const stop = requestedStop("categoryResolve");
    if (stop) return stop;
  }

  // Stage 7: assemble the payload (never sent).
  try {
    const math = mathCheck(inv);
    const finalCategoryId = liveCategoryId ?? categorize.categoryId ?? "";
    const finalCategoryName = liveCategoryId
      ? categorize.categoryName!
      : (categorize.categoryName ?? "");
    const payload = buildUpdatePayload({
      inv,
      contactId,
      categoryId: finalCategoryId,
      categoryName: finalCategoryName,
      mathOk: math.ok,
      mathReason: math.reason,
      isCreditNote: false,
      zuPruefenCategoryId: client.data?.zu_pruefen_category_id ?? "",
      durchlaufendePostenCategoryId,
    });
    const warnings: string[] = [];
    if (!contactId) warnings.push("No contact matched — payload has an empty contactId");
    if (!liveCategoryId)
      warnings.push("Category could not be live-resolved — used cached/tier id instead");
    stages.payload = { status: warnings.length > 0 ? "warn" : "pass", data: { payload, warnings } };
  } catch (e) {
    return fail("payload", e);
  }

  return { stages, stoppedAt, haltedByRequest: null };
}

// ═══════════════════════════════════════════════════════════════════════
// Approval loops & edge cases — unlike everything above, these functions
// WRITE real data (a real Lexware contact, a real booking) when you
// approve something. That's the point: these loops only exist to be
// approved/rejected, so "preview only" wouldn't test anything. Still
// hard-scoped to SANDBOX_CLIENT_ID like everything else in this file, and
// every write goes through the exact same functions the real Approvals
// UI uses (contact-requests.functions.ts) — reimplemented as thin,
// sandbox-checked wrappers around the same underlying primitives, not
// duplicated logic.
// ═══════════════════════════════════════════════════════════════════════

// ---- New-vendor contact creation request ---------------------------------

export async function labListContactRequests(supabase: DB, clientId: string) {
  assertSandbox(clientId);
  const { data } = await listPendingCreationRequests(supabase, clientId);
  return data ?? [];
}

export async function labCreateContactRequest(
  supabase: DB,
  clientId: string,
  input: {
    vendorName: string;
    vatId: string | null;
    taxNumber: string | null;
    iban: string | null;
    country: string | null;
    voucherId: string;
  },
) {
  assertSandbox(clientId);
  const dedupeKey = computeDedupeKey({
    vatId: input.vatId,
    iban: input.iban,
    name: input.vendorName,
  });
  const { data: existing } = await findPendingCreationRequestByDedupeKey(
    supabase,
    clientId,
    dedupeKey,
  );
  if (existing) {
    await appendVoucherToCreationRequest(supabase, existing.id, [
      ...existing.voucher_ids,
      input.voucherId,
    ]);
    return { requestId: existing.id, appended: true, dedupeKey };
  }
  const { data, error } = await insertCreationRequest(supabase, {
    clientId,
    dedupeKey,
    voucherIds: [input.voucherId],
    extractionIds: [],
    proposedProfile: {
      name: input.vendorName,
      vatId: input.vatId,
      taxNumber: input.taxNumber,
      iban: input.iban,
      country: input.country,
    } as unknown as Json,
    validation: {
      vatFormatValid: vatIdFormatValid(input.vatId),
      ibanChecksumValid: ibanChecksumValid(input.iban),
    } as unknown as Json,
  });
  if (error) throw new Error(error.message);
  return { requestId: data.id, appended: false, dedupeKey };
}

/** Real write: creates the contact in Lexware (search-first, idempotent),
 * mirrors it locally, then books every voucher that was waiting on it via
 * resumeWithCategorization — the exact same chain the production Approve
 * button triggers. */
export async function labApproveContactRequest(supabase: DB, clientId: string, requestId: string) {
  assertSandbox(clientId);
  const { data: request } = await getCreationRequestById(supabase, requestId);
  if (!request || request.client_id !== clientId)
    throw new Error("Request not found for sandbox client");
  const profile = request.proposed_profile as unknown as {
    name: string;
    vatId: string | null;
    taxNumber: string | null;
    iban: string | null;
    country: string | null;
  };
  const apiKey = await getSandboxApiKey(supabase, clientId);

  const existingContact = await searchLexwareContactByVat(apiKey, {
    vatId: profile.vatId,
    name: profile.name,
  });
  const contactId = existingContact
    ? existingContact.id
    : (
        await createLexwareVendorContact(apiKey, {
          name: profile.name,
          vatId: profile.vatId,
          taxNumber: profile.taxNumber,
        })
      ).id;

  await upsertContact(supabase, {
    id: contactId,
    client_id: clientId,
    name: profile.name,
    vat_id: profile.vatId,
    tax_number: profile.taxNumber,
    iban: profile.iban,
    country_code: profile.country,
    role_vendor: true,
    source: "auto_created",
  });
  await insertContactAlias(supabase, {
    clientId,
    contactId,
    aliasNorm: normName(profile.name),
    source: "human",
  });
  await decideCreationRequest(supabase, requestId, {
    status: "approved",
    decidedBy: "pipeline-lab",
    resultingContactId: contactId,
  });

  const bookResults = await Promise.allSettled(
    request.voucher_ids.map((voucherId) =>
      resumeWithCategorization(supabase, clientId, voucherId, contactId),
    ),
  );
  return {
    contactId,
    reusedExistingLexwareContact: Boolean(existingContact),
    voucherResults: bookResults.map((r) =>
      r.status === "fulfilled" ? r.value : { error: String(r.reason) },
    ),
  };
}

export async function labRejectContactRequest(supabase: DB, clientId: string, requestId: string) {
  assertSandbox(clientId);
  const { data: request } = await getCreationRequestById(supabase, requestId);
  if (!request || request.client_id !== clientId)
    throw new Error("Request not found for sandbox client");
  await decideCreationRequest(supabase, requestId, {
    status: "rejected",
    decidedBy: "pipeline-lab",
  });
  return { ok: true };
}

// ---- Contact enrichment suggestions ---------------------------------------

export async function labListEnrichmentSuggestions(supabase: DB, clientId: string) {
  assertSandbox(clientId);
  const { data } = await listPendingEnrichments(supabase, clientId);
  return data ?? [];
}

export async function labCreateEnrichmentSuggestion(
  supabase: DB,
  clientId: string,
  input: {
    contactId: string;
    local: Partial<Record<EnrichmentField, string | null>>;
    extracted: Partial<Record<EnrichmentField, string | null>>;
    voucherId: string;
  },
) {
  assertSandbox(clientId);
  const diffs = computeEnrichmentDiff(input.local, input.extracted);
  if (diffs.length === 0) return { created: false, diffs };
  const valuesHash = hashEnrichmentValues(diffs);
  const { data: existing } = await findPendingEnrichment(
    supabase,
    clientId,
    input.contactId,
    valuesHash,
  );
  if (existing) {
    await bumpEnrichmentEvidence(supabase, existing.id, existing.evidence_count + 1, [
      ...existing.source_voucher_ids,
      input.voucherId,
    ]);
    return { created: false, bumped: true, suggestionId: existing.id, diffs };
  }
  const { error } = await insertEnrichmentSuggestion(supabase, {
    clientId,
    contactId: input.contactId,
    diff: diffs as unknown as Json,
    sourceVoucherIds: [input.voucherId],
    valuesHash,
  });
  if (error) throw new Error(error.message);
  return { created: true, diffs };
}

/** Real write: patches the Lexware contact for real (iban is local-mirror
 * only — Lexware's contact schema doesn't expose it), same field mapping
 * as the production approveEnrichment action. */
export async function labApproveEnrichment(supabase: DB, clientId: string, suggestionId: string) {
  assertSandbox(clientId);
  const { data: suggestion } = await getEnrichmentById(supabase, suggestionId);
  if (!suggestion || suggestion.client_id !== clientId)
    throw new Error("Suggestion not found for sandbox client");
  const diffs = suggestion.diff as unknown as EnrichmentDiffEntryLike[];

  const apiKey = await getSandboxApiKey(supabase, clientId);
  const patch: Record<string, string> = {};
  for (const d of diffs) {
    if (["vatId", "taxNumber", "street", "zip", "city", "email", "phone"].includes(d.field)) {
      patch[d.field] = d.proposed;
    }
  }
  if (Object.keys(patch).length > 0) {
    await updateLexwareVendorContact(apiKey, suggestion.contact_id, patch);
  }
  const ibanDiff = diffs.find((d) => d.field === "iban");
  await upsertContact(supabase, {
    id: suggestion.contact_id,
    client_id: clientId,
    name: "",
    ...(ibanDiff ? { iban: ibanDiff.proposed } : {}),
    ...(patch["vatId"] ? { vat_id: patch["vatId"] } : {}),
    ...(patch["taxNumber"] ? { tax_number: patch["taxNumber"] } : {}),
    ...(patch["street"] ? { street: patch["street"] } : {}),
    ...(patch["zip"] ? { zip: patch["zip"] } : {}),
    ...(patch["city"] ? { city: patch["city"] } : {}),
    ...(patch["email"] ? { email: patch["email"] } : {}),
    ...(patch["phone"] ? { phone: patch["phone"] } : {}),
  });
  await decideEnrichment(supabase, suggestionId, "approved");
  return { ok: true, contactId: suggestion.contact_id, patched: Object.keys(patch) };
}

export async function labRejectEnrichment(supabase: DB, clientId: string, suggestionId: string) {
  assertSandbox(clientId);
  const { data: suggestion } = await getEnrichmentById(supabase, suggestionId);
  if (!suggestion || suggestion.client_id !== clientId)
    throw new Error("Suggestion not found for sandbox client");
  await decideEnrichment(supabase, suggestionId, "rejected");
  return { ok: true };
}

type EnrichmentDiffEntryLike = {
  field: string;
  local: string | null;
  proposed: string;
  kind: string;
};

// ---- Supervised review (Tier D) --------------------------------------------

export async function labListPendingReview(supabase: DB, clientId: string) {
  assertSandbox(clientId);
  const { data } = await listRunItems(supabase, { clientId, outcome: "pending_review" });
  return data ?? [];
}

/** Real write: books via resumeAndBookVoucher, exactly like the production
 * "Approve" button on a pending_review card. */
export async function labApprovePendingReview(supabase: DB, clientId: string, itemId: string) {
  assertSandbox(clientId);
  const { data: items } = await getRunItemsByIds(supabase, [itemId]);
  const item = items?.[0];
  if (!item || item.client_id !== clientId) throw new Error("Item not found for sandbox client");
  if (!item.voucher_id || !item.contact_id || !item.category_id) {
    throw new Error("Incomplete record — missing voucher/contact/category id");
  }
  const result = await resumeAndBookVoucher(
    supabase,
    clientId,
    item.voucher_id,
    item.contact_id,
    item.category_id,
    item.category_name ?? "Zu prüfen",
  );
  await updateRunItemOutcome(
    supabase,
    itemId,
    result.outcome,
    result.ok ? undefined : result.error,
  );
  return result;
}

export async function labRejectPendingReview(supabase: DB, clientId: string, itemId: string) {
  assertSandbox(clientId);
  const { data: items } = await getRunItemsByIds(supabase, [itemId]);
  const item = items?.[0];
  if (!item || item.client_id !== clientId) throw new Error("Item not found for sandbox client");
  const { error } = await updateRunItemOutcome(supabase, itemId, "rejected");
  if (error) throw new Error(error.message);
  return { ok: true };
}

// ---- Borderline name-match disambiguation ---------------------------------

export async function labDisambiguate(
  supabase: DB,
  clientId: string,
  input: { nameA: string; countryA: string | null; nameB: string; countryB: string | null },
) {
  assertSandbox(clientId);
  const anthropicKey = await resolveAnthropicApiKey(supabase);
  if (!anthropicKey) throw new Error("No Claude API key configured");
  const client = await getClientById(supabase, clientId);
  const { data: defaultModels } = await getDefaultModels(supabase);
  const model =
    client.data?.claude_model ?? defaultModels?.default_claude_model ?? DEFAULT_CLAUDE_MODEL;
  return disambiguateSameEntity({
    apiKey: anthropicKey,
    model,
    a: { name: input.nameA, country: input.countryA },
    b: { name: input.nameB, country: input.countryB },
  });
}

// ---- Circuit breaker -------------------------------------------------------

/** Read-only check — never writes fake failed run_items to trip this for
 * real (that would pollute run history for no good reason). Shows what
 * WOULD happen given the voucher's actual recent outcome history: reuses
 * the exact threshold/outcome-set constants and logic the real pipeline's
 * loop uses before every voucher. */
export async function labCheckCircuitBreaker(supabase: DB, clientId: string, voucherId: string) {
  assertSandbox(clientId);
  const { data: resetRow } = await getVoucherResetAt(supabase, clientId, voucherId);
  const { data: recentItems } = await listRecentOutcomesForVoucher(
    supabase,
    clientId,
    voucherId,
    CIRCUIT_BREAKER_THRESHOLD + 1,
    resetRow?.reset_at ?? undefined,
  );
  const recentOutcomes = (recentItems ?? []).map((r) => r.outcome);
  if (recentOutcomes[0] === "permanently_failed") {
    return {
      recentOutcomes,
      consecutiveFailures: null,
      threshold: CIRCUIT_BREAKER_THRESHOLD,
      wouldTripBreaker: true,
      alreadyPermanentlyFailed: true,
    };
  }
  let consecutiveFailures = 0;
  for (const outcome of recentOutcomes) {
    if (BOOKING_FAILURE_OUTCOMES.has(outcome)) consecutiveFailures++;
    else break;
  }
  return {
    recentOutcomes,
    consecutiveFailures,
    threshold: CIRCUIT_BREAKER_THRESHOLD,
    wouldTripBreaker: consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD,
    alreadyPermanentlyFailed: false,
  };
}

// ─────────────────────────────────────────────────────────────────────────
// Clear Test Data — deletes ONLY rows scoped to SANDBOX_CLIENT_ID.
// Every delete below uses .eq("client_id", SANDBOX_CLIENT_ID). Sequential,
// not Promise.all, so FK-dependent tables (logs/items → runs) clear first.
// ─────────────────────────────────────────────────────────────────────────

const CLEAR_TABLES = [
  "pipeline_run_logs",
  "run_items",
  "pipeline_runs",
  "voucher_extractions",
  "pending_contacts",
  "contact_enrichment_suggestions",
  "contact_creation_requests",
  "booking_patterns",
  "contact_aliases",
] as const;

export async function labClearTestData(supabase: DB, clientId: string) {
  if (clientId !== SANDBOX_CLIENT_ID) {
    throw new Error("Pipeline Lab clear is only available for the sandbox client");
  }
  const cleared: string[] = [];
  const failed: Array<{ table: string; error: string }> = [];

  for (const table of CLEAR_TABLES) {
    const { error } = await supabase.from(table).delete().eq("client_id", SANDBOX_CLIENT_ID);
    if (error) failed.push({ table, error: error.message });
    else cleared.push(table);
  }

  if (failed.length > 0) {
    return { ok: false, tablesCleared: cleared, tablesFailed: failed };
  }
  return {
    ok: true,
    tablesCleared: cleared,
    tablesFailed: [] as Array<{ table: string; error: string }>,
  };
}
