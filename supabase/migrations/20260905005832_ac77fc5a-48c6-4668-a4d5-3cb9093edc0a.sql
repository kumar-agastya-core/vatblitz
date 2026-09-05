ALTER TABLE public.admin_preferences
  ADD COLUMN IF NOT EXISTS anthropic_api_key_encrypted text,
  ADD COLUMN IF NOT EXISTS anthropic_key_last_verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS anthropic_key_last_verify_status text,
  ADD COLUMN IF NOT EXISTS anthropic_key_last_verify_error text;

CREATE UNIQUE INDEX IF NOT EXISTS admin_preferences_singleton_key ON public.admin_preferences (singleton);