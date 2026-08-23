import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const itemSchema = z.object({
  voucherId: z.string().optional(),
  vendorName: z.string().optional(),
  categoryId: z.string().optional(),
  categoryName: z.string().optional(),
  tier: z.enum(["cache", "filtered", "wide"]).optional(),
  taxType: z.string().optional(),
  totalGross: z.number().optional(),
  outcome: z.enum([
    "booked",
    "skipped_pending_contact",
    "failed_math_check",
    "failed_locked",
    "failed_parse_error",
    "failed_other",
  ]),
  errorDetail: z.string().optional(),
  tokensUsed: z.number().int().nonnegative().default(0),
  pdfUrl: z.string().url().optional(),
});

const payloadSchema = z.object({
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
    })
    .default({ pdfsFound: 0, pdfsBooked: 0, pdfsSkipped: 0, pdfsFailed: 0, tokensUsedTotal: 0 }),
  items: z.array(itemSchema).default([]),
  pendingContacts: z
    .array(z.object({ vendorName: z.string().min(1), invoiceCount: z.number().int().positive().default(1) }))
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

/**
 * Ingestion endpoint for the external bookkeeping pipeline worker.
 * Auth: `apikey` header must match the project's publishable/anon key.
 */
export const Route = createFileRoute("/api/public/hooks/pipeline-report")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey =
          request.headers.get("apikey") ??
          request.headers.get("authorization")?.replace(/^Bearer /i, "");
        const expectedKeys = [
          process.env["SUPABASE_ANON_KEY"],
          process.env["SUPABASE_PUBLISHABLE_KEY"],
        ].filter(Boolean);
        if (!apiKey || !expectedKeys.includes(apiKey)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        let payload: z.infer<typeof payloadSchema>;
        try {
          payload = payloadSchema.parse(await request.json());
        } catch (error) {
          return Response.json(
            { error: "Invalid payload", detail: error instanceof Error ? error.message : String(error) },
            { status: 400 },
          );
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Resolve or update the pipeline run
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
            })
            .eq("id", runId);
          if (error) return Response.json({ error: error.message }, { status: 500 });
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
            })
            .select("id")
            .single();
          if (error) return Response.json({ error: error.message }, { status: 500 });
          runId = run.id;
        }

        // Run items
        if (payload.items.length > 0) {
          const { error } = await supabaseAdmin.from("run_items").insert(
            payload.items.map((item) => ({
              run_id: runId,
              client_id: payload.clientId,
              voucher_id: item.voucherId ?? null,
              vendor_name_extracted: item.vendorName ?? null,
              category_id: item.categoryId ?? null,
              category_name: item.categoryName ?? null,
              classification_tier: item.tier ?? null,
              tax_type: item.taxType ?? null,
              total_gross: item.totalGross ?? null,
              outcome: item.outcome,
              error_detail: item.errorDetail ?? null,
              tokens_used: item.tokensUsed,
              pdf_url: item.pdfUrl ?? null,
            })),
          );
          if (error) return Response.json({ error: error.message }, { status: 500 });
        }

        // Pending contacts (wait queue for missing VAT IDs)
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

        // Exceptions
        if (payload.exceptions.length > 0) {
          const { error } = await supabaseAdmin.from("exceptions").insert(
            payload.exceptions.map((ex) => ({
              client_id: payload.clientId,
              type: ex.type,
              summary: ex.summary,
              reference_id: ex.referenceId ?? null,
            })),
          );
          if (error) return Response.json({ error: error.message }, { status: 500 });
        }

        return Response.json({ ok: true, runId });
      },
    },
  },
});
