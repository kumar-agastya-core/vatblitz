import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import {
  archiveClient,
  getClientById,
  getClientDetailCredential,
  getClientNameById,
  getClientProfile,
  getCredentialApiKeyEncrypted,
  insertClient,
  insertClientCredential,
  insertClientProfile,
  listClientRows,
  listCredentialStatuses,
  purgeClientRow,
  updateClient,
  updateClientStatus,
} from "./data/clients";
import { requireOwner } from "./staff.server";
import {
  getBusinessTypeTemplateCategoryIds,
  getEnabledCategoryIds,
  listPostingCategories,
  upsertClientProfileCategories,
} from "./data/categories";
import {
  deleteContactsNotIn,
  getPendingContactById,
  listContactsForClient,
  listWaitingPendingContacts,
  resolvePendingContactRow,
  upsertContact,
  upsertContacts,
} from "./data/contacts";
import {
  resolveMissingVatExceptionsByReference,
  listOpenExceptionClientIds,
} from "./data/exceptions";
import { listRecentRunsForLastRun, listRunItemCategoryUsage, listRunItemsToday } from "./data/runs";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto.server";
import {
  createLexwareVendorContact,
  fetchLexwareContacts,
  testLexwareConnection,
  type LexwareContact,
} from "./lexware.server";
import type { ClientDetail, ClientListRow, Contact, PendingContact } from "./types";

const lexwareContactSchema = z.object({
  id: z.string(),
  name: z.string(),
  vatId: z.string().nullable(),
  taxNumber: z.string().nullable(),
  iban: z.string().nullable(),
  street: z.string().nullable(),
  zip: z.string().nullable(),
  city: z.string().nullable(),
  countryCode: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  roleCustomer: z.boolean(),
  roleVendor: z.boolean(),
});

function contactInsertRow(clientId: string, c: LexwareContact) {
  return {
    id: c.id,
    client_id: clientId,
    name: c.name,
    vat_id: c.vatId,
    tax_number: c.taxNumber,
    iban: c.iban,
    street: c.street,
    zip: c.zip,
    city: c.city,
    country_code: c.countryCode,
    email: c.email,
    phone: c.phone,
    role_customer: c.roleCustomer,
    role_vendor: c.roleVendor,
    source: "synced_from_lexware" as const,
    last_synced_at: new Date().toISOString(),
  };
}

export const listClients = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ClientListRow[]> => {
    const { supabase } = context;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayIso = todayStart.toISOString();

    const [clientsRes, itemsRes, excRes, runsRes, credRes] = await Promise.all([
      listClientRows(supabase),
      listRunItemsToday(supabase, todayIso),
      listOpenExceptionClientIds(supabase),
      listRecentRunsForLastRun(supabase),
      listCredentialStatuses(supabase),
    ]);
    if (clientsRes.error) throw new Error(clientsRes.error.message);

    const bookedBy = new Map<string, number>();
    const tierBy = new Map<string, { cache: number; total: number }>();
    for (const item of itemsRes.data ?? []) {
      const entry = tierBy.get(item.client_id) ?? { cache: 0, total: 0 };
      entry.total += 1;
      if (item.classification_tier === "cache") entry.cache += 1;
      tierBy.set(item.client_id, entry);
      if (item.outcome === "booked") {
        bookedBy.set(item.client_id, (bookedBy.get(item.client_id) ?? 0) + 1);
      }
    }
    const openBy = new Map<string, number>();
    for (const e of excRes.data ?? []) {
      openBy.set(e.client_id, (openBy.get(e.client_id) ?? 0) + 1);
    }
    const lastRunBy = new Map<string, string>();
    for (const run of runsRes.data ?? []) {
      if (!lastRunBy.has(run.client_id)) lastRunBy.set(run.client_id, run.started_at);
    }
    const credentialStatusBy = new Map<string, string>();
    for (const cred of credRes.data ?? []) {
      credentialStatusBy.set(cred.client_id, cred.last_verify_status);
    }

    const rows = (clientsRes.data ?? []).map((c) => {
      const tiers = tierBy.get(c.id);
      const openExceptions = openBy.get(c.id) ?? 0;
      const credentialStatus = credentialStatusBy.get(c.id) ?? null;
      return {
        ...c,
        bookedToday: bookedBy.get(c.id) ?? 0,
        openExceptions,
        cacheHitRate: tiers && tiers.total > 0 ? tiers.cache / tiers.total : null,
        lastRunAt: lastRunBy.get(c.id) ?? null,
        credentialStatus,
        riskScore: clientRiskScore({
          status: c.status,
          openExceptions,
          credentialFailed: credentialStatus === "failed",
        }),
      };
    });

    // Needs-attention clients float to the top: broken connection + open
    // exceptions first, then broken connection alone, then open exceptions,
    // then onboarding, then paused, then everything healthy. Ties break by
    // most recently active.
    return rows.sort((a, b) => {
      const diff = a.riskScore - b.riskScore;
      if (diff !== 0) return diff;
      return (b.lastRunAt ?? "").localeCompare(a.lastRunAt ?? "");
    });
  });

