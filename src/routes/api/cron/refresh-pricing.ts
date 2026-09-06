import { createFileRoute } from "@tanstack/react-router";

import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { refreshAllModelPricing } from "@/lib/pricing-refresh.server";

/**
 * Daily pricing refresh — same Lovable Cloud scheduled-trigger mechanism
 * as dispatch-runs and correction-sync (this project has no committed
 * Cloudflare Cron Trigger config to add a native one to). Re-fetches
 * Anthropic's and Google's own public pricing pages and updates
 * ai_model_pricing for whichever models it can confidently match — see
 * pricing-refresh.server.ts for exactly how, and its honesty caveat
 * (best-effort HTML parsing of public pages, not an official pricing API).
 */
export const Route = createFileRoute("/api/cron/refresh-pricing")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const unauthorized = await authenticateCronRequest(request);
        if (unauthorized) return unauthorized;
        const result = await refreshAllModelPricing(supabaseAdmin);
        return Response.json(result);
      },
    },
  },
});
