ALTER TABLE public.run_items
  ADD COLUMN IF NOT EXISTS model_used text,
  ADD COLUMN IF NOT EXISTS input_tokens integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS output_tokens integer NOT NULL DEFAULT 0;

ALTER TABLE public.pipeline_runs
  ADD COLUMN IF NOT EXISTS tokens_input_total integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tokens_output_total integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.ai_model_pricing (
  model text PRIMARY KEY,
  input_usd_per_million numeric NOT NULL DEFAULT 0,
  output_usd_per_million numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_model_pricing TO authenticated;
GRANT ALL ON public.ai_model_pricing TO service_role;

ALTER TABLE public.ai_model_pricing ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can manage model pricing" ON public.ai_model_pricing
  FOR ALL TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

CREATE TRIGGER set_ai_model_pricing_updated_at
  BEFORE UPDATE ON public.ai_model_pricing
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();