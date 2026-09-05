// The actual processing engine — ported from the proven Python pipeline
// (processor.py / lexware_client.py / downloader.py) into TanStack Start
// server code, running in-process on the same Cloudflare Workers deployment
// as admin-hub itself (no separate worker service, no BullMQ/Redis — those
// would need hosting credentials this checkout doesn't have).
//
// Flow per client, mirrors run_batch()/process_invoice() from processor.py:
//   1. Decrypt the client's Lexware API key.
//   2. Fetch unchecked vouchers, download each PDF.
//   3. Claude: extract invoice data + pick a posting category in one call.
//   4. Look up the vendor contact (VAT ID → IBAN → fuzzy name). Not found →
//      skip, queue into pending_contacts (admin-hub's existing exceptions
//      dashboard already knows how to surface this).
//   5. Math-check the extracted tax items against the totals.
//   6. Build the PUT payload (Spaltenmethode tax, §13b handling).
//   7. PUT the voucher (unchecked → open). 403 → locked, treated as skipped.
//   8. Upload the PDF into client-documents storage, report everything
//      through the same applyPipelineReport the external webhook uses.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

import { getClientById, getCredentialApiKeyEncrypted } from "@/lib/data/clients";
import { getEnabledCategoryIds, listPostingCategories } from "@/lib/data/categories";
import { listContactsForClient } from "@/lib/data/contacts";
import { listVendorRules } from "@/lib/data/rules";
import { decryptSecret } from "@/lib/crypto.server";
import {
  downloadVoucherFile,
  fetchUncheckedVouchers,
  getVoucherDetail,
  updateVoucherFull,
  LexwareVoucherLockedError,
} from "@/lib/lexware.server";
import {
  callClaudeWithPdf,
  DEFAULT_CLAUDE_MODEL,
  resolveAnthropicApiKey,
} from "@/lib/anthropic.server";
import { buildPrompt, SYSTEM_PROMPT, stripFences } from "@/lib/pipeline-prompt.server";
import { mathCheck, buildUpdatePayload, type InvoiceData } from "@/lib/pipeline-tax.server";
import { lookupContact } from "@/lib/pipeline-contacts.server";
import { applyPipelineReport, type ReportPayload } from "@/lib/pipeline-report-apply.server";
import {
  clientDocumentPath,
  getSignedDocumentUrl,
  uploadClientDocument,
} from "@/lib/storage.server";

type DB = SupabaseClient<Database>;

// Structured, prefixed console logging — visible live via `wrangler tail`
// or the Cloudflare dashboard's real-time logs. This is the only trace of
// a run's progress while it's still in flight (the DB only gets the final
// report at the end), so every meaningful step logs here.
function makeLogger(runId: string, clientId: string) {
  const prefix = `[pipeline ${runId.slice(0, 8)} client=${clientId.slice(0, 8)}]`;
  return {
    info: (msg: string, extra?: Record<string, unknown>) =>
      console.log(prefix, msg, extra ? JSON.stringify(extra) : ""),
    error: (msg: string, extra?: Record<string, unknown>) =>
      console.error(prefix, msg, extra ? JSON.stringify(extra) : ""),
  };
}

// Base64-encode without Buffer — Uint8Array can be huge (multi-page PDFs),
// so chunk to stay well under call-stack/argument-count limits.
function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

type ClaudeExtractedJson = {
  vendor_name?: string | null;
  iban?: string | null;
  vat_id?: string | null;
  tax_number?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  due_date?: string | null;
  total_gross?: number | null;
  total_tax?: number | null;
  tax_items?: Array<{ rate?: number; net?: number; tax?: number; gross?: number }>;
  tax_type?: string;
  category_suggestion?: string | null;
  category_id?: string;
  category_name?: string;
  category_group?: string;
};

