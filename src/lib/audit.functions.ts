import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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
    let query = supabase
      .from("audit_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (data.from) query = query.gte("created_at", data.from);
    if (data.to) query = query.lte("created_at", data.to);
    if (data.action) query = query.eq("action", data.action);
    if (data.clientId) query = query.eq("client_id", data.clientId);
    const [logRes, clientsRes] = await Promise.all([
      query,
      supabase.from("clients").select("id, name"),
    ]);
    if (logRes.error) throw new Error(logRes.error.message);
    const names = new Map((clientsRes.data ?? []).map((c) => [c.id, c.name]));
    return (logRes.data ?? []).map((row) => ({
      ...row,
      clientName: row.client_id ? (names.get(row.client_id) ?? null) : null,
    }));
  });