function clientRiskScore(input: {
  status: string;
  openExceptions: number;
  credentialFailed: boolean;
}): number {
  const { status, openExceptions, credentialFailed } = input;
  if (credentialFailed && openExceptions > 0) return 0;
  if (credentialFailed) return 1;
  if (openExceptions > 0) return 2;
  if (status === "onboarding") return 3;
  if (status === "paused") return 4;
  return 5;
}

export const getClientDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<ClientDetail> => {
    const { supabase } = context;
    const { data: client, error } = await getClientById(supabase, data.id);
    if (error) throw new Error(error.message);
    if (!client) throw new Error("Mandant nicht gefunden");

    const [credRes, profileRes] = await Promise.all([
      getClientDetailCredential(supabase, data.id),
      getClientProfile(supabase, data.id),
    ]);

    let maskedKey: string | null = null;
    if (credRes.data) {
      try {
        maskedKey = maskSecret(await decryptSecret(credRes.data.lexware_api_key_encrypted));
      } catch {
        maskedKey = "••••••••";
      }
    }

    return {
      client,
      credential: credRes.data
        ? {
            id: credRes.data.id,
            last_verified_at: credRes.data.last_verified_at,
            last_verify_status: credRes.data.last_verify_status,
            last_verify_error: credRes.data.last_verify_error,
            maskedKey,
          }
        : null,
      profile: profileRes.data ?? null,
    };
  });

export const testApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ apiKey: z.string().min(8) }).parse(input))
  .handler(async ({ data }) => {
    try {
      return await testLexwareConnection(data.apiKey);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : "Verbindung fehlgeschlagen");
    }
  });

export const previewContactsImport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ apiKey: z.string().min(8) }).parse(input))
  .handler(async ({ data }): Promise<{ contacts: LexwareContact[]; duplicates: string[][] }> => {
    const contacts = await fetchLexwareContacts(data.apiKey);
    const byName = new Map<string, LexwareContact[]>();
    for (const c of contacts) {
      const key = c.name.trim().toLowerCase();
      byName.set(key, [...(byName.get(key) ?? []), c]);
    }
    const duplicates: string[][] = [];
    const dupeIds = new Set<string>();
    for (const group of byName.values()) {
      if (group.length > 1) {
        duplicates.push(group.map((g) => g.id));
        for (const g of group) dupeIds.add(g.id);
      }
    }
    // Default: keep only the first entry of each duplicate group.
    const filtered = contacts.filter((c) => {
      if (!dupeIds.has(c.id)) return true;
      const group = byName.get(c.name.trim().toLowerCase());
      return group?.[0]?.id === c.id;
    });
    return { contacts: filtered, duplicates };
  });

export const createClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        name: z.string().min(1),
        legalForm: z.string().optional(),
        businessType: z.string().optional(),
        ownVatId: z.string().optional(),
        ownIbans: z.array(z.string()).default([]),
        apiKey: z.string().min(8),
        zuPruefenCategoryId: z.string().nullable().optional(),
        categoryIds: z.array(z.string()).default([]),
        schedule: z.string().default("manual_only"),
        activate: z.boolean().default(false),
        monthlyFee: z.number().nullable().optional(),
        contacts: z.array(lexwareContactSchema).default([]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const encrypted = await encryptSecret(data.apiKey);
    const { data: client, error } = await insertClient(supabase, {
      name: data.name,
      legal_form: data.legalForm || null,
      business_type: data.businessType || null,
      own_vat_id: data.ownVatId || null,
      own_ibans: data.ownIbans,
      status: data.activate ? "active" : "onboarding",
      automation_schedule: data.schedule,
      zu_pruefen_category_id: data.zuPruefenCategoryId ?? null,
      monthly_fee: data.monthlyFee ?? null,
    });
    if (error) throw new Error(error.message);

    const { error: credError } = await insertClientCredential(supabase, {
      client_id: client.id,
      lexware_api_key_encrypted: encrypted,
      last_verified_at: new Date().toISOString(),
      last_verify_status: "ok",
    });
    if (credError) throw new Error(credError.message);

    const { error: profileError } = await insertClientProfile(supabase, {
      client_id: client.id,
      enabled_category_ids: data.categoryIds,
    });
    if (profileError) throw new Error(profileError.message);

    if (data.contacts.length > 0) {
      const { error: contactError } = await upsertContacts(
        supabase,
        data.contacts.map((c) => contactInsertRow(client.id, c)),
      );
      if (contactError) throw new Error(contactError.message);
    }

    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "client_created",
      clientId: client.id,
      detail: { name: client.name, contactsImported: data.contacts.length },
    });
    return { id: client.id };
  });

