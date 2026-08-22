create type public.client_status as enum ('onboarding', 'active', 'paused');
create type public.verify_status as enum ('ok', 'failed', 'never_tested');
create type public.posting_category_type as enum ('income', 'outgo');
create type public.contact_source as enum ('synced_from_lexware', 'auto_created', 'manual');
create type public.pending_contact_status as enum ('waiting', 'resolved');
create type public.run_status as enum ('running', 'completed', 'completed_with_errors', 'failed');
create type public.classification_tier as enum ('cache', 'filtered', 'wide');
create type public.run_item_outcome as enum ('booked', 'skipped_pending_contact', 'failed_math_check', 'failed_locked', 'failed_parse_error', 'failed_other');
create type public.exception_type as enum ('missing_vat_id', 'low_confidence', 'hard_failure');

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_form text,
  business_type text,
  own_vat_id text,
  own_ibans text[] not null default '{}',
  status public.client_status not null default 'onboarding',
  automation_schedule text not null default 'manual_only',
  zu_pruefen_category_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.clients to authenticated;
grant all on public.clients to service_role;
alter table public.clients enable row level security;
create policy "Admins can manage clients" on public.clients for all to authenticated using (true) with check (true);

create table public.client_lexware_credentials (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  lexware_api_key_encrypted text not null,
  last_verified_at timestamptz,
  last_verify_status public.verify_status not null default 'never_tested',
  last_verify_error text,
  unique (client_id)
);
grant select, insert, update, delete on public.client_lexware_credentials to authenticated;
grant all on public.client_lexware_credentials to service_role;
alter table public.client_lexware_credentials enable row level security;
create policy "Admins can manage credentials" on public.client_lexware_credentials for all to authenticated using (true) with check (true);

create table public.client_profiles (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  enabled_category_ids text[] not null default '{}',
  updated_at timestamptz not null default now(),
  unique (client_id)
);
grant select, insert, update, delete on public.client_profiles to authenticated;
grant all on public.client_profiles to service_role;
alter table public.client_profiles enable row level security;
create policy "Admins can manage client profiles" on public.client_profiles for all to authenticated using (true) with check (true);

create table public.posting_categories (
  id text primary key,
  name text not null,
  type public.posting_category_type not null default 'outgo',
  group_name text not null default 'Sonstige',
  split_allowed boolean not null default false,
  contact_required boolean not null default true,
  last_synced_at timestamptz
);
grant select, insert, update, delete on public.posting_categories to authenticated;
grant all on public.posting_categories to service_role;
alter table public.posting_categories enable row level security;
create policy "Admins can manage categories" on public.posting_categories for all to authenticated using (true) with check (true);

create table public.contacts (
  id text primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null,
  vat_id text,
  tax_number text,
  iban text,
  street text,
  zip text,
  city text,
  country_code text,
  email text,
  phone text,
  role_customer boolean not null default false,
  role_vendor boolean not null default true,
  source public.contact_source not null default 'synced_from_lexware',
  last_synced_at timestamptz
);
grant select, insert, update, delete on public.contacts to authenticated;
grant all on public.contacts to service_role;
alter table public.contacts enable row level security;
create policy "Admins can manage contacts" on public.contacts for all to authenticated using (true) with check (true);
create index contacts_client_id_idx on public.contacts (client_id);

create table public.pending_contacts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  vendor_name_extracted text not null,
  invoice_count_waiting int not null default 1,
  first_seen_at timestamptz not null default now(),
  status public.pending_contact_status not null default 'waiting',
  resolved_vat_id text,
  resolved_contact_id text
);
grant select, insert, update, delete on public.pending_contacts to authenticated;
grant all on public.pending_contacts to service_role;
alter table public.pending_contacts enable row level security;
create policy "Admins can manage pending contacts" on public.pending_contacts for all to authenticated using (true) with check (true);
create index pending_contacts_client_id_idx on public.pending_contacts (client_id);

create table public.vendor_rules (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete cascade,
  vendor_match text not null,
  rule_text text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.vendor_rules to authenticated;
grant all on public.vendor_rules to service_role;
alter table public.vendor_rules enable row level security;
create policy "Admins can manage vendor rules" on public.vendor_rules for all to authenticated using (true) with check (true);

create table public.pipeline_runs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status public.run_status not null default 'running',
  pdfs_found int not null default 0,
  pdfs_booked int not null default 0,
  pdfs_skipped int not null default 0,
  pdfs_failed int not null default 0,
  tokens_used_total int not null default 0
);
grant select, insert, update, delete on public.pipeline_runs to authenticated;
grant all on public.pipeline_runs to service_role;
alter table public.pipeline_runs enable row level security;
create policy "Admins can manage pipeline runs" on public.pipeline_runs for all to authenticated using (true) with check (true);
create index pipeline_runs_client_id_idx on public.pipeline_runs (client_id);
create index pipeline_runs_started_at_idx on public.pipeline_runs (started_at);

