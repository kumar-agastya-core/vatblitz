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
//
// Every step writes a `pipeline_run_logs` row (see pipeline-log.server.ts)
// with the full decision data — visible live in the client's Debug tab and
// mirrored to the console for `wrangler tail`.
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
import { buildCachedPromptParts, stripFences } from "@/lib/pipeline-prompt.server";
import { mathCheck, buildUpdatePayload, type InvoiceData } from "@/lib/pipeline-tax.server";
import { lookupContactDebug } from "@/lib/pipeline-contacts.server";
import { createRunLogger, errorDetail } from "@/lib/pipeline-log.server";
import { applyPipelineReport, type ReportPayload } from "@/lib/pipeline-report-apply.server";
import {
  clientDocumentPath,
  getSignedDocumentUrl,
  uploadClientDocument,
} from "@/lib/storage.server";

type DB = SupabaseClient<Database>;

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
    return { status: "failed", pdfsFound: 0, pdfsBooked, pdfsSkipped, pdfsFailed };
  };

  const anthropicKey = await resolveAnthropicApiKey(supabase);
  if (!anthropicKey) return fail("Kein Claude API-Schlüssel hinterlegt (Einstellungen)");
  log.info("setup", "Claude API-Schlüssel gefunden");

  const { data: client, error: clientErr } = await getClientById(supabase, clientId);
  if (clientErr || !client) {
    return fail(`Mandant nicht gefunden: ${clientErr?.message ?? ""}`, {
      dbError: clientErr?.message ?? null,
    });
  }
  log.info("setup", `Mandant geladen: ${client.name}`, {
    clientName: client.name,
    status: client.status,
    ownVatId: client.own_vat_id,
    ownIbansCount: (client.own_ibans ?? []).length,
  });

  const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, clientId);
  if (!credRow?.lexware_api_key_encrypted) return fail("Kein Lexware-API-Schlüssel hinterlegt");

  let apiKey: string;
  try {
    apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);
    log.info("setup", "Lexware-Schlüssel entschlüsselt");
  } catch (e) {
    return fail(
      `API-Schlüssel konnte nicht entschlüsselt werden: ${e instanceof Error ? e.message : String(e)}`,
      errorDetail(e),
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
    return fail("Keine aktivierten Ausgaben-Kategorien für diesen Mandanten", {
      totalCategories: (allCategories ?? []).length,
      enabledIdsCount: enabledIds.size,
    });
  }

  // ── Vendor rules: global (client_id null) + this client's own ───────────
  const { data: allRules } = await listVendorRules(supabase);
  const applicableRules = (allRules ?? []).filter(
    (r) => r.client_id === null || r.client_id === clientId,
  );
  const vendorRulesText = applicableRules
    .map((r) => `${r.vendor_match}: ${r.rule_text}`)
    .join("\n");

  const { data: contacts } = await listContactsForClient(supabase, clientId);
  const ownIbans = new Set((client.own_ibans ?? []).map((i) => i.replace(/\s/g, "").toUpperCase()));

  // Prompt caching + short category aliases (target-solution §1.1): the
  // rules/schema and the aliased category list live in two prompt-cached
  // system blocks; only the PDF and a one-line instruction are billed at
  // the full input rate per voucher.
  const promptParts = buildCachedPromptParts({
    ownVat: client.own_vat_id ?? "",
    categories: outgoCategories.map((c) => ({ id: c.id, name: c.name, groupName: c.group_name })),
    zuPruefenUuid: zuPruefenId,
    vendorRulesText,
  });
  const validCategoryIds = new Set(outgoCategories.map((c) => c.id));
  validCategoryIds.add(zuPruefenId);

  log.info("setup", "Konfiguration geladen", {
    claudeModel,
    enabledOutgoCategories: outgoCategories.length,
    totalCategories: (allCategories ?? []).length,
    vendorRules: applicableRules.length,
    contacts: (contacts ?? []).length,
    zuPruefenCategoryId: zuPruefenId,
    cachedRulesBlockChars: promptParts.systemBlocks[0]?.text.length ?? 0,
    cachedCategoriesBlockChars: promptParts.systemBlocks[1]?.text.length ?? 0,
    userPromptChars: promptParts.userPrompt.length,
  });

  // ── Fetch unchecked vouchers ──────────────────────────────────────────
  let vouchers;
  try {
    vouchers = await fetchUncheckedVouchers(apiKey);
    log.info("fetch_vouchers", `${vouchers.length} offene Belege gefunden`, {
      count: vouchers.length,
      voucherIds: vouchers.slice(0, 50).map((v) => v.id),
    });
  } catch (e) {
    return fail(
      `Beleg-Liste konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`,
      errorDetail(e),
    );
  }

  for (const voucher of vouchers) {
    const vlog = log.forVoucher(voucher.id);
    try {
      vlog.info("voucher_detail", "Schritt 1/8: Beleg-Details laden");
      const detail = await getVoucherDetail(apiKey, voucher.id);
      vlog.info("voucher_detail", `Beleg-Details geladen (${detail.files.length} Datei(en))`, {
        filesCount: detail.files.length,
        fileIds: detail.files.map((f) => f.id),
      });
      if (detail.files.length === 0) {
        vlog.error(
          "voucher_detail",
          "Beleg hat keine angehängte Datei — übersprungen (failed_other)",
        );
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

      vlog.info("download", "Schritt 2/8: PDF herunterladen");
      const pdfBytes = await downloadVoucherFile(apiKey, detail.files[0]!.id);
      const pdfBase64 = bytesToBase64(pdfBytes);
      vlog.info("download", `PDF heruntergeladen (${pdfBytes.length} Bytes)`, {
        bytes: pdfBytes.length,
        fileId: detail.files[0]!.id,
      });

      vlog.info("claude", `Schritt 3/8: Claude aufrufen (${claudeModel})`, { model: claudeModel });
      const { text, tokensUsed, inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens } =
        await callClaudeWithPdf({
          apiKey: anthropicKey,
          model: claudeModel,
          system: promptParts.systemBlocks,
          prompt: promptParts.userPrompt,
          pdfBase64,
        });
      tokensUsedTotal += tokensUsed;
      tokensInputTotal += inputTokens;
      tokensOutputTotal += outputTokens;
      vlog.info(
        "claude",
        `Claude-Antwort erhalten (${inputTokens} in / ${outputTokens} out / ` +
          `${cacheReadTokens} cache-read / ${cacheCreationTokens} cache-write Tokens)`,
        {
          tokensUsed,
          inputTokens,
          outputTokens,
          cacheReadTokens,
          cacheCreationTokens,
          rawResponse: text,
        },
      );

      let parsed: ClaudeExtractedJson;
      try {
        const cleaned = stripFences(text);
        const json: unknown = JSON.parse(cleaned);
        parsed = (Array.isArray(json) ? json[0] : json) as ClaudeExtractedJson;
      } catch (e) {
        vlog.error("parse", "Claude-Antwort war kein gültiges JSON — failed_parse_error", {
          rawResponse: text,
          ...errorDetail(e),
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
      vlog.info("parse", `Schritt 4/8: Extrahiert — ${inv.vendorName ?? "unbekannter Lieferant"}`, {
        vendorName: inv.vendorName,
        vatId: inv.vatId,
        iban: inv.iban,
        taxNumber: inv.taxNumber,
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        dueDate: inv.dueDate,
        totalGross: inv.totalGross,
        totalTax: inv.totalTax,
        taxItems: inv.taxItems,
        taxType: inv.taxType,
        categorySuggestion: inv.categorySuggestion,
      });

      // Claude answers with a short alias (C017); map back to the real
      // UUID. A raw UUID is still accepted as a fallback in case the model
      // ignores the alias instruction.
      const rawCategory = (parsed.category_id ?? "").trim().replace(/^"|"$/g, "");
      const resolvedCategoryId =
        promptParts.aliasToId.get(rawCategory.toUpperCase()) ?? rawCategory;
      const categoryWasValid = validCategoryIds.has(resolvedCategoryId);
      let categoryId: string;
      let categoryName: string;
      if (categoryWasValid) {
        const match = outgoCategories.find((c) => c.id === resolvedCategoryId);
        categoryId = resolvedCategoryId;
        categoryName = match?.name ?? "Zu prüfen";
      } else {
        categoryId = zuPruefenId;
        categoryName = "Zu prüfen";
      }
      if (!categoryWasValid && rawCategory) {
        vlog.warn(
          "category",
          `Schritt 5/8: Claude wählte unbekannte Kategorie — auf "Zu prüfen" gesetzt`,
          {
            claudeCategoryRaw: rawCategory,
            claudeCategoryName: parsed.category_name ?? null,
            resolvedCategoryId,
            appliedCategoryId: categoryId,
            appliedCategoryName: categoryName,
          },
        );
      } else {
        vlog.info("category", `Schritt 5/8: Kategorie gewählt — ${categoryName}`, {
          claudeCategoryRaw: rawCategory || null,
          claudeCategoryName: parsed.category_name ?? null,
          resolvedCategoryId,
          categoryWasValid,
          appliedCategoryId: categoryId,
          appliedCategoryName: categoryName,
        });
      }

      // ── Contact lookup — DB only, no auto-creation ──────────────────
      const lookup = lookupContactDebug(
        { vendorName: inv.vendorName, iban: inv.iban, vatId: inv.vatId },
        contacts ?? [],
        client.own_vat_id ?? "",
        ownIbans,
      );
      const contactId = lookup.contactId;
      const matchedContact = contactId ? (contacts ?? []).find((c) => c.id === contactId) : null;
      vlog.info(
        "contact",
        contactId
          ? `Schritt 6/8: Kontakt gefunden via ${lookup.method} — ${matchedContact?.name ?? contactId}`
          : "Schritt 6/8: Kein passender Kontakt gefunden",
        {
          ...lookup,
          matchedContactName: matchedContact?.name ?? null,
        },
      );

      if (!contactId) {
        vlog.warn("contact", "Übersprungen — wartet auf Kontakt (skipped_pending_contact)", {
          vendorName: inv.vendorName,
          hint: "Kontakt in Lexware anlegen oder Kontakte synchronisieren, dann erneut ausführen",
        });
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
        vlog.error("parse", "Keine Rechnungsnummer extrahiert — failed_other", {
          vendorName: inv.vendorName,
        });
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
        vlog.info("math", "Gutschrift erkannt — Beträge auf positiv gedreht", {
          totalGross: inv.totalGross,
        });
      }

      const { ok: mathOk, reason: mathReason } = mathCheck(inv);
      (mathOk ? vlog.info : vlog.warn)(
        "math",
        mathOk
          ? "Schritt 7/8: Rechenprüfung OK"
          : `Schritt 7/8: Rechenprüfung fehlgeschlagen — ${mathReason}`,
        {
          ok: mathOk,
          reason: mathReason,
          totalGross: inv.totalGross,
          totalTax: inv.totalTax,
          taxItems: inv.taxItems,
        },
      );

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

      vlog.info("book", "Schritt 8/8: PUT an Lexware (unchecked → open)", {
        payload: payload as unknown as Record<string, unknown>,
      });
      try {
        await updateVoucherFull(apiKey, voucher.id, payload);
      } catch (e) {
        if (e instanceof LexwareVoucherLockedError) {
          vlog.warn("book", "Beleg in Lexware gesperrt (403) — failed_locked", {
            message: e.message,
          });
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
        vlog.error("book", "PUT an Lexware fehlgeschlagen", errorDetail(e));
        throw e;
      }
      vlog.info("book", "PUT erfolgreich — gebucht ✓");

      // Upload PDF into client-documents storage; best-effort signed URL.
      let pdfUrl: string | undefined;
      try {
        const path = clientDocumentPath(clientId, `${voucher.id}.pdf`);
        await uploadClientDocument(supabase, path, pdfBytes, "application/pdf");
        const { data: signed } = await getSignedDocumentUrl(supabase, path);
        pdfUrl = signed?.signedUrl;
        vlog.info("storage", "PDF im Dokumentenspeicher abgelegt", {
          path,
          hasSignedUrl: Boolean(pdfUrl),
        });
      } catch (e) {
        // Storage upload is best-effort — the voucher is already booked in Lexware.
        vlog.warn(
          "storage",
          "PDF-Speicherung fehlgeschlagen (nicht kritisch, Beleg bereits gebucht)",
          errorDetail(e),
        );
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

  const status: OrchestratorResult["status"] =
    pdfsFailed > 0 ? "completed_with_errors" : "completed";
  log.info("report", `Lauf beendet: ${status}`, {
    status,
    pdfsFound: vouchers.length,
    pdfsBooked,
    pdfsSkipped,
    pdfsFailed,
    tokensUsedTotal,
    tokensInputTotal,
    tokensOutputTotal,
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
    });
    log.info("report", "Ergebnis-Report gespeichert");
  } catch (e) {
    log.error("report", "Ergebnis-Report konnte nicht gespeichert werden", errorDetail(e));
  }
  await log.flush();

  return { status, pdfsFound: vouchers.length, pdfsBooked, pdfsSkipped, pdfsFailed };
}
