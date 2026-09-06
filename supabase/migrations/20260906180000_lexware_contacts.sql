-- Post-run contact mirror table (pipeline-orchestrator.server.ts's
-- syncLexwareContactsAfterRun). Distinct from `contacts` (the identity-
-- matching mirror used mid-pipeline for vendor lookup): this is a raw,
-- unfiltered dump of every Lexware contact — customer, vendor, or both —
-- refreshed best-effort once a run finishes, purely for visibility/audit.
create table public.lexware_contacts (
  id text primary key,
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null,
  email text,
  type text not null default 'contact',
  raw jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now()
);
grant select, insert, update, delete on public.lexware_contacts to authenticated;
grant all on public.lexware_contacts to service_role;
alter table public.lexware_contacts enable row level security;
create policy "Admins can manage lexware contacts" on public.lexware_contacts for all to authenticated using (true) with check (true);
create index lexware_contacts_client_id_idx on public.lexware_contacts (client_id);
