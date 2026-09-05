-- Detailed per-step pipeline debug logs. One row per log event, written
-- live while a run executes (the run happens inline in the triggering
-- request, but each insert commits immediately), so the Debug tab can
-- poll and show progress in real time — and after a failure, the full
-- trace of exactly which step broke and with what data.
CREATE TABLE IF NOT EXISTS public.pipeline_run_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.pipeline_runs(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  level text NOT NULL DEFAULT 'info', -- info | warn | error
  step text,                          -- setup | fetch_vouchers | voucher_detail | download | claude | parse | category | contact | math | book | storage | report
  voucher_id text,                    -- Lexware voucher id, when the event belongs to one voucher
  message text NOT NULL,
  detail jsonb,                       -- full structured payload: raw Claude response, extraction, payloads, errors
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pipeline_run_logs_run_seq_idx
  ON public.pipeline_run_logs (run_id, seq);
CREATE INDEX IF NOT EXISTS pipeline_run_logs_client_idx
  ON public.pipeline_run_logs (client_id, created_at DESC);

GRANT SELECT, INSERT, DELETE ON public.pipeline_run_logs TO authenticated;
GRANT ALL ON public.pipeline_run_logs TO service_role;

ALTER TABLE public.pipeline_run_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can manage pipeline run logs" ON public.pipeline_run_logs
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());
