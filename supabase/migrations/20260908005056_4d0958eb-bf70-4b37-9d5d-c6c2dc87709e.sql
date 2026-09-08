ALTER TABLE public.pipeline_runs ADD COLUMN IF NOT EXISTS cancel_requested boolean NOT NULL DEFAULT false;
ALTER TYPE public.run_status ADD VALUE IF NOT EXISTS 'cancelled';