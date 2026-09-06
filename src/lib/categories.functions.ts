import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import {
  listAllEnabledCategoryIds,
  listBusinessTypeTemplates,
  listPostingCategories,
  updateBusinessTypeTemplate,
  upsertPostingCategories,
} from "./data/categories";
import {
  listClientsWithZuPruefenCategory,
  listCredentialsForSync,
  updateClientZuPruefenCategory,
} from "./data/clients";
import { decryptSecret } from "./crypto.server";
import { fetchLexwarePostingCategories } from "./lexware.server";

export const listCategories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const [catsRes, profilesRes] = await Promise.all([
      listPostingCategories(supabase),
      listAllEnabledCategoryIds(supabase),
    ]);
    if (catsRes.error) throw new Error(catsRes.error.message);
    const usedBy = new Map<string, number>();
    for (const profile of profilesRes.data ?? []) {
      for (const id of profile.enabled_category_ids ?? []) {
        usedBy.set(id, (usedBy.get(id) ?? 0) + 1);
      }
    }
    const lastSyncedAt = (catsRes.data ?? []).reduce<string | null>(
      (latest, c) =>
        c.last_synced_at && (!latest || c.last_synced_at > latest) ? c.last_synced_at : latest,
      null,
    );
    return {
      categories: (catsRes.data ?? []).map((c) => ({ ...c, usedBy: usedBy.get(c.id) ?? 0 })),
      lastSyncedAt,
    };
  });

export const syncCategories = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid().optional() }).parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: creds, error } = await listCredentialsForSync(supabase, data.clientId);
    if (error) throw new Error(error.message);
    const usable = (creds ?? []).find((c) => c.last_verify_status === "ok") ?? (creds ?? [])[0];
    if (!usable) {
      throw new Error(
        "Keine Lexware-Verbindung vorhanden — lege zuerst einen Mandanten mit API-Schlüssel an",
      );
    }
    const apiKey = await decryptSecret(usable.lexware_api_key_encrypted);
    const remote = await fetchLexwarePostingCategories(apiKey);
    if (remote.length > 0) {
      const { error: upsertError } = await upsertPostingCategories(
        supabase,
        remote.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type,
          group_name: c.groupName,
          split_allowed: c.splitAllowed,
          contact_required: c.contactRequired,
          last_synced_at: new Date().toISOString(),
        })),
      );
      if (upsertError) throw new Error(upsertError.message);
    }

    // Self-heal a stale zu_pruefen_category_id — it's only ever set once,
    // at credential-save time (testLexwareConnection's name-match), and
    // never refreshed after. If Lexware's "Zu prüfen" category got deleted
    // and recreated since (a new UUID), every fallback booking hits a
    // 406 "referenced_category_does_not_exist" forever, with nothing else
    // ever re-checking it. Re-resolve it here the same way, by name, for
    // any client whose stored id no longer appears in the fresh sync.
    let healedZuPruefen = 0;
    if (remote.length > 0) {
      const remoteIds = new Set(remote.map((c) => c.id));
      const freshZuPruefen = remote.find((c) => c.name.toLowerCase().includes("zu prüfen"));
      if (freshZuPruefen) {
        const { data: clientsWithZp } = await listClientsWithZuPruefenCategory(supabase);
        for (const c of clientsWithZp ?? []) {
          if (c.zu_pruefen_category_id && !remoteIds.has(c.zu_pruefen_category_id)) {
            await updateClientZuPruefenCategory(supabase, c.id, freshZuPruefen.id);
            healedZuPruefen += 1;
          }
        }
      }
    }

    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "categories_synced",
      detail: { count: remote.length, healedZuPruefen },
    });
    return { synced: remote.length, healedZuPruefen };
  });

export const listTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await listBusinessTypeTemplates(context.supabase);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const updateTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        businessType: z.string().min(1),
        categoryIds: z.array(z.string()),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await updateBusinessTypeTemplate(
      context.supabase,
      data.businessType,
      data.categoryIds,
    );
    if (error) throw new Error(error.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "template_updated",
      detail: { businessType: data.businessType, count: data.categoryIds.length },
    });
    return { ok: true };
  });