create table public.run_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.pipeline_runs(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  voucher_id text,
  vendor_name_extracted text,
  category_id text,
  category_name text,
  classification_tier public.classification_tier,
  tax_type text,
  total_gross numeric,
  outcome public.run_item_outcome not null default 'failed_other',
  error_detail text,
  tokens_used int not null default 0,
  pdf_url text,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.run_items to authenticated;
grant all on public.run_items to service_role;
alter table public.run_items enable row level security;
create policy "Admins can manage run items" on public.run_items for all to authenticated using (true) with check (true);
create index run_items_client_id_idx on public.run_items (client_id);
create index run_items_run_id_idx on public.run_items (run_id);
create index run_items_created_at_idx on public.run_items (created_at);

create table public.exceptions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  type public.exception_type not null,
  reference_id uuid,
  summary text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by_note text
);
grant select, insert, update, delete on public.exceptions to authenticated;
grant all on public.exceptions to service_role;
alter table public.exceptions enable row level security;
create policy "Admins can manage exceptions" on public.exceptions for all to authenticated using (true) with check (true);
create index exceptions_open_idx on public.exceptions (client_id, resolved_at);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor text not null,
  action text not null,
  client_id uuid references public.clients(id) on delete set null,
  detail_json jsonb,
  created_at timestamptz not null default now()
);
grant select, insert on public.audit_log to authenticated;
grant all on public.audit_log to service_role;
alter table public.audit_log enable row level security;
create policy "Admins can read audit log" on public.audit_log for select to authenticated using (true);
create policy "Admins can write audit log" on public.audit_log for insert to authenticated with check (true);
create index audit_log_created_at_idx on public.audit_log (created_at);

create table public.business_type_templates (
  business_type text primary key,
  label text not null,
  category_ids text[] not null default '{}'
);
grant select, insert, update, delete on public.business_type_templates to authenticated;
grant all on public.business_type_templates to service_role;
alter table public.business_type_templates enable row level security;
create policy "Admins can manage templates" on public.business_type_templates for all to authenticated using (true) with check (true);

create table public.admin_preferences (
  id uuid primary key default gen_random_uuid(),
  singleton boolean not null default true unique,
  notify_on_exceptions boolean not null default true,
  exception_age_threshold_days int not null default 3,
  updated_at timestamptz not null default now()
);
grant select, insert, update on public.admin_preferences to authenticated;
grant all on public.admin_preferences to service_role;
alter table public.admin_preferences enable row level security;
create policy "Admins can manage preferences" on public.admin_preferences for all to authenticated using (true) with check (true);

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger set_clients_updated_at before update on public.clients for each row execute function public.set_updated_at();
create trigger set_client_profiles_updated_at before update on public.client_profiles for each row execute function public.set_updated_at();
create trigger set_vendor_rules_updated_at before update on public.vendor_rules for each row execute function public.set_updated_at();

