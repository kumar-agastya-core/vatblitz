-- Additional client fields the app code writes/reads.
alter table public.clients
  add column if not exists contact_name text,
  add column if not exists contact_email text,
  add column if not exists contact_phone text,
  add column if not exists billing_email text,
  add column if not exists steuernummer text,
  add column if not exists filing_frequency text,
  add column if not exists dauerfristverlaengerung boolean not null default false,
  add column if not exists next_vat_deadline date,
  add column if not exists last_filing_at date,
  add column if not exists steuerberater_name text,
  add column if not exists steuerberater_email text,
  add column if not exists engagement_started_at date;

-- Harden the security-definer role helpers: signed-in users only.
revoke execute on function public.has_role(uuid, public.staff_role) from public, anon;
revoke execute on function public.is_staff() from public, anon;
revoke execute on function public.can_see_client(uuid) from public, anon;
grant execute on function public.has_role(uuid, public.staff_role) to authenticated;
grant execute on function public.is_staff() to authenticated;
grant execute on function public.can_see_client(uuid) to authenticated;