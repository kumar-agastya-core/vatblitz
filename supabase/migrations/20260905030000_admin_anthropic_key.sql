-- Lets the shared Anthropic API key be stored (encrypted, same AES-GCM
-- scheme as client Lexware credentials — see crypto.server.ts) and swapped
-- from Settings instead of only via a deploy-time env var. The env var
-- (ANTHROPIC_API_KEY) still works as a fallback when nothing is stored here.
alter table public.admin_preferences
  add column if not exists anthropic_api_key_encrypted text,
  add column if not exists anthropic_key_last_verified_at timestamptz,
  add column if not exists anthropic_key_last_verify_status text,
  add column if not exists anthropic_key_last_verify_error text;
