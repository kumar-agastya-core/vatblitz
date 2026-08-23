import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import { getAdminPreferencesRow, upsertAdminPreferences } from "./data/admin";
import { insertStaffRole } from "./data/staff";

export const getSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) throw new Error("Status konnte nicht geprüft werden");
  const total = (data as unknown as { total?: number }).total ?? data.users.length;
  return { needsSetup: total === 0 };
});

export const createAdminAccount = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z.object({ email: z.string().email(), password: z.string().min(8) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: list, error: listError } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1,
    });
    if (listError) throw new Error("Status konnte nicht geprüft werden");
    const existing = (list as unknown as { total?: number }).total ?? list?.users?.length ?? 0;
    if (existing > 0) throw new Error("Es existiert bereits ein Admin-Konto");
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
    });
    if (error) throw new Error(error.message);
    // First-ever account becomes owner. Every account after this one is
    // created by invite (no signup form anywhere in this app) and would be
    // seeded as 'staff' by whatever invite flow creates it.
    const { error: roleError } = await insertStaffRole(supabaseAdmin, {
      user_id: created.user.id,
      role: "owner",
    });
    if (roleError) throw new Error(roleError.message);
    return { ok: true };
  });

export const getAdminPreferences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await getAdminPreferencesRow(context.supabase);
    return {
      notifyOnExceptions: data?.notify_on_exceptions ?? true,
      exceptionAgeThresholdDays: data?.exception_age_threshold_days ?? 3,
    };
  });

export const updateAdminPreferences = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        notifyOnExceptions: z.boolean(),
        exceptionAgeThresholdDays: z.number().int().min(1).max(90),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await upsertAdminPreferences(context.supabase, {
      notifyOnExceptions: data.notifyOnExceptions,
      exceptionAgeThresholdDays: data.exceptionAgeThresholdDays,
    });
    if (error) throw new Error(error.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "preferences_updated",
      detail: data,
    });
    return { ok: true };
  });
