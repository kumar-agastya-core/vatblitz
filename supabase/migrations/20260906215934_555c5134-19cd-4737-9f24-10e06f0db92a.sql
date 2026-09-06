ALTER TYPE public.run_item_outcome ADD VALUE IF NOT EXISTS 'failed_category';

CREATE TABLE IF NOT EXISTS public.lexware_contacts (
  id uuid NOT NULL PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  name text,
  email text,
  type text,
  raw jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.lexware_contacts TO authenticated;
GRANT ALL ON public.lexware_contacts TO service_role;

ALTER TABLE public.lexware_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can manage lexware contacts" ON public.lexware_contacts;
CREATE POLICY "Staff can manage lexware contacts"
  ON public.lexware_contacts FOR ALL TO authenticated
  USING (public.is_staff()) WITH CHECK (public.is_staff());

CREATE INDEX IF NOT EXISTS lexware_contacts_client_id_idx ON public.lexware_contacts (client_id);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS update_lexware_contacts_updated_at ON public.lexware_contacts;
CREATE TRIGGER update_lexware_contacts_updated_at
  BEFORE UPDATE ON public.lexware_contacts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();