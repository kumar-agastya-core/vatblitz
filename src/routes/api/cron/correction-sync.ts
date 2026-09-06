import { createFileRoute } from "@tanstack/react-router";

import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { listRecentBookedRunItems } from "@/lib/data/runs";
import { getCredentialApiKeyEncrypted } from "@/lib/data/clients";
import { decryptSecret } from "@/lib/crypto.server";
import { getVoucherDetail, extractBookedDecision } from "@/lib/lexware.server";
import { recordPatternConflict } from "@/lib/data/booking-patterns";

/**
 * Nightly correction sync (§5.3 CorrectionSyncWorkflow) — not a Cloudflare
 * Workflow (excluded from this build), but the same job: run on a Lovable
 * Cloud scheduled trigger hitting this route with the LOVABLE_CRON_SECRET
 * bearer token (same mechanism as the pipeline-report webhook).
 *
 * For every voucher booked in the last 90 days, re-read it from Lexware
 * and compare the category/contact still on file with what the pipeline
 * originally booked. If a human changed either:
 *   - category changed → bump conflict_count on the pattern that produced
 *     it (so it stops qualifying for Tier A), log classification_corrections.
 *   - contact changed → log identity_corrections (the alias that produced
 *     the original match is not removed automatically here — that needs
 *     the alias's normalised name, which isn't stored on run_items; left
 *     as a known gap rather than guessed at).
 *
 * Capped to 300 run_items per invocation to bound duration — a very large
 * backlog needs a few nightly runs to fully catch up, the same accepted
 * tradeoff as this project's inline (no-queue) pipeline execution.
 */
export const Route = createFileRoute("/api/cron/correction-sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return unauthorized;

        const sinceIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
        const { data: rows, error } = await listRecentBookedRunItems(supabaseAdmin, sinceIso);
        if (error) return Response.json({ error: error.message }, { status: 500 });

        const byClient = new Map<string, typeof rows>();
        for (const row of rows ?? []) {
          const list = byClient.get(row.client_id) ?? [];
          list.push(row);
          byClient.set(row.client_id, list);
        }

        let checked = 0;
        let categoryCorrections = 0;
        let identityCorrections = 0;
        const errors: string[] = [];

        for (const [clientId, items] of byClient) {
          const { data: credRow } = await getCredentialApiKeyEncrypted(supabaseAdmin, clientId);
          if (!credRow?.lexware_api_key_encrypted) continue;
          let apiKey: string;
          try {
            apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);
          } catch {
            continue;
          }

          for (const item of items!) {
            if (!item.voucher_id || !item.contact_id || !item.category_id) continue;
            checked++;
            try {
              const detail = await getVoucherDetail(apiKey, item.voucher_id);
              const booked = extractBookedDecision(detail.raw);

              if (booked.categoryId && booked.categoryId !== item.category_id) {
                await recordPatternConflict(
                  supabaseAdmin,
                  clientId,
                  item.contact_id,
                  item.category_id,
                );
                await supabaseAdmin.from("classification_corrections").insert({
                  client_id: clientId,
                  run_item_id: item.id,
                  booked_category_id: item.category_id,
                  corrected_category_id: booked.categoryId,
                });
                categoryCorrections++;
              }
              if (booked.contactId && booked.contactId !== item.contact_id) {
                await supabaseAdmin.from("identity_corrections").insert({
                  client_id: clientId,
                  run_item_id: item.id,
                  booked_contact_id: item.contact_id,
                  corrected_contact_id: booked.contactId,
                });
                identityCorrections++;
              }
            } catch (e) {
              errors.push(`${item.voucher_id}: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
        }

        return Response.json({
          ok: true,
          checked,
          categoryCorrections,
          identityCorrections,
          errors: errors.slice(0, 20),
        });
      },
    },
  },
});
