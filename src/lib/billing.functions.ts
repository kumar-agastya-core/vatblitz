import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import {
  getBillingProfileRow,
  insertInvoice,
  listInvoicesForClient,
  markInvoicePaid,
  markInvoiceSent,
  nextInvoiceNumber,
  upsertBillingProfile,
} from "./data/billing";
import { getClientById } from "./data/clients";
import { renderInvoicePdf } from "./invoice-pdf.server";
import { getSignedInvoiceUrl, invoicePdfPath, uploadInvoicePdf } from "./storage.server";

export const getBillingProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await getBillingProfileRow(context.supabase);
    if (error) throw new Error(error.message);
    return data;
  });

export const updateBillingProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        companyName: z.string().optional(),
        legalForm: z.string().optional(),
        street: z.string().optional(),
        zip: z.string().optional(),
        city: z.string().optional(),
        steuernummer: z.string().optional(),
        ownVatId: z.string().optional(),
        iban: z.string().optional(),
        bic: z.string().optional(),
        kleinunternehmer: z.boolean().default(false),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await upsertBillingProfile(supabase, {
      company_name: data.companyName || null,
      legal_form: data.legalForm || null,
      street: data.street || null,
      zip: data.zip || null,
      city: data.city || null,
      steuernummer: data.steuernummer || null,
      own_vat_id: data.ownVatId || null,
      iban: data.iban || null,
      bic: data.bic || null,
      kleinunternehmer: data.kleinunternehmer,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "billing_profile_updated",
      detail: null,
    });
    return { ok: true };
  });

export const listInvoices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await listInvoicesForClient(context.supabase, data.clientId);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const generateInvoice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string().uuid(),
        amount: z.number().positive(),
        periodStart: z.string(),
        periodEnd: z.string(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [{ data: client }, { data: profile }] = await Promise.all([
      getClientById(supabase, data.clientId),
      getBillingProfileRow(supabase).then((r) => r),
    ]);
    if (!client) throw new Error("Mandant nicht gefunden");

    const { data: invoiceNumber, error: numberError } = await nextInvoiceNumber(supabase);
    if (numberError) throw new Error(numberError.message);

    const issuedAt = new Date();
    const periodStart = new Date(data.periodStart);
    const periodEnd = new Date(data.periodEnd);

    const pdfBytes = await renderInvoicePdf(profile ?? null, client, {
      invoiceNumber,
      issuedAt,
      periodStart,
      periodEnd,
      amount: data.amount,
    });

    const path = invoicePdfPath(data.clientId, invoiceNumber);
    const { error: uploadError } = await uploadInvoicePdf(supabase, path, pdfBytes);
    if (uploadError) throw new Error(uploadError.message);

    const { data: invoice, error: insertError } = await insertInvoice(supabase, {
      invoice_number: invoiceNumber,
      client_id: data.clientId,
      amount: data.amount,
      period_start: data.periodStart,
      period_end: data.periodEnd,
      pdf_storage_path: path,
      status: "draft",
    });
    if (insertError) throw new Error(insertError.message);

    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "invoice_generated",
      clientId: data.clientId,
      detail: { invoiceNumber, amount: data.amount },
    });
    return invoice;
  });

export const getInvoiceDownloadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ path: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: signed, error } = await getSignedInvoiceUrl(context.supabase, data.path);
    if (error) throw new Error(error.message);
    return { url: signed.signedUrl };
  });

export const markInvoiceAsSent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await markInvoiceSent(supabase, data.id);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "invoice_marked_sent",
      detail: { invoiceId: data.id },
    });
    return { ok: true };
  });

export const markInvoiceAsPaid = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await markInvoicePaid(supabase, data.id);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "invoice_marked_paid",
      detail: { invoiceId: data.id },
    });
    return { ok: true };
  });
