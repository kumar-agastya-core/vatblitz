import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getCredentialApiKeyEncrypted, listClientsIdName } from "./data/clients";
import {
  getPendingContactById,
  getPendingContactsByIds,
  resolvePendingContactRow,
  upsertContact,
} from "./data/contacts";
import {
  getExceptionById,
  getExceptionSummaryById,
  listExceptions as listExceptionsRows,
  markExceptionResolvedById,
  resolveExceptionWithNote,
} from "./data/exceptions";
import { getPostingCategoryById } from "./data/categories";
import { getRunItemsByIds, updateRunItemCategoryFields } from "./data/runs";
import { decryptSecret } from "./crypto.server";
import { createLexwareVendorContact } from "./lexware.server";
import type { ExceptionWithRefs, PendingContact, RunItem } from "./types";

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
    const [excRes, clientsRes] = await Promise.all([
      listExceptionsRows(supabase, data),
      listClientsIdName(supabase),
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
        ? getPendingContactsByIds(supabase, pendingIds)
        : Promise.resolve({ data: [] as PendingContact[], error: null }),
      itemIds.length > 0
        ? getRunItemsByIds(supabase, itemIds)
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
    const { data: exception } = await getExceptionById(supabase, data.exceptionId);
    if (!exception) throw new Error("Ausnahme nicht gefunden");
    if (exception.type !== "missing_vat_id" || !exception.reference_id) {
      throw new Error("Diese Ausnahme verweist nicht auf einen fehlenden Kontakt");
    }
    const { data: pending } = await getPendingContactById(supabase, exception.reference_id);
    if (!pending) throw new Error("Kontakt-Eintrag nicht gefunden");

    const { data: cred } = await getCredentialApiKeyEncrypted(supabase, exception.client_id);
    if (!cred) throw new Error("Keine Lexware-Zugangsdaten für diesen Mandanten");

    const apiKey = await decryptSecret(cred.lexware_api_key_encrypted);
    const created = await createLexwareVendorContact(apiKey, {
      name: pending.vendor_name_extracted,
      vatId: data.vatId,
    });

    await upsertContact(supabase, {
      id: created.id,
      client_id: exception.client_id,
      name: pending.vendor_name_extracted,
      vat_id: data.vatId,
      role_customer: false,
      role_vendor: true,
      source: "auto_created",
      last_synced_at: new Date().toISOString(),
    });
    await resolvePendingContactRow(supabase, pending.id, {
      status: "resolved",
      resolved_vat_id: data.vatId,
      resolved_contact_id: created.id,
    });
    await markExceptionResolvedById(supabase, exception.id);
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
    const { data: exception } = await getExceptionById(supabase, data.exceptionId);
    if (!exception) throw new Error("Ausnahme nicht gefunden");
    const { data: category } = await getPostingCategoryById(supabase, data.categoryId);
    if (!category) throw new Error("Kategorie nicht gefunden");

    if (exception.reference_id) {
      await updateRunItemCategoryFields(supabase, exception.reference_id, {
        categoryId: category.id,
        categoryName: category.name,
      });
    }
    await markExceptionResolvedById(supabase, exception.id);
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
    const { data: exception } = await getExceptionSummaryById(supabase, data.exceptionId);
    if (!exception) throw new Error("Ausnahme nicht gefunden");
    const { error } = await resolveExceptionWithNote(
      supabase,
      data.exceptionId,
      data.note ?? null,
    );
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "exception_resolved",
      clientId: exception.client_id,
      detail: { type: exception.type, note: data.note ?? null },
    });
    return { ok: true };
  });
