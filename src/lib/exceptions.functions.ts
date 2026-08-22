import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { decryptSecret } from "./crypto.server";
import { createLexwareVendorContact } from "./lexware.server";
import type { ExceptionRow } from "./types";

export const listExceptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        clientId: z.string().uuid().optional(),
        type: z.string().optional(),
        order: z.enum(["oldest", "newest"]).default("oldest"),
        includeResolved: z.boolean().default(false),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }): Promise<ExceptionRow[]> => {
    const { supabase } = context;
    let query = supabase
      .from("exceptions")
      .select("*")
      .order("created_at", { ascending: data.order === "newest" })
      .limit(500);
    if (!data.includeResolved) query = query.is("resolved_at", null);
    if (data.clientId) query = query.eq("client_id", data.clientId);
    if (data.type) query = query.eq("type", data.type);
    const [excRes, clientsRes] = await Promise.all([
      query,
      supabase.from("clients").select("id, name"),
    ]);
    if (excRes.error) throw new Error(excRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));

    const rows = excRes.data ?? [];
    const pendingIds = rows
      .filter((e) => e.reference_type === "pending_contact")
      .map((e) => e.reference_id);
    const itemIds = rows
      .filter((e) => e.reference_type === "run_item")
      .map((e) => e.reference_id);

    const [pendingRes, itemsRes] = await Promise.all([
      pendingIds.length > 0
        ? supabase.from("pending_contacts").select("*").in("id", pendingIds)
        : Promise.resolve({ data: [] as never[], error: null }),
      itemIds.length > 0
        ? supabase.from("run_items").select("*").in("id", itemIds)
        : Promise.resolve({ data: [] as never[], error: null }),
    ]);

    const pendingBy = new Map(
      (pendingRes.data ?? []).map((p: { id: string }) => [p.id, p]),
    );
    const itemBy = new Map((itemsRes.data ?? []).map((i: { id: string }) => [i.id, i]));

    return rows.map((e): ExceptionRow => {
      const base: ExceptionRow = {
        ...e,
        clientName: names.get(e.client_id) ?? "Unbekannt",
      };
      if (e.reference_type === "pending_contact") {
        const p = pendingBy.get(e.reference_id) as
          | { id: string; vendor_name: string; invoice_number: string | null; created_at: string }
          | undefined;
        if (p) {
          base.pendingContact = {
            id: p.id,
            clientId: e.client_id,
            vendorName: p.vendor_name,
            invoiceNumber: p.invoice_number,
            createdAt: p.created_at,
          };
        }
      }
      if (e.reference_type === "run_item") {
        const item = itemBy.get(e.reference_id) as
          | {
              id: string;
              file_name: string | null;
              vendor_name: string | null;
              invoice_number: string | null;
              invoice_date: string | null;
              total_gross: number | null;
              currency: string | null;
              category_id: string | null;
              category_name: string | null;
              confidence: number | null;
              note: string | null;
            }
          | undefined;
        if (item) {
          base.runItem = {
            id: item.id,
            fileName: item.file_name,
            vendorName: item.vendor_name,
            invoiceNumber: item.invoice_number,
            invoiceDate: item.invoice_date,
            totalGross: item.total_gross,
            currency: item.currency,
            categoryId: item.category_id,
            categoryName: item.category_name,
            confidence: item.confidence,
            note: item.note,
          };
        }
      }
      return base;
    });
  });

export const resolveMissingVat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ exceptionId: z.string().uuid(), vatId: z.string().min(4) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: exception } = await supabase
      .from("exceptions")
      .select("*")
      .eq("id", data.exceptionId)
      .maybeSingle();
    if (!exception) throw new Error("Ausnahme nicht gefunden");
    if (exception.reference_type !== "pending_contact") {
      throw new Error("Diese Ausnahme verweist nicht auf einen fehlenden Kontakt");
    }
    const { data: pending } = await supabase
      .from("pending_contacts")
      .select("*")
      .eq("id", exception.reference_id)
      .maybeSingle();
    if (!pending) throw new Error("Kontakt-Eintrag nicht gefunden");

    const { data: cred } = await supabase
      .from("client_lexware_credentials")
      .select("lexware_api_key_encrypted")
      .eq("client_id", exception.client_id)
      .maybeSingle();
    if (!cred) throw new Error("Keine Lexware-Zugangsdaten für diesen Mandanten");

    const apiKey = await decryptSecret(cred.lexware_api_key_encrypted);
    const created = await createLexwareVendorContact(apiKey, {
      name: pending.vendor_name,
      vatId: data.vatId,
    });

    await supabase.from("contacts").upsert(
      {
        id: created.id,
        client_id: exception.client_id,
        name: pending.vendor_name,
        vat_id: data.vatId,
        is_customer: false,
        is_vendor: true,
      },
      { onConflict: "id" },
    );
    await supabase
      .from("pending_contacts")
      .update({
        resolved_at: new Date().toISOString(),
        resolved_vat_id: data.vatId,
        resolved_contact_id: created.id,
      })
      .eq("id", pending.id);
    await supabase
      .from("exceptions")
      .update({ resolved_at: new Date().toISOString() })
      .eq("id", exception.id);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "pending_contact_resolved",
      clientId: exception.client_id,
      detail: { vendorName: pending.vendor_name, vatId: data.vatId },
    });
    return { ok: true };
  });

export const resolveLowConfidence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ exceptionId: z.string().uuid(), categoryId: z.string().min(1) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: exception } = await supabase
      .from("exceptions")
      .select("*")
      .eq("id", data.exceptionId)
      .maybeSingle();
    if (!exception) throw new Error("Ausnahme nicht gefunden");
    const { data: category } = await supabase
      .from("posting_categories")
      .select("id, name")
      .eq("id", data.categoryId)
      .maybeSingle();
    if (!category) throw new Error("Kategorie nicht gefunden");

    if (exception.reference_type === "run_item") {
      await supabase
        .from("run_items")
        .update({ category_id: category.id, category_name: category.name })
        .eq("id", exception.reference_id);
    }
    await supabase
      .from("exceptions")
      .update({ resolved_at: new Date().toISOString() })
      .eq("id", exception.id);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "exception_resolved",
      clientId: exception.client_id,
      detail: { type: exception.type, category: category.name },
    });
    return { ok: true };
  });

export const markExceptionResolved = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ exceptionId: z.string().uuid(), note: z.string().optional() })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: exception } = await supabase
      .from("exceptions")
      .select("id, client_id, type")
      .eq("id", data.exceptionId)
      .maybeSingle();
    if (!exception) throw new Error("Ausnahme nicht gefunden");
    const { error } = await supabase
      .from("exceptions")
      .update({ resolved_at: new Date().toISOString() })
      .eq("id", data.exceptionId);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "exception_resolved",
      clientId: exception.client_id,
      detail: { type: exception.type, note: data.note ?? null },
    });
    return { ok: true };
  });
