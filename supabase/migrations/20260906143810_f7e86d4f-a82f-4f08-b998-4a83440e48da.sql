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

ALTER TABLE public.voucher_resets ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'voucher_resets'
      AND policyname = 'Staff can manage voucher resets'
  ) THEN
    CREATE POLICY "Staff can manage voucher resets"
    ON public.voucher_resets
    FOR ALL
    TO authenticated
    USING (public.is_staff())
    WITH CHECK (public.is_staff());
  END IF;
END
$$;

ALTER TYPE public.run_item_outcome ADD VALUE IF NOT EXISTS 'permanently_failed';