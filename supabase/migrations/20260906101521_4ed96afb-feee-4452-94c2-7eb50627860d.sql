CREATE TABLE IF NOT EXISTS public.pipeline_run_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.pipeline_runs(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  level text NOT NULL DEFAULT 'info',
  step text,
  voucher_id text,
  message text NOT NULL,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pipeline_run_logs_run_seq_idx
  ON public.pipeline_run_logs (run_id, seq);
CREATE INDEX IF NOT EXISTS pipeline_run_logs_client_idx
  ON public.pipeline_run_logs (client_id, created_at DESC);

GRANT SELECT, INSERT, DELETE ON public.pipeline_run_logs TO authenticated;
GRANT ALL ON public.pipeline_run_logs TO service_role;

ALTER TABLE public.pipeline_run_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'pipeline_run_logs' AND policyname = 'Staff can manage pipeline run logs') THEN
    CREATE POLICY "Staff can manage pipeline run logs" ON public.pipeline_run_logs
      FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());
  END IF;
END $$;