export const updateClientSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        name: z.string().min(1),
        legalForm: z.string().optional(),
        businessType: z.string().optional(),
        ownVatId: z.string().optional(),
        ownIbans: z.array(z.string()).default([]),
        schedule: z.string().default("manual_only"),
        supervised: z.boolean().default(true),
        zuPruefenCategoryId: z.string().nullable().optional(),
        claudeModel: z.string().nullable().optional(),
        monthlyFee: z.number().nullable().optional(),
        contactName: z.string().optional(),
        contactEmail: z.string().email().optional().or(z.literal("")),
        contactPhone: z.string().optional(),
        billingEmail: z.string().email().optional().or(z.literal("")),
        steuernummer: z.string().optional(),
        street: z.string().optional(),
        zip: z.string().optional(),
        city: z.string().optional(),
        filingFrequency: z.enum(["monthly", "quarterly", "yearly"]).nullable().optional(),
        dauerfristverlaengerung: z.boolean().default(false),
        nextVatDeadline: z.string().nullable().optional(),
        lastFilingAt: z.string().nullable().optional(),
        steuerberaterName: z.string().optional(),
        steuerberaterEmail: z.string().email().optional().or(z.literal("")),
        engagementStartedAt: z.string().nullable().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await updateClient(supabase, data.id, {
      name: data.name,
      legal_form: data.legalForm || null,
      business_type: data.businessType || null,
      own_vat_id: data.ownVatId || null,
      own_ibans: data.ownIbans,
      automation_schedule: data.schedule,
      supervised: data.supervised,
      zu_pruefen_category_id: data.zuPruefenCategoryId ?? null,
      claude_model: data.claudeModel ?? null,
      monthly_fee: data.monthlyFee ?? null,
      contact_name: data.contactName || null,
      contact_email: data.contactEmail || null,
      contact_phone: data.contactPhone || null,
      billing_email: data.billingEmail || null,
      steuernummer: data.steuernummer || null,
      street: data.street || null,
      zip: data.zip || null,
      city: data.city || null,
      filing_frequency: data.filingFrequency ?? null,
      dauerfristverlaengerung: data.dauerfristverlaengerung,
      next_vat_deadline: data.nextVatDeadline || null,
      last_filing_at: data.lastFilingAt || null,
      steuerberater_name: data.steuerberaterName || null,
      steuerberater_email: data.steuerberaterEmail || null,
      engagement_started_at: data.engagementStartedAt || null,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "client_updated",
      clientId: data.id,
      detail: { name: data.name },
    });
    return { ok: true };
  });

export const setClientStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ id: z.string().uuid(), status: z.enum(["active", "paused", "onboarding"]) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await updateClientStatus(supabase, data.id, data.status);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: data.status === "paused" ? "client_paused" : "client_resumed",
      clientId: data.id,
      detail: { status: data.status },
    });
    return { ok: true };
  });

// The default "delete" action from the UI is a soft delete — GoBD requires
// 10-year retention of bookkeeping records, so a client's booking history
// can't just disappear the moment they leave, even at their own request.
export const deleteClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), confirmName: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: client } = await getClientNameById(supabase, data.id);
    if (!client) throw new Error("Mandant nicht gefunden");
    if (client.name.trim().toLowerCase() !== data.confirmName.trim().toLowerCase()) {
      throw new Error("Der eingegebene Name stimmt nicht mit dem Mandanten überein");
    }
    const { error } = await archiveClient(supabase, data.id);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "client_archived",
      clientId: data.id,
      detail: { name: client.name },
    });
    return { ok: true };
  });

