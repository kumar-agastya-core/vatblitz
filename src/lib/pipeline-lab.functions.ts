// createServerFn wrappers for Pipeline Lab. Plain logic lives in
// pipeline-lab.server.ts — this file only wires auth + input validation,
// mirroring the runs.functions.ts / pipeline-orchestrator.server.ts split
// used everywhere else in this codebase.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  labFullChain,
  labListPendingVouchers,
  labFetchVoucher,
  labExtract,
  labMatchContact,
  labVendorRules,
  labCategorize,
  labDuplicateCheck,
  labMathCheck,
  labResolveCategory,
  labPreviewPayload,
  labAttachPdf,
  labClearTestData,
  labListContactRequests,
  labCreateContactRequest,
  labApproveContactRequest,
  labRejectContactRequest,
  labListEnrichmentSuggestions,
  labCreateEnrichmentSuggestion,
  labApproveEnrichment,
  labRejectEnrichment,
  labListPendingReview,
  labApprovePendingReview,
  labRejectPendingReview,
  labDisambiguate,
  labCheckCircuitBreaker,
} from "@/lib/pipeline-lab.server";

export const labListPendingVouchersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string() }).parse(input))
  .handler(async ({ data, context }) => labListPendingVouchers(context.supabase, data.clientId));

export const labFullChainFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string(),
        voucherId: z.string().optional(),
        pdfBase64: z.string().optional(),
        stopAfter: z
          .enum([
            "fetch",
            "extraction",
            "contactMatch",
            "vendorRules",
            "categorize",
            "categoryResolve",
            "payload",
          ])
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) =>
    labFullChain(context.supabase, data.clientId, {
      voucherId: data.voucherId,
      pdfBase64: data.pdfBase64,
      stopAfter: data.stopAfter,
    }),
  );

export const labFetchVoucherFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), voucherId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labFetchVoucher(context.supabase, data.clientId, data.voucherId),
  );

export const labExtractFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), pdfBase64: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labExtract(context.supabase, data.clientId, data.pdfBase64),
  );

export const labMatchContactFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), vendorName: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labMatchContact(context.supabase, data.clientId, data.vendorName),
  );

export const labVendorRulesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), resolvedContactName: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labVendorRules(context.supabase, data.clientId, data.resolvedContactName),
  );

export const labCategorizeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), invoiceJson: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labCategorize(context.supabase, data.clientId, data.invoiceJson),
  );

export const labDuplicateCheckFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), invoiceJson: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labDuplicateCheck(context.supabase, data.clientId, data.invoiceJson),
  );

export const labMathCheckFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ invoiceJson: z.string() }).parse(input))
  .handler(async ({ data }) => labMathCheck(data.invoiceJson));

export const labResolveCategoryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), categoryName: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labResolveCategory(context.supabase, data.clientId, data.categoryName),
  );

export const labPreviewPayloadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), invoiceJson: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labPreviewPayload(context.supabase, data.clientId, data.invoiceJson),
  );

export const labAttachPdfFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string(),
        voucherId: z.string(),
        pdfBase64: z.string(),
        filename: z.string(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) =>
    labAttachPdf(context.supabase, data.clientId, data.voucherId, data.pdfBase64, data.filename),
  );

export const labClearTestDataFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string() }).parse(input))
  .handler(async ({ data, context }) => labClearTestData(context.supabase, data.clientId));

// ---- New-vendor contact creation request ---------------------------------

export const labListContactRequestsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string() }).parse(input))
  .handler(async ({ data, context }) => labListContactRequests(context.supabase, data.clientId));

export const labCreateContactRequestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string(),
        vendorName: z.string(),
        vatId: z.string().nullable(),
        taxNumber: z.string().nullable(),
        iban: z.string().nullable(),
        country: z.string().nullable(),
        voucherId: z.string(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) =>
    labCreateContactRequest(context.supabase, data.clientId, {
      vendorName: data.vendorName,
      vatId: data.vatId,
      taxNumber: data.taxNumber,
      iban: data.iban,
      country: data.country,
      voucherId: data.voucherId,
    }),
  );

export const labApproveContactRequestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), requestId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labApproveContactRequest(context.supabase, data.clientId, data.requestId),
  );

export const labRejectContactRequestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), requestId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labRejectContactRequest(context.supabase, data.clientId, data.requestId),
  );

// ---- Contact enrichment suggestions ---------------------------------------

export const labListEnrichmentSuggestionsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string() }).parse(input))
  .handler(async ({ data, context }) =>
    labListEnrichmentSuggestions(context.supabase, data.clientId),
  );

const enrichmentFieldSchema = z.record(
  z.enum(["vatId", "iban", "taxNumber", "street", "zip", "city", "email", "phone"]),
  z.string().nullable(),
);

export const labCreateEnrichmentSuggestionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string(),
        contactId: z.string(),
        local: enrichmentFieldSchema,
        extracted: enrichmentFieldSchema,
        voucherId: z.string(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) =>
    labCreateEnrichmentSuggestion(context.supabase, data.clientId, {
      contactId: data.contactId,
      local: data.local,
      extracted: data.extracted,
      voucherId: data.voucherId,
    }),
  );

export const labApproveEnrichmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), suggestionId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labApproveEnrichment(context.supabase, data.clientId, data.suggestionId),
  );

export const labRejectEnrichmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), suggestionId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labRejectEnrichment(context.supabase, data.clientId, data.suggestionId),
  );

// ---- Supervised review (Tier D) --------------------------------------------

export const labListPendingReviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string() }).parse(input))
  .handler(async ({ data, context }) => labListPendingReview(context.supabase, data.clientId));

export const labApprovePendingReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), itemId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labApprovePendingReview(context.supabase, data.clientId, data.itemId),
  );

export const labRejectPendingReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), itemId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labRejectPendingReview(context.supabase, data.clientId, data.itemId),
  );

// ---- Borderline name-match disambiguation ---------------------------------

export const labDisambiguateFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string(),
        nameA: z.string(),
        countryA: z.string().nullable(),
        nameB: z.string(),
        countryB: z.string().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) =>
    labDisambiguate(context.supabase, data.clientId, {
      nameA: data.nameA,
      countryA: data.countryA,
      nameB: data.nameB,
      countryB: data.countryB,
    }),
  );

// ---- Circuit breaker -------------------------------------------------------

export const labCheckCircuitBreakerFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string(), voucherId: z.string() }).parse(input),
  )
  .handler(async ({ data, context }) =>
    labCheckCircuitBreaker(context.supabase, data.clientId, data.voucherId),
  );
