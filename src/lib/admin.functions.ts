import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";

export const getSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) throw new Error("Status konnte nicht geprüft werden");
  const total = (data as unknown as { total?: number }).total ?? data.users.length;
  return { needsSetup: total === 0 };
});

export const createAdminAccount = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({ email: z.string().email(), password: z.string().min(8) })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: list, error: listError } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1,
    });
    if (listError) throw new Error("Status konnte nicht geprüft werden");
    const existing =
      (list as unknown as { total?: number }).total ?? list?.users?.length ?? 0;
    if (existing > 0) throw new Error("Es existiert bereits ein Admin-Konto");
    const { error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getAdminPreferences = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("admin_preferences")
      .select("*")
      .eq("singleton", true)
      .maybeSingle();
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
    const { error } = await context.supabase.from("admin_preferences").upsert(
      {
        singleton: true,
        notify_on_exceptions: data.notifyOnExceptions,
        exception_age_threshold_days: data.exceptionAgeThresholdDays,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "singleton" },
    );
    if (error) throw new Error(error.message);
    await writeAudit(context.supabase, {
      actor: actorFromClaims(context.claims),
      action: "preferences_updated",
      detail: data,
    });
    return { ok: true };
  });