// Real, irreversible delete. Owner-only, and a separate, rarer action from
// archiving — for genuine GDPR erasure requests, not routine offboarding.
export const purgeClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), confirmName: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOwner(supabase, userId);
    const { data: client } = await getClientNameById(supabase, data.id);
    if (!client) throw new Error("Mandant nicht gefunden");
    if (client.name.trim().toLowerCase() !== data.confirmName.trim().toLowerCase()) {
      throw new Error("Der eingegebene Name stimmt nicht mit dem Mandanten überein");
    }
    const { error } = await purgeClientRow(supabase, data.id);
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "client_purged",
      clientId: null,
      detail: { name: client.name },
    });
    return { ok: true };
  });

export const getCategoryProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const [profileRes, catsRes, itemsRes] = await Promise.all([
      getEnabledCategoryIds(supabase, data.clientId),
      listPostingCategories(supabase),
      listRunItemCategoryUsage(supabase, data.clientId, monthStart.toISOString()),
    ]);
    if (catsRes.error) throw new Error(catsRes.error.message);
    const usage = new Map<string, number>();
    for (const item of itemsRes.data ?? []) {
      if (item.category_id) usage.set(item.category_id, (usage.get(item.category_id) ?? 0) + 1);
    }
    return {
      enabledCategoryIds: profileRes.data?.enabled_category_ids ?? [],
      categories: (catsRes.data ?? []).map((c) => ({
        ...c,
        usageThisMonth: usage.get(c.id) ?? 0,
      })),
    };
  });

export const saveCategoryProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid(), categoryIds: z.array(z.string()) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await upsertClientProfileCategories(
      supabase,
      data.clientId,
      data.categoryIds,
    );
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "category_profile_updated",
      clientId: data.clientId,
      detail: { count: data.categoryIds.length },
    });
    return { ok: true };
  });

export const getTemplateSuggestion = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ businessType: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: tpl } = await getBusinessTypeTemplateCategoryIds(
      context.supabase,
      data.businessType,
    );
    return { categoryIds: tpl?.category_ids ?? [] };
  });

export const listContacts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<Contact[]> => {
    const { data: rows, error } = await listContactsForClient(context.supabase, data.clientId);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const listPendingContacts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<PendingContact[]> => {
    const { data: rows, error } = await listWaitingPendingContacts(context.supabase, data.clientId);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/** Full sync, not a one-way import — the local `contacts` mirror ends up
 * exactly matching Lexware's current vendor list: new/changed ones are
 * upserted, and any local contact no longer returned by Lexware (deleted
 * or un-vendored on their side) is removed here too. An empty response
 * from Lexware legitimately empties the local table (see
 * deleteContactsNotIn's doc comment for why that's safe). */
export const importContacts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: cred } = await getCredentialApiKeyEncrypted(supabase, data.clientId);
    if (!cred) throw new Error("Keine Zugangsdaten hinterlegt");
    const apiKey = await decryptSecret(cred.lexware_api_key_encrypted);
    const contacts = await fetchLexwareContacts(apiKey);
    if (contacts.length > 0) {
      const { error } = await upsertContacts(
        supabase,
        contacts.map((c) => contactInsertRow(data.clientId, c)),
      );
      if (error) throw new Error(error.message);
    }
    const { error: deleteError, deletedIds } = await deleteContactsNotIn(
      supabase,
      data.clientId,
      contacts.map((c) => c.id),
    );
    if (deleteError) throw new Error(deleteError.message);
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "contacts_imported",
      clientId: data.clientId,
      detail: { count: contacts.length, removed: deletedIds.length },
    });
    return { imported: contacts.length, removed: deletedIds.length };
  });

export const resolvePendingContact = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ pendingContactId: z.string().uuid(), vatId: z.string().min(4) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: pending } = await getPendingContactById(supabase, data.pendingContactId);
    if (!pending) throw new Error("Eintrag nicht gefunden");

    const { data: cred } = await getCredentialApiKeyEncrypted(supabase, pending.client_id);
    if (!cred) throw new Error("Keine Lexware-Zugangsdaten für diesen Mandanten");

    const apiKey = await decryptSecret(cred.lexware_api_key_encrypted);
    const created = await createLexwareVendorContact(apiKey, {
      name: pending.vendor_name_extracted,
      vatId: data.vatId,
    });

    await upsertContact(supabase, {
      id: created.id,
      client_id: pending.client_id,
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
    await resolveMissingVatExceptionsByReference(supabase, pending.id);

    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "pending_contact_resolved",
      clientId: pending.client_id,
      detail: { vendorName: pending.vendor_name_extracted, vatId: data.vatId },
    });
    return { ok: true, contactId: created.id };
  });