insert into public.posting_categories (id, name, type, group_name, contact_required) values
  (gen_random_uuid()::text, 'Erlöse 19% USt', 'income', 'Einnahmen', true),
  (gen_random_uuid()::text, 'Erlöse 7% USt', 'income', 'Einnahmen', true),
  (gen_random_uuid()::text, 'Erlöse steuerfrei', 'income', 'Einnahmen', true),
  (gen_random_uuid()::text, 'Erlöse §13b (Reverse Charge)', 'income', 'Einnahmen', true),
  (gen_random_uuid()::text, 'Sonstige betriebliche Erträge', 'income', 'Einnahmen', true),
  (gen_random_uuid()::text, 'Zinserträge', 'income', 'Einnahmen', false),
  (gen_random_uuid()::text, 'Wareneinkauf 19% USt', 'outgo', 'Waren & Material', true),
  (gen_random_uuid()::text, 'Wareneinkauf 7% USt', 'outgo', 'Waren & Material', true),
  (gen_random_uuid()::text, 'Wareneinkauf steuerfrei', 'outgo', 'Waren & Material', true),
  (gen_random_uuid()::text, 'Bezugs- und Frachtkosten', 'outgo', 'Waren & Material', true),
  (gen_random_uuid()::text, 'Verpackungsmaterial', 'outgo', 'Waren & Material', true),
  (gen_random_uuid()::text, 'Roh-, Hilfs- und Betriebsstoffe', 'outgo', 'Waren & Material', true),
  (gen_random_uuid()::text, 'Löhne und Gehälter', 'outgo', 'Personal', false),
  (gen_random_uuid()::text, 'Sozialversicherungsbeiträge', 'outgo', 'Personal', false),
  (gen_random_uuid()::text, 'Personalbeschaffung', 'outgo', 'Personal', true),
  (gen_random_uuid()::text, 'Fort- und Weiterbildung', 'outgo', 'Personal', true),
  (gen_random_uuid()::text, 'Miete / Pacht', 'outgo', 'Raumkosten', true),
  (gen_random_uuid()::text, 'Nebenkosten (Strom, Gas, Wasser)', 'outgo', 'Raumkosten', true),
  (gen_random_uuid()::text, 'Reinigung', 'outgo', 'Raumkosten', true),
  (gen_random_uuid()::text, 'Instandhaltung und Reparaturen', 'outgo', 'Raumkosten', true),
  (gen_random_uuid()::text, 'Bürobedarf', 'outgo', 'Büro & Verwaltung', true),
  (gen_random_uuid()::text, 'Porto und Versand', 'outgo', 'Büro & Verwaltung', true),
  (gen_random_uuid()::text, 'Telefon und Internet', 'outgo', 'Büro & Verwaltung', true),
  (gen_random_uuid()::text, 'Fachliteratur und Zeitschriften', 'outgo', 'Büro & Verwaltung', true),
  (gen_random_uuid()::text, 'Software und Lizenzen', 'outgo', 'IT & Software', true),
  (gen_random_uuid()::text, 'Hardware (geringwertige Wirtschaftsgüter)', 'outgo', 'IT & Software', true),
  (gen_random_uuid()::text, 'Hosting, Domains und Cloud-Dienste', 'outgo', 'IT & Software', true),
  (gen_random_uuid()::text, 'IT-Service und Wartung', 'outgo', 'IT & Software', true),
  (gen_random_uuid()::text, 'Werbung und Anzeigen', 'outgo', 'Marketing & Vertrieb', true),
  (gen_random_uuid()::text, 'Online-Marketing', 'outgo', 'Marketing & Vertrieb', true),
  (gen_random_uuid()::text, 'Messen und Veranstaltungen', 'outgo', 'Marketing & Vertrieb', true),
  (gen_random_uuid()::text, 'Sponsoring', 'outgo', 'Marketing & Vertrieb', true),
  (gen_random_uuid()::text, 'Provisionen und Vertriebskosten', 'outgo', 'Marketing & Vertrieb', true),
  (gen_random_uuid()::text, 'Reisekosten – Fahrtkosten', 'outgo', 'Reisen', true),
  (gen_random_uuid()::text, 'Reisekosten – Übernachtung', 'outgo', 'Reisen', true),
  (gen_random_uuid()::text, 'Reisekosten – Verpflegungsmehraufwand', 'outgo', 'Reisen', true),
  (gen_random_uuid()::text, 'Kfz-Kraftstoff', 'outgo', 'Fahrzeug', true),
  (gen_random_uuid()::text, 'Kfz-Reparatur und Wartung', 'outgo', 'Fahrzeug', true),
  (gen_random_uuid()::text, 'Kfz-Versicherung und Steuern', 'outgo', 'Fahrzeug', false),
  (gen_random_uuid()::text, 'Kfz-Leasing und Miete', 'outgo', 'Fahrzeug', true),
  (gen_random_uuid()::text, 'Maut und Parkgebühren', 'outgo', 'Fahrzeug', true),
  (gen_random_uuid()::text, 'Fremdleistungen', 'outgo', 'Externe Dienstleistungen', true),
  (gen_random_uuid()::text, 'Fremdleistungen §13b (Reverse Charge)', 'outgo', 'Externe Dienstleistungen', true),
  (gen_random_uuid()::text, 'Rechts- und Beratungskosten', 'outgo', 'Externe Dienstleistungen', true),
  (gen_random_uuid()::text, 'Buchhaltungs- und Steuerberatungskosten', 'outgo', 'Externe Dienstleistungen', true),
  (gen_random_uuid()::text, 'Bankgebühren und Kontoführung', 'outgo', 'Finanzen', false),
  (gen_random_uuid()::text, 'Zinsaufwendungen', 'outgo', 'Finanzen', false),
  (gen_random_uuid()::text, 'Leasingaufwendungen', 'outgo', 'Finanzen', true),
  (gen_random_uuid()::text, 'Betriebshaftpflichtversicherung', 'outgo', 'Versicherungen & Beiträge', false),
  (gen_random_uuid()::text, 'Berufshaftpflichtversicherung', 'outgo', 'Versicherungen & Beiträge', false),
  (gen_random_uuid()::text, 'Sonstige betriebliche Versicherungen', 'outgo', 'Versicherungen & Beiträge', false),
  (gen_random_uuid()::text, 'Mitgliedsbeiträge und Verbände', 'outgo', 'Versicherungen & Beiträge', true),
  (gen_random_uuid()::text, 'Gewerbesteuer', 'outgo', 'Steuern & Abgaben', false),
  (gen_random_uuid()::text, 'Körperschaftsteuer', 'outgo', 'Steuern & Abgaben', false),
  (gen_random_uuid()::text, 'Sonstige Steuern und Abgaben', 'outgo', 'Steuern & Abgaben', false),
  (gen_random_uuid()::text, 'Bewirtungskosten (70% abzugsfähig)', 'outgo', 'Sonstige Betriebsausgaben', true),
  (gen_random_uuid()::text, 'Bewirtungskosten (100% abzugsfähig)', 'outgo', 'Sonstige Betriebsausgaben', true),
  (gen_random_uuid()::text, 'Geschenke an Geschäftspartner', 'outgo', 'Sonstige Betriebsausgaben', true),
  (gen_random_uuid()::text, 'Abschreibungen', 'outgo', 'Sonstige Betriebsausgaben', false),
  (gen_random_uuid()::text, 'Spenden', 'outgo', 'Sonstige Betriebsausgaben', true),
  (gen_random_uuid()::text, 'Sonstige betriebsbedingte Aufwendungen', 'outgo', 'Sonstige Betriebsausgaben', true);

