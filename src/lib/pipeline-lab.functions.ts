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
