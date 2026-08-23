import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { listAuditLogRows } from "./data/audit";
import { listClientsIdName } from "./data/clients";

export const listAuditLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        from: z.string().optional(),
        to: z.string().optional(),
        action: z.string().optional(),
        clientId: z.string().uuid().optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [logRes, clientsRes] = await Promise.all([
      listAuditLogRows(supabase, data),
      listClientsIdName(supabase),
    ]);
    if (logRes.error) throw new Error(logRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));
    return (logRes.data ?? []).map((row) => ({
      ...row,
      clientName: row.client_id ? (names.get(row.client_id) ?? null) : null,
    }));
  });
