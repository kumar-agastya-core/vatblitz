-- ============================================================
-- 1. Staff role system (replaces "any authenticated user" access)
-- ============================================================

create type public.staff_role as enum ('owner', 'staff');

create table public.staff_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  role public.staff_role not null,
  created_at timestamp with time zone not null default now()
);

grant select on public.staff_roles to authenticated;
grant all on public.staff_roles to service_role;

alter table public.staff_roles enable row level security;

-- Security-definer role checks (bypass RLS to avoid recursion; owner = postgres).
create or replace function public.has_role(_user_id uuid, _role public.staff_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff_roles
    where user_id = _user_id and role = _role
  )
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff_roles
    where user_id = auth.uid()
  )
$$;

-- Storage helpers key off this convention (first path segment = client id).
create or replace function public.can_see_client(_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_staff()
$$;

-- Users can always see their own role; staff can see the whole roster.
-- Inserts/updates/deletes happen only via the service role (server-side),
-- so no write policies for authenticated users.
create policy "Users can read their own staff role"
  on public.staff_roles for select to authenticated
  using (auth.uid() = user_id);

create policy "Staff can read the staff roster"
  on public.staff_roles for select to authenticated
  using (public.is_staff());

-- Seed: every existing account becomes owner so the current admin keeps access.
insert into public.staff_roles (user_id, role)
select id, 'owner'::public.staff_role from auth.users
on conflict (user_id) do nothing;

-- ============================================================
-- 2. Replace permissive policies on all existing tables
-- ============================================================

drop policy if exists "Admins can manage preferences" on public.admin_preferences;
create policy "Staff can manage preferences"
  on public.admin_preferences for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can read audit log" on public.audit_log;
drop policy if exists "Admins can write audit log" on public.audit_log;
create policy "Staff can read audit log"
  on public.audit_log for select to authenticated
  using (public.is_staff());
create policy "Staff can append audit log"
  on public.audit_log for insert to authenticated
  with check (public.is_staff());
-- no update/delete policies on audit_log: entries stay immutable.

drop policy if exists "Admins can manage templates" on public.business_type_templates;
create policy "Staff can manage templates"
  on public.business_type_templates for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage credentials" on public.client_lexware_credentials;
create policy "Staff can manage credentials"
  on public.client_lexware_credentials for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage client profiles" on public.client_profiles;
create policy "Staff can manage client profiles"
  on public.client_profiles for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage clients" on public.clients;
create policy "Staff can manage clients"
  on public.clients for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage contacts" on public.contacts;
create policy "Staff can manage contacts"
  on public.contacts for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage exceptions" on public.exceptions;
create policy "Staff can manage exceptions"
  on public.exceptions for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage pending contacts" on public.pending_contacts;
create policy "Staff can manage pending contacts"
  on public.pending_contacts for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage pipeline runs" on public.pipeline_runs;
create policy "Staff can manage pipeline runs"
  on public.pipeline_runs for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage categories" on public.posting_categories;
create policy "Staff can manage categories"
  on public.posting_categories for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage run items" on public.run_items;
create policy "Staff can manage run items"
  on public.run_items for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "Admins can manage vendor rules" on public.vendor_rules;
create policy "Staff can manage vendor rules"
  on public.vendor_rules for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ============================================================
-- 3. Schema the app code already expects
-- ============================================================

alter table public.clients
  add column if not exists monthly_fee numeric,
  add column if not exists archived_at timestamp with time zone,
  add column if not exists street text,
  add column if not exists zip text,
  add column if not exists city text;

create table public.billing_profile (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique,
  company_name text,
  legal_form text,
  street text,
  zip text,
  city text,
  steuernummer text,
  own_vat_id text,
  iban text,
  bic text,
  kleinunternehmer boolean not null default false,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);
grant select, insert, update, delete on public.billing_profile to authenticated;
grant all on public.billing_profile to service_role;
alter table public.billing_profile enable row level security;
create policy "Staff can manage billing profile"
  on public.billing_profile for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
create trigger set_billing_profile_updated_at
  before update on public.billing_profile
  for each row execute function public.set_updated_at();

create type public.invoice_status as enum ('draft', 'sent', 'paid');

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  client_id uuid not null references public.clients(id) on delete cascade,
  amount numeric not null,
  period_start date not null,
  period_end date not null,
  pdf_storage_path text,
  status public.invoice_status not null default 'draft',
  sent_at timestamp with time zone,
  paid_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);
grant select, insert, update, delete on public.invoices to authenticated;
grant all on public.invoices to service_role;
alter table public.invoices enable row level security;
create policy "Staff can manage invoices"
  on public.invoices for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create sequence if not exists public.invoice_number_seq start 1;

create or replace function public.next_invoice_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'not authorized';
  end if;
  return 'RE-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.invoice_number_seq')::text, 4, '0');
end;
$$;
revoke all on function public.next_invoice_number() from public;
revoke all on function public.next_invoice_number() from anon;
grant execute on function public.next_invoice_number() to authenticated;

create table public.client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  author text not null,
  body text not null,
  created_at timestamp with time zone not null default now()
);
grant select, insert, update, delete on public.client_notes to authenticated;
grant all on public.client_notes to service_role;
alter table public.client_notes enable row level security;
create policy "Staff can manage client notes"
  on public.client_notes for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ============================================================
-- 4. Storage policies for the private buckets (staff only)
-- ============================================================

create policy "Staff can manage client documents"
  on storage.objects for all to authenticated
  using (bucket_id = 'client-documents' and public.can_see_client(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'client-documents' and public.can_see_client(((storage.foldername(name))[1])::uuid));

create policy "Staff can manage invoice files"
  on storage.objects for all to authenticated
  using (bucket_id = 'invoices' and public.can_see_client(((storage.foldername(name))[1])::uuid))
  with check (bucket_id = 'invoices' and public.can_see_client(((storage.foldername(name))[1])::uuid));