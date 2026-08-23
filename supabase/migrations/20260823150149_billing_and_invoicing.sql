-- Phase 5 (invoicing slice, no Stripe yet): the founder's own billing
-- identity, and real, gap-free invoice numbering for what clients are
-- charged for the bookkeeping service itself. Deliberately does not touch
-- payment collection — no Stripe, no charge automation. Invoices are
-- generated, downloaded, and marked sent/paid manually until a payment
-- processor is wired in separately.

create type public.invoice_status as enum ('draft', 'sent', 'paid', 'void');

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
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.billing_profile to authenticated;
grant all on public.billing_profile to service_role;
alter table public.billing_profile enable row level security;
create policy "Staff can manage the billing profile" on public.billing_profile for all to authenticated using (true) with check (true);

-- A real sequence, not "select max(...)+1" computed in application code —
-- German invoices need gap-free consecutive numbering (the Finanzamt cares
-- about this), and max+1 breaks under concurrent requests.
create sequence public.invoice_number_seq start 1;

create or replace function public.next_invoice_number() returns text
language plpgsql as $$
declare
  n bigint;
begin
  n := nextval('public.invoice_number_seq');
  return 'RE-' || to_char(now(), 'YYYY') || '-' || lpad(n::text, 4, '0');
end;
$$;

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  client_id uuid not null references public.clients(id) on delete restrict,
  amount numeric not null,
  period_start date not null,
  period_end date not null,
  status public.invoice_status not null default 'draft',
  pdf_storage_path text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  paid_at timestamptz
);
grant select, insert, update on public.invoices to authenticated;
grant all on public.invoices to service_role;
alter table public.invoices enable row level security;
create policy "Owner sees all, staff sees assigned client's invoices" on public.invoices
  for all to authenticated
  using (
    public.can_see_client(
      (select assigned_staff_id from public.clients where id = client_id),
      auth.uid()
    )
  )
  with check (
    public.can_see_client(
      (select assigned_staff_id from public.clients where id = client_id),
      auth.uid()
    )
  );
create index invoices_client_id_idx on public.invoices (client_id);

insert into storage.buckets (id, name, public)
values ('invoices', 'invoices', false)
on conflict (id) do nothing;

create policy "Owner or assigned staff can read invoice PDFs"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'invoices'
    and public.can_see_client(
      (select assigned_staff_id from public.clients where id::text = (storage.foldername(name))[1]),
      auth.uid()
    )
  );
create policy "Owner or assigned staff can upload invoice PDFs"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'invoices'
    and public.can_see_client(
      (select assigned_staff_id from public.clients where id::text = (storage.foldername(name))[1]),
      auth.uid()
    )
  );
