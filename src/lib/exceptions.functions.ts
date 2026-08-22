import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { actorFromClaims, writeAudit } from "./audit.server";
import { decryptSecret } from "./crypto.server";
import { createLexwareVendorContact } from "./lexware.server";
import type { ExceptionWithRefs, PendingContact, RunItem } from "./types";

type ExceptionType = Database["public"]["Enums"]["exception_type"];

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
  .handler(async ({ data, context }): Promise<ExceptionWithRefs[]> => {
    const { supabase } = context;
    let query = supabase
      .from("exceptions")
      .select("*")
      .order("created_at", { ascending: data.order === "oldest" })
      .limit(500);
    if (!data.includeResolved) query = query.is("resolved_at", null);
    if (data.clientId) query = query.eq("client_id", data.clientId);
    if (data.type) query = query.eq("type", data.type as ExceptionType);
    const [excRes, clientsRes] = await Promise.all([
      query,
      supabase.from("clients").select("id, name"),
    ]);
    if (excRes.error) throw new Error(excRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));

    const rows = excRes.data ?? [];
    const pendingIds = rows
      .filter((e) => e.type === "missing_vat_id" && e.reference_id)
      .map((e) => e.reference_id!);
    const itemIds = rows
      .filter((e) => e.type !== "missing_vat_id" && e.reference_id)
      .map((e) => e.reference_id!);

    const [pendingRes, itemsRes] = await Promise.all([
      pendingIds.length > 0
        ? supabase.from("pending_contacts").select("*").in("id", pendingIds)
        : Promise.resolve({ data: [] as PendingContact[], error: null }),
      itemIds.length > 0
        ? supabase.from("run_items").select("*").in("id", itemIds)
        : Promise.resolve({ data: [] as RunItem[], error: null }),
    ]);

    const pendingBy = new Map((pendingRes.data ?? []).map((p) => [p.id, p]));
    const itemBy = new Map((itemsRes.data ?? []).map((i) => [i.id, i]));

    return rows.map((e): ExceptionWithRefs => {
      const isPendingRef = e.type === "missing_vat_id";
      return {
        ...e,
        clientName: names.get(e.client_id) ?? "Unbekannt",
        pendingContact:
          isPendingRef && e.reference_id
            ? (pendingBy.get(e.reference_id) ?? null)
            : null,
        runItem:
          !isPendingRef && e.reference_id
            ? (itemBy.get(e.reference_id) ?? null)
            : null,
      };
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
    if (exception.type !== "missing_vat_id" || !exception.reference_id) {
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
      name: pending.vendor_name_extracted,
      vatId: data.vatId,
    });

    await supabase.from("contacts").upsert(
      {
        id: created.id,
        client_id: exception.client_id,
        name: pending.vendor_name_extracted,
        vat_id: data.vatId,
        role_customer: false,
        role_vendor: true,
        source: "auto_created",
        last_synced_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    await supabase
      .from("pending_contacts")
      .update({
        status: "resolved",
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
      detail: { vendorName: pending.vendor_name_extracted, vatId: data.vatId },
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

    if (exception.reference_id) {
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
      .update({
        resolved_at: new Date().toISOString(),
        resolved_by_note: data.note ?? null,
      })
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
