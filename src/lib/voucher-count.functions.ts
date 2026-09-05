import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCredentialApiKeyEncrypted, listCredentialsForSync } from "./data/clients";
import { decryptSecret } from "./crypto.server";
import { fetchUncheckedVoucherCount } from "./lexware.server";

export type PendingVoucherCount = {
  count: number | null;
  error: string | null;
};

/** Live count of unchecked (uploaded-but-not-yet-booked) vouchers sitting
 * in the client's Lexware account — one cheap request (size=1, reads
 * totalElements), not the full pipeline. Called from the client detail
 * page on a 30s poll, so it stays intentionally lightweight and never
 * throws — a connection problem shows up as `error`, not a crashed page. */
export const getPendingVoucherCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ clientId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<PendingVoucherCount> => {
    const { supabase } = context;
    const { data: credRow } = await getCredentialApiKeyEncrypted(supabase, data.clientId);
    if (!credRow?.lexware_api_key_encrypted) {
      return { count: null, error: "Kein Lexware-API-Schlüssel hinterlegt" };
    }
    try {
      const apiKey = await decryptSecret(credRow.lexware_api_key_encrypted);
      const count = await fetchUncheckedVoucherCount(apiKey);
      return { count, error: null };
    } catch (e) {
      return { count: null, error: e instanceof Error ? e.message : String(e) };
    }
  });

/** Same live count, for every client at once — the /clients list's
 * "Ausstehend" column. Safe to fetch in parallel: Lexware's 2 req/sec cap
 * is per API key (per client's own Lexware account, confirmed in their
 * docs), and each client here has a separate key — so this isn't N calls
 * competing for one shared quota, it's N independent one-request calls.
 * Each client is fetched and failed independently (Promise.allSettled) so
 * one broken/slow Lexware account never blanks out the rest of the list. */
export const listPendingVoucherCounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Record<string, PendingVoucherCount>> => {
    const { supabase } = context;
    const { data: creds } = await listCredentialsForSync(supabase);
    const results: Record<string, PendingVoucherCount> = {};
    await Promise.allSettled(
      (creds ?? []).map(async (cred) => {
        try {
          const apiKey = await decryptSecret(cred.lexware_api_key_encrypted);
          const count = await fetchUncheckedVoucherCount(apiKey);
          results[cred.client_id] = { count, error: null };
        } catch (e) {
          results[cred.client_id] = {
            count: null,
            error: e instanceof Error ? e.message : String(e),
          };
        }
      }),
    );
    return results;
  });