function parseClaudeInvoice(json: ClaudeExtractedJson): InvoiceData {
  let taxItems = (json.tax_items ?? [])
    .filter((t) => t && typeof t === "object")
    .map((t) => ({
      rate: Number(t.rate ?? 0),
      net: Number(t.net ?? 0),
      tax: Number(t.tax ?? 0),
      gross: Number(t.gross ?? 0),
    }));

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
    taxType: json.tax_type ?? "gross",
    categorySuggestion: json.category_suggestion ?? null,
  };
}

export type OrchestratorResult = {
  status: "completed" | "completed_with_errors" | "failed";
  pdfsFound: number;
  pdfsBooked: number;
  pdfsSkipped: number;
  pdfsFailed: number;
};

/** Runs the full pipeline for one client and writes the result into the
 * already-created `runId` row (status "running", inserted by triggerRun)
 * via applyPipelineReport. Never throws — always resolves, writing a
 * "failed" report on any setup error (missing key, bad credential, etc.)
 * so a run never gets stuck at "running" forever. */
export async function runPipelineForClient(
  supabase: DB,
  clientId: string,
  runId: string,
): Promise<OrchestratorResult> {
  const log = makeLogger(runId, clientId);
  log.info("run started");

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

  const fail = async (summary: string): Promise<OrchestratorResult> => {
    log.error("run failed (setup)", { summary });
    exceptions.push({ type: "hard_failure", summary });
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
    return { status: "failed", pdfsFound: 0, pdfsBooked, pdfsSkipped, pdfsFailed };
  };

  const anthropicKey = await resolveAnthropicApiKey(supabase);
  if (!anthropicKey) return fail("Kein Claude API-Schlüssel hinterlegt (Einstellungen)");

  const { data: client, error: clientErr } = await getClientById(supabase, clientId);
  if (clientErr || !client) return fail(`Mandant nicht gefunden: ${clientErr?.message ?? ""}`);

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

  const zuPruefenId = client.zu_pruefen_category_id;
  if (!zuPruefenId) {
    return fail(
      "Keine 'Zu prüfen'-Kategorie hinterlegt — Kategorien zuerst synchronisieren (Mandant-Einstellungen)",
    );
  }

  const claudeModel = client.claude_model ?? DEFAULT_CLAUDE_MODEL;

  // ── Load category set (scoped to this client's enabled categories, an
  // improvement over the Python original's "all categories") ──────────────
  const { data: enabledRow } = await getEnabledCategoryIds(supabase, clientId);
  const enabledIds = new Set(enabledRow?.enabled_category_ids ?? []);
  const { data: allCategories } = await listPostingCategories(supabase);
  const outgoCategories = (allCategories ?? []).filter(
    (c) => c.type === "outgo" && (enabledIds.size === 0 || enabledIds.has(c.id)),
  );
  if (outgoCategories.length === 0) {
    return fail("Keine aktivierten Ausgaben-Kategorien für diesen Mandanten");
  }

  // ── Vendor rules: global (client_id null) + this client's own ───────────
  const { data: allRules } = await listVendorRules(supabase);
  const vendorRulesText = (allRules ?? [])
    .filter((r) => r.client_id === null || r.client_id === clientId)
    .map((r) => `${r.vendor_match}: ${r.rule_text}`)
    .join("\n");

  const { data: contacts } = await listContactsForClient(supabase, clientId);
  const ownIbans = new Set((client.own_ibans ?? []).map((i) => i.replace(/\s/g, "").toUpperCase()));

  const prompt = buildPrompt({
    ownVat: client.own_vat_id ?? "",
    categories: outgoCategories.map((c) => ({ id: c.id, name: c.name, groupName: c.group_name })),
    zuPruefenUuid: zuPruefenId,
    vendorRulesText,
  });
  const system = SYSTEM_PROMPT(client.own_vat_id ?? "");
  const validCategoryIds = new Set(outgoCategories.map((c) => c.id));
  validCategoryIds.add(zuPruefenId);

  // ── Fetch unchecked vouchers ──────────────────────────────────────────
  let vouchers;
  try {
    vouchers = await fetchUncheckedVouchers(apiKey);
    log.info("unchecked vouchers fetched", { count: vouchers.length });
  } catch (e) {
    return fail(
      `Beleg-Liste konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  for (const voucher of vouchers) {
    const vlog = (msg: string, extra?: Record<string, unknown>) =>
      log.info(`voucher ${voucher.id.slice(0, 8)}: ${msg}`, extra);
    try {
      vlog("step 1/8 fetching voucher detail");
      const detail = await getVoucherDetail(apiKey, voucher.id);
      if (detail.files.length === 0) {
        vlog("no attached file — failed_other");
        items.push({
          voucherId: voucher.id,
          outcome: "failed_other",
          errorDetail: "Beleg hat keine angehängte Datei",
          tokensUsed: 0,
          inputTokens: 0,
          outputTokens: 0,
        });
        pdfsFailed++;
        continue;
      }

      vlog("step 2/8 downloading PDF");
      const pdfBytes = await downloadVoucherFile(apiKey, detail.files[0]!.id);
      const pdfBase64 = bytesToBase64(pdfBytes);
      vlog("PDF downloaded", { bytes: pdfBytes.length });

      vlog("step 3/8 calling Claude (extract + classify)", { model: claudeModel });
      const { text, tokensUsed, inputTokens, outputTokens } = await callClaudeWithPdf({
        apiKey: anthropicKey,
        model: claudeModel,
        system,
        prompt,
        pdfBase64,
      });
      tokensUsedTotal += tokensUsed;
      tokensInputTotal += inputTokens;
      tokensOutputTotal += outputTokens;
      vlog("Claude responded", { tokensUsed, inputTokens, outputTokens });

      let parsed: ClaudeExtractedJson;
      try {
        const cleaned = stripFences(text);
        const json: unknown = JSON.parse(cleaned);
        parsed = (Array.isArray(json) ? json[0] : json) as ClaudeExtractedJson;
      } catch {
        vlog("Claude response was not valid JSON — failed_parse_error", {
          preview: text.slice(0, 200),
        });
        items.push({
          voucherId: voucher.id,
          outcome: "failed_parse_error",
          errorDetail: `Claude-Antwort war kein gültiges JSON: ${text.slice(0, 200)}`,
          tokensUsed,
          inputTokens,
          outputTokens,
          model: claudeModel,
        });
        pdfsFailed++;
        continue;
      }

      const inv = parseClaudeInvoice(parsed);
      vlog("step 4/8 extracted", {
        vendor: inv.vendorName,
        invoiceNumber: inv.invoiceNumber,
        totalGross: inv.totalGross,
      });

      const rawCategoryId = (parsed.category_id ?? "").trim().replace(/^"|"$/g, "");
      let categoryId: string;
      let categoryName: string;
      if (validCategoryIds.has(rawCategoryId)) {
        const match = outgoCategories.find((c) => c.id === rawCategoryId);
        categoryId = rawCategoryId;
        categoryName = match?.name ?? "Zu prüfen";
      } else {
        categoryId = zuPruefenId;
        categoryName = "Zu prüfen";
      }
      vlog("step 5/8 category selected", { categoryId, categoryName });

      // ── Contact lookup — DB only, no auto-creation ──────────────────
      const contactId = lookupContact(
        { vendorName: inv.vendorName, iban: inv.iban, vatId: inv.vatId },
        contacts ?? [],
        client.own_vat_id ?? "",
        ownIbans,
      );
      vlog("step 6/8 contact lookup", { contactId });

      if (!contactId) {
        vlog("no matching contact — skipped_pending_contact");
        items.push({
          voucherId: voucher.id,
          vendorName: inv.vendorName ?? undefined,
          categoryId,
          categoryName,
          totalGross: inv.totalGross ?? undefined,
          taxType: inv.taxType,
          outcome: "skipped_pending_contact",
          errorDetail: "Kein passender Kontakt gefunden",
          tokensUsed,
          inputTokens,
          outputTokens,
          model: claudeModel,
        });
        if (inv.vendorName) pendingContacts.push({ vendorName: inv.vendorName, invoiceCount: 1 });
        if (!inv.vatId) {
          exceptions.push({
            type: "missing_vat_id",
            summary: `Keine USt-IdNr für Lieferant "${inv.vendorName ?? "unbekannt"}" gefunden`,
          });
        }
        pdfsSkipped++;
        continue;
      }

      if (!inv.invoiceNumber) {
        vlog("no invoice number extracted — failed_other");
        items.push({
          voucherId: voucher.id,
          vendorName: inv.vendorName ?? undefined,
          categoryId,
          categoryName,
          outcome: "failed_other",
          errorDetail: "Keine Rechnungsnummer gefunden",
          tokensUsed,
          inputTokens,
          outputTokens,
          model: claudeModel,
        });
        pdfsFailed++;
        continue;
      }

      // Credit note detection — flip negative amounts, remark-only (PUT
      // can't change voucher type).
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
      vlog("step 7/8 math check", { ok: mathOk, reason: mathReason });

      const payload = buildUpdatePayload({
        inv,
        contactId,
        categoryId,
        categoryName,
        mathOk,
        mathReason,
        isCreditNote,
        zuPruefenCategoryId: zuPruefenId,
      });

      vlog("step 8/8 PUT to Lexware (unchecked -> open)");
      try {
        await updateVoucherFull(apiKey, voucher.id, payload);
      } catch (e) {
        if (e instanceof LexwareVoucherLockedError) {
          vlog("voucher locked (403) — failed_locked", { message: e.message });
          items.push({
            voucherId: voucher.id,
            vendorName: inv.vendorName ?? undefined,
            categoryId,
            categoryName,
            outcome: "failed_locked",
            errorDetail: e.message,
            tokensUsed,
            inputTokens,
            outputTokens,
            model: claudeModel,
          });
          pdfsSkipped++;
          continue;
        }
        throw e;
      }
      vlog("PUT succeeded — booked");

      // Upload PDF into client-documents storage; best-effort signed URL.
      let pdfUrl: string | undefined;
      try {
        const path = clientDocumentPath(clientId, `${voucher.id}.pdf`);
        await uploadClientDocument(supabase, path, pdfBytes, "application/pdf");
        const { data: signed } = await getSignedDocumentUrl(supabase, path);
        pdfUrl = signed?.signedUrl;
        vlog("PDF uploaded to storage", { hasSignedUrl: Boolean(pdfUrl) });
      } catch (e) {
        // Storage upload is best-effort — the voucher is already booked in Lexware.
        vlog("PDF storage upload failed (non-fatal, voucher already booked)", {
          error: e instanceof Error ? e.message : String(e),
        });
      }

      items.push({
        voucherId: voucher.id,
        vendorName: inv.vendorName ?? undefined,
        categoryId,
        categoryName,
        totalGross: inv.totalGross ?? undefined,
        taxType: "gross",
        outcome: "booked",
        tokensUsed,
        inputTokens,
        outputTokens,
        model: claudeModel,
        ...(pdfUrl ? { pdfUrl } : {}),
        ...(!mathOk ? { errorDetail: `Gebucht mit Hinweis: ${mathReason}` } : {}),
      });
      pdfsBooked++;
    } catch (e) {
      vlog("unhandled error — failed_other", { error: e instanceof Error ? e.message : String(e) });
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

  const status: OrchestratorResult["status"] =
    pdfsFailed > 0 ? "completed_with_errors" : "completed";
  log.info("run finished", { status, pdfsBooked, pdfsSkipped, pdfsFailed, tokensUsedTotal });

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
  });

  return { status, pdfsFound: vouchers.length, pdfsBooked, pdfsSkipped, pdfsFailed };
}
