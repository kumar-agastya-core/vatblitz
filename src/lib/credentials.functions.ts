import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { actorFromClaims, writeAudit } from "./audit.server";
import {
  getCredentialApiKeyEncrypted,
  getFullCredentialForClient,
  listAllCredentials,
  listClientsIdNameStatusOrdered,
  updateClientZuPruefenCategory,
  updateCredentialVerification,
  upsertCredential,
} from "./data/clients";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto.server";
import { testLexwareConnection } from "./lexware.server";
import type { CredentialRow } from "./types";

export const listCredentials = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CredentialRow[]> => {
    const { supabase } = context;
    const [clientsRes, credsRes] = await Promise.all([
      listClientsIdNameStatusOrdered(supabase),
      listAllCredentials(supabase),
    ]);
    if (clientsRes.error) throw new Error(clientsRes.error.message);
    const credByClient = new Map((credsRes.data ?? []).map((c) => [c.client_id, c]));
    const rows: CredentialRow[] = [];
    for (const client of clientsRes.data ?? []) {
      const cred = credByClient.get(client.id);
      let masked = "— nicht hinterlegt —";
      if (cred) {
        try {
          masked = maskSecret(await decryptSecret(cred.lexware_api_key_encrypted));
        } catch {
          masked = "••••••••";
        }
      }
      rows.push({
        clientId: client.id,
        clientName: client.name,
        clientStatus: client.status,
        maskedKey: masked,
        lastVerifiedAt: cred?.last_verified_at ?? null,
        lastVerifyStatus: cred?.last_verify_status ?? "never_tested",
        lastVerifyError: cred?.last_verify_error ?? null,
      });
    }
    return rows;
  });

export const testCredentialNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: cred } = await getFullCredentialForClient(supabase, data.clientId);
    if (!cred) throw new Error("Keine Zugangsdaten hinterlegt");
    const apiKey = await decryptSecret(cred.lexware_api_key_encrypted);
    let status: "ok" | "failed" = "ok";
    let errorMessage: string | null = null;
    let companyName: string | null = null;
    try {
      const result = await testLexwareConnection(apiKey);
      companyName = result.companyName;
    } catch (error) {
      status = "failed";
      errorMessage = error instanceof Error ? error.message : "Unbekannter Fehler";
    }
    await updateCredentialVerification(supabase, data.clientId, {
      last_verified_at: new Date().toISOString(),
      last_verify_status: status,
      last_verify_error: errorMessage,
    });
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "credential_tested",
      clientId: data.clientId,
      detail: { status, error: errorMessage },
    });
    return { ok: status === "ok", companyName, error: errorMessage };
  });

export const revealCredential = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid(), password: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const email = context.claims?.["email"];
    if (typeof email !== "string" || !email) throw new Error("Sitzung ungültig");

    const url = process.env["SUPABASE_URL"]!;
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
    const verifier = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: authError } = await verifier.auth.signInWithPassword({
      email,
      password: data.password,
    });
    if (authError) throw new Error("Passwort falsch — Anzeige verweigert");

    const { data: cred } = await getCredentialApiKeyEncrypted(context.supabase, data.clientId);
    if (!cred) throw new Error("Keine Zugangsdaten hinterlegt");
    const apiKey = await decryptSecret(cred.lexware_api_key_encrypted);
    await writeAudit(context.supabase, {
      actor: email,
      action: "credential_revealed",
      clientId: data.clientId,
      detail: null,
    });
    return { apiKey };
  });

export const replaceCredential = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ clientId: z.string().uuid(), apiKey: z.string().min(8) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    let status: "ok" | "failed" = "ok";
    let errorMessage: string | null = null;
    let zuPruefenCategoryId: string | null = null;
    try {
      const result = await testLexwareConnection(data.apiKey);
      zuPruefenCategoryId = result.zuPruefenCategory?.id ?? null;
    } catch (error) {
      status = "failed";
      errorMessage = error instanceof Error ? error.message : "Unbekannter Fehler";
    }
    if (status === "failed") throw new Error(`Verbindung fehlgeschlagen: ${errorMessage}`);

    const encrypted = await encryptSecret(data.apiKey);
    const { error } = await upsertCredential(supabase, {
      client_id: data.clientId,
      lexware_api_key_encrypted: encrypted,
      last_verified_at: new Date().toISOString(),
      last_verify_status: "ok",
      last_verify_error: null,
    });
    if (error) throw new Error(error.message);
    if (zuPruefenCategoryId) {
      await updateClientZuPruefenCategory(supabase, data.clientId, zuPruefenCategoryId);
    }
    await writeAudit(supabase, {
      actor: actorFromClaims(context.claims),
      action: "credential_rotated",
      clientId: data.clientId,
      detail: null,
    });
    return { ok: true };
  });
