// §5.1 "Day-one bootstrap from Lexware history": aggregates the client's
// already-booked vouchers into booking_patterns so Tier B is live for
// every vendor with ≥5 historical bookings in one category, without
// waiting for the pipeline to re-learn from scratch.
//
// Capped to one page (default 50 vouchers) per call — each voucher needs
// its own throttled Lexware GET for the booked category (the list endpoint
// doesn't return it), so processing "12–24 months" in a single inline
// request isn't realistic on this project's no-queue execution model. The
// UI calls this repeatedly ("import next batch") until hasMore is false.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCredentialApiKeyEncrypted } from "./data/clients";
import { listPostingCategories } from "./data/categories";
import { insertHistoryPattern } from "./data/booking-patterns";
import { decryptSecret } from "./crypto.server";
import { fetchBookedVouchersPage, getVoucherDetail, extractBookedDecision } from "./lexware.server";

export type HistoryBootstrapResult = {
  processed: number;
  patternsWritten: number;
  hasMore: boolean;
  totalPages: number;
  errors: string[];
};

export const runHistoryBootstrapBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ clientId: z.string().uuid(), page: z.number().int().nonnegative().default(0) })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<HistoryBootstrapResult> => {
    const { supabase } = context;
    const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, data.clientId);
    if (!credRow?.lexware_api_key_encrypted)
      throw new Error("Kein Lexware-API-Schlüssel hinterlegt");
    const apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);

    const { data: categories } = await listPostingCategories(supabase);
    const categoryGroupLookup = new Map((categories ?? []).map((c) => [c.id, c.group_name]));

    const size = 50;
    const { items, totalPages } = await fetchBookedVouchersPage(apiKey, data.page, size);

    const counts = new Map<string, { contactId: string; categoryId: string; count: number }>();
    const errors: string[] = [];
    for (const voucher of items) {
      try {
        const detail = await getVoucherDetail(apiKey, voucher.id);
        const booked = extractBookedDecision(detail.raw);
        if (!booked.contactId || !booked.categoryId) continue;
        const key = `${booked.contactId}::${booked.categoryId}`;
        const existing = counts.get(key);
        if (existing) existing.count++;
        else
          counts.set(key, { contactId: booked.contactId, categoryId: booked.categoryId, count: 1 });
      } catch (e) {
        errors.push(`${voucher.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    let patternsWritten = 0;
    for (const { contactId, categoryId, count } of counts.values()) {
      const { error } = await insertHistoryPattern(supabase, {
        clientId: data.clientId,
        contactId,
        categoryId,
        categoryGroup: categoryGroupLookup.get(categoryId) ?? null,
        hitCount: count,
      });
      if (!error) patternsWritten++;
    }

    return {
      processed: items.length,
      patternsWritten,
      hasMore: data.page + 1 < totalPages,
      totalPages,
      errors: errors.slice(0, 10),
    };
  });
