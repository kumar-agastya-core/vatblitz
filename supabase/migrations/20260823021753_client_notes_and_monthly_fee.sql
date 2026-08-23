-- Internal per-client notes (operator-only, never client-visible) and a
-- monthly fee field on clients so cost-vs-fee margin can be tracked.

alter table public.clients add column monthly_fee numeric;

create table public.client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  author text not null,
  body text not null,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.client_notes to authenticated;
grant all on public.client_notes to service_role;
alter table public.client_notes enable row level security;
create policy "Admins can manage client notes" on public.client_notes for all to authenticated using (true) with check (true);
create index client_notes_client_id_idx on public.client_notes (client_id);
