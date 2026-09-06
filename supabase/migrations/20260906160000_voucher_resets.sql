// voucher reset v1
-- Non-destructive "forget past failures" marker for the circuit breaker in
-- pipeline-orchestrator.server.ts. Never mutates/deletes existing run_items
-- (keeps the GoBD-compliant audit trail intact) — the circuit breaker just
-- ignores any run_items older than a voucher's reset_at when counting
-- consecutive failures, giving it a clean slate to retry.
CREATE TABLE IF NOT EXISTS public.voucher_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  voucher_id text NOT NULL,
  reset_at timestamptz NOT NULL DEFAULT now(),
  reset_by text,
  UNIQUE (client_id, voucher_id)
);

GRANT SELECT, INSERT, UPDATE ON public.voucher_resets TO authenticated;
GRANT ALL ON public.voucher_resets TO service_role;