update public.posting_categories set last_synced_at = now();

insert into public.business_type_templates (business_type, label, category_ids)
select 'consulting', 'Beratung', array_agg(id) from public.posting_categories
where group_name in ('Einnahmen', 'Büro & Verwaltung', 'IT & Software', 'Marketing & Vertrieb', 'Reisen', 'Externe Dienstleistungen', 'Finanzen', 'Versicherungen & Beiträge', 'Sonstige Betriebsausgaben');

insert into public.business_type_templates (business_type, label, category_ids)
select 'ecommerce', 'E-Commerce', array_agg(id) from public.posting_categories
where group_name in ('Einnahmen', 'Waren & Material', 'Büro & Verwaltung', 'IT & Software', 'Marketing & Vertrieb', 'Externe Dienstleistungen', 'Finanzen');

insert into public.business_type_templates (business_type, label, category_ids)
select 'gastronomy', 'Gastronomie', array_agg(id) from public.posting_categories
where group_name in ('Einnahmen', 'Waren & Material', 'Personal', 'Raumkosten', 'Büro & Verwaltung', 'Marketing & Vertrieb', 'Finanzen', 'Versicherungen & Beiträge');

insert into public.business_type_templates (business_type, label, category_ids)
select 'retail', 'Einzelhandel', array_agg(id) from public.posting_categories
where group_name in ('Einnahmen', 'Waren & Material', 'Raumkosten', 'Personal', 'Büro & Verwaltung', 'Marketing & Vertrieb', 'Finanzen');

insert into public.business_type_templates (business_type, label, category_ids)
select 'crafts', 'Handwerk', array_agg(id) from public.posting_categories
where group_name in ('Einnahmen', 'Waren & Material', 'Fahrzeug', 'Personal', 'Büro & Verwaltung', 'Versicherungen & Beiträge', 'Finanzen', 'Externe Dienstleistungen');

insert into public.business_type_templates (business_type, label, category_ids)
select 'agency', 'Agentur', array_agg(id) from public.posting_categories
where group_name in ('Einnahmen', 'IT & Software', 'Marketing & Vertrieb', 'Büro & Verwaltung', 'Personal', 'Reisen', 'Externe Dienstleistungen', 'Finanzen');