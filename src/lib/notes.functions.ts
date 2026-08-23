import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import type { ClientNote } from "./types";

export const listClientNotes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<ClientNote[]> => {
    const { data: rows, error } = await context.supabase
      .from("client_notes")
      .select("*")
      .eq("client_id", data.clientId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const addClientNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid(), body: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const actor = actorFromClaims(context.claims);
    const { error } = await supabase.from("client_notes").insert({
      client_id: data.clientId,
      author: actor,
      body: data.body,
    });
    if (error) throw new Error(error.message);
    await writeAudit(supabase, {
      actor,
      action: "client_note_added",
      clientId: data.clientId,
      detail: { preview: data.body.slice(0, 120) },
    });
    return { ok: true };
  });
