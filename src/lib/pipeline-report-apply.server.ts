// Shared writer for pipeline run results — run status, run_items,
// pending_contacts (wait queue), exceptions. Used by both the external
// webhook (`/api/public/hooks/pipeline-report`, for a future standalone
// worker) and the in-process orchestrator (`pipeline-orchestrator.server.ts`)
// so both paths write identically.
import { z } from "zod";

import { normName } from "./pipeline-contacts.server";

export const reportItemSchema = z.object({
  voucherId: z.string().optional(),
  vendorName: z.string().optional(),
  contactId: z.string().optional(),
  categoryId: z.string().optional(),
  categoryName: z.string().optional(),
  invoiceNumber: z.string().optional(),
  issueDate: z.string().optional(),
  tier: z
    .enum([
      "cache",
      "filtered",
      "wide",
      "zugferd",
      "pattern",
      "vendor_dominant",
      "claude",
      "human",
      "blocked_contact",
      "exception",
    ])
    .optional(),
  taxType: z.string().optional(),
  totalGross: z.number().optional(),
  outcome: z.enum([
    "booked",
    "skipped_pending_contact",
    "failed_math_check",
    "failed_locked",
    "failed_parse_error",
    "failed_other",
    "possible_duplicate",
    "self_match",
    "insufficient_data",
    "unsupported_type",
    "blocked_contact",
    "pending_review",
    "permanently_failed",
    "failed_category",
  ]),
  errorDetail: z.string().optional(),
  blockedReason: z.string().optional(),
  costUsd: z.number().optional(),
  tokensUsed: z.number().int().nonnegative().default(0),
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  model: z.string().optional(),
  pdfUrl: z.string().url().optional(),
});

export const reportPayloadSchema = z.object({
  clientId: z.string().uuid(),
  runId: z.string().uuid().optional(),
  status: z.enum(["completed", "completed_with_errors", "failed"]),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  stats: z
    .object({
      pdfsFound: z.number().int().nonnegative().default(0),
      pdfsBooked: z.number().int().nonnegative().default(0),
      pdfsSkipped: z.number().int().nonnegative().default(0),
      pdfsFailed: z.number().int().nonnegative().default(0),
      tokensUsedTotal: z.number().int().nonnegative().default(0),
      tokensInputTotal: z.number().int().nonnegative().default(0),
      tokensOutputTotal: z.number().int().nonnegative().default(0),
    })
    .default({
      pdfsFound: 0,
      pdfsBooked: 0,
      pdfsSkipped: 0,
      pdfsFailed: 0,
      tokensUsedTotal: 0,
      tokensInputTotal: 0,
      tokensOutputTotal: 0,
    }),
  items: z.array(reportItemSchema).default([]),
  pendingContacts: z
    .array(
      z.object({
        vendorName: z.string().min(1),
        invoiceCount: z.number().int().positive().default(1),
      }),
    )
    .default([]),
  exceptions: z
    .array(
      z.object({
        type: z.enum(["missing_vat_id", "low_confidence", "hard_failure"]),
        summary: z.string().min(1),
        referenceId: z.string().uuid().optional(),
      }),
    )
    .default([]),
});

export type ReportPayload = z.infer<typeof reportPayloadSchema>;

/** Writes a completed/failed run report into pipeline_runs / run_items /
 * pending_contacts / exceptions, using the admin (service-role) client since
 * this runs outside any authenticated request context. Returns the run id. */
export async function applyPipelineReport(payload: ReportPayload): Promise<{ runId: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  let runId = payload.runId ?? null;
  if (runId) {
    const { error } = await supabaseAdmin
      .from("pipeline_runs")
      .update({
        status: payload.status,
        finished_at: payload.finishedAt ?? new Date().toISOString(),
        pdfs_found: payload.stats.pdfsFound,
        pdfs_booked: payload.stats.pdfsBooked,
        pdfs_skipped: payload.stats.pdfsSkipped,
        pdfs_failed: payload.stats.pdfsFailed,
        tokens_used_total: payload.stats.tokensUsedTotal,
        tokens_input_total: payload.stats.tokensInputTotal,
        tokens_output_total: payload.stats.tokensOutputTotal,
      })
      .eq("id", runId);
    if (error) throw new Error(error.message);
  } else {
    const { data: run, error } = await supabaseAdmin
      .from("pipeline_runs")
      .insert({
        client_id: payload.clientId,
        status: payload.status,
        started_at: payload.startedAt ?? new Date().toISOString(),
        finished_at: payload.finishedAt ?? new Date().toISOString(),
        pdfs_found: payload.stats.pdfsFound,
        pdfs_booked: payload.stats.pdfsBooked,
        pdfs_skipped: payload.stats.pdfsSkipped,
        pdfs_failed: payload.stats.pdfsFailed,
        tokens_used_total: payload.stats.tokensUsedTotal,
        tokens_input_total: payload.stats.tokensInputTotal,
        tokens_output_total: payload.stats.tokensOutputTotal,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    runId = run.id;
  }

  if (payload.items.length > 0) {
    const rows = payload.items.map((item) => ({
      run_id: runId,
      client_id: payload.clientId,
      voucher_id: item.voucherId ?? null,
      vendor_name_extracted: item.vendorName ?? null,
      contact_id: item.contactId ?? null,
      category_id: item.categoryId ?? null,
      category_name: item.categoryName ?? null,
      invoice_number: item.invoiceNumber ?? null,
      issue_date: item.issueDate ?? null,
      classification_tier: item.tier ?? null,
      tax_type: item.taxType ?? null,
      total_gross: item.totalGross ?? null,
      outcome: item.outcome,
      error_detail: item.errorDetail ?? null,
      blocked_reason: item.blockedReason ?? null,
      cost_usd: item.costUsd ?? null,
      tokens_used: item.tokensUsed,
      input_tokens: item.inputTokens,
      output_tokens: item.outputTokens,
      model_used: item.model ?? null,
      pdf_url: item.pdfUrl ?? null,
    }));

    const insertRow = async (row: (typeof rows)[number]) => {
      const { error } = await supabaseAdmin.from("run_items").insert(row);
      if (!error) return null;
      // The live database can lag behind the code for enum values (a newly
      // added run_item_outcome such as "permanently_failed" before its
      // migration reached this environment). Never lose the row over that:
      // store it as failed_other and keep the intended outcome in the
      // error detail so the run history still shows the voucher.
      if (/invalid input value for enum run_item_outcome/i.test(error.message)) {
        const fallback = {
          ...row,
          outcome: "failed_other" as const,
          error_detail: [`[${row.outcome}]`, row.error_detail].filter(Boolean).join(" "),
        };
        const { error: retryError } = await supabaseAdmin.from("run_items").insert(fallback);
        if (!retryError) return null;
        return `${row.voucher_id ?? "?"}: ${retryError.message}`;
      }
      return `${row.voucher_id ?? "?"}: ${error.message}`;
    };

    const { error: bulkError } = await supabaseAdmin.from("run_items").insert(rows);
    if (bulkError) {
      // One bad row used to sink every other voucher's result for the whole
      // run in one bulk insert. Fall back to one row at a time so a single
      // failure can't take down the rest — only surface a real error if
      // something is still left unwritten.
      console.error("run_items bulk insert failed, falling back to per-row:", bulkError.message);
      const results = await Promise.allSettled(rows.map(insertRow));
      const failures = results.map((r) => (r.status === "rejected" ? String(r.reason) : r.value));
      const unwritten = failures.filter((f): f is string => Boolean(f));
      if (unwritten.length > 0) {
        throw new Error(
          `${unwritten.length}/${rows.length} Belege konnten nicht gespeichert werden: ${unwritten.join(" | ")}`,
        );
      }
    }
  }

  for (const pending of payload.pendingContacts) {
    const { data: existing } = await supabaseAdmin
      .from("pending_contacts")
      .select("id, invoice_count_waiting")
      .eq("client_id", payload.clientId)
      .eq("status", "waiting")
      .ilike("vendor_name_extracted", pending.vendorName)
      .maybeSingle();
    if (existing) {
      await supabaseAdmin
        .from("pending_contacts")
        .update({ invoice_count_waiting: existing.invoice_count_waiting + pending.invoiceCount })
        .eq("id", existing.id);
    } else {
      await supabaseAdmin.from("pending_contacts").insert({
        client_id: payload.clientId,
        vendor_name_extracted: pending.vendorName,
        invoice_count_waiting: pending.invoiceCount,
      });
    }
  }

  if (payload.exceptions.length > 0) {
    const { error } = await supabaseAdmin.from("exceptions").insert(
      payload.exceptions.map((ex) => ({
        client_id: payload.clientId,
        type: ex.type,
        summary: ex.summary,
        reference_id: ex.referenceId ?? null,
      })),
    );
    if (error) throw new Error(error.message);
  }

  await reconcileWaitingPendingContacts(payload.clientId);

  return { runId: runId! };
}

/** A vendor can land in the wait queue and then appear in the contact list
 * moments later (the Lexware contact sync runs after the vouchers were
 * already read, or a colleague creates the contact by hand). Nothing used
 * to clear those rows, so the same vendor kept asking for a VAT ID it
 * already had. This closes every waiting entry whose normalised name now
 * matches a real contact, plus the "missing VAT ID" exception pointing at
 * it. Returns how many entries were closed. */
export async function reconcileWaitingPendingContacts(clientId: string): Promise<number> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const [pendingRes, contactRes] = await Promise.all([
    supabaseAdmin
      .from("pending_contacts")
      .select("id, vendor_name_extracted")
      .eq("client_id", clientId)
      .eq("status", "waiting"),
    supabaseAdmin.from("contacts").select("id, name, vat_id").eq("client_id", clientId),
  ]);

  const pendings = pendingRes.data ?? [];
  const contacts = contactRes.data ?? [];
  if (pendings.length === 0 || contacts.length === 0) return 0;

  // Prefer a contact that already carries a VAT ID — that is exactly what
  // the wait queue was asking for.
  const byNorm = new Map<string, { id: string; vat_id: string | null }>();
  for (const c of contacts) {
    const key = normName(c.name);
    if (!key) continue;
    const current = byNorm.get(key);
    if (!current || (!current.vat_id && c.vat_id)) byNorm.set(key, { id: c.id, vat_id: c.vat_id });
  }

  let resolved = 0;
  for (const p of pendings) {
    const hit = byNorm.get(normName(p.vendor_name_extracted));
    if (!hit) continue;
    await supabaseAdmin
      .from("pending_contacts")
      .update({
        status: "resolved",
        resolved_contact_id: hit.id,
        resolved_vat_id: hit.vat_id,
      })
      .eq("id", p.id);
    await supabaseAdmin
      .from("exceptions")
      .update({
        resolved_at: new Date().toISOString(),
        resolved_by_note: "Kontakt inzwischen in Lexware vorhanden",
      })
      .eq("type", "missing_vat_id")
      .eq("reference_id", p.id)
      .is("resolved_at", null);
    resolved += 1;
  }
  return resolved;
}
