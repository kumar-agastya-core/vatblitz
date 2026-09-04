import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getCredentialApiKeyEncrypted } from "./data/clients";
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
