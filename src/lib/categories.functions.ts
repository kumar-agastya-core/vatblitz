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
import { listCredentialsForSync } from "./data/clients";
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
    const usable =
      (creds ?? []).find((c) => c.last_verify_status === "ok") ?? (creds ?? [])[0];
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
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "categories_synced",
      detail: { count: remote.length },
    });
    return { synced: remote.length };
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
