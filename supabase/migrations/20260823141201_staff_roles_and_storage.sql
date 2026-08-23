-- Phase 0: staff/role foundation + a private Storage bucket for client
-- documents (invoice PDFs, contracts, ID checks). Neither is enforced yet —
-- RLS tightening by role/assignment and per-client path segregation land in
-- a later phase, once client-to-staff assignment exists. This phase only
-- lays the groundwork: the table, a helper to read it, and a bucket that
-- exists so later phases aren't blocked.

create type public.staff_role as enum ('owner', 'staff');

create table public.staff_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.staff_role not null default 'staff',
  created_at timestamptz not null default now()
);
grant select on public.staff_roles to authenticated;
grant all on public.staff_roles to service_role;
alter table public.staff_roles enable row level security;
-- Any signed-in staff member can see the roster (e.g. to populate an
-- "assign to" dropdown later) but cannot grant themselves or anyone else a
-- role — that only happens server-side via the service-role client, e.g.
-- when the first admin account is created.
create policy "Staff can read the roster" on public.staff_roles for select to authenticated using (true);

-- Backfill: whoever already has an account today becomes 'owner'. In the
-- single-admin world this is running in right now, that's exactly one row.
insert into public.staff_roles (user_id, role)
select id, 'owner' from auth.users
on conflict (user_id) do nothing;

insert into storage.buckets (id, name, public)
values ('client-documents', 'client-documents', false)
on conflict (id) do nothing;

-- Same posture as every other table right now: any authenticated user can
-- read/write. Scoping this to "only the assigned staff member, only this
-- client's folder" is Phase 3 work, once client assignment exists.
create policy "Staff can read client documents"
  on storage.objects for select to authenticated
  using (bucket_id = 'client-documents');
create policy "Staff can upload client documents"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'client-documents');
create policy "Staff can update client documents"
  on storage.objects for update to authenticated
  using (bucket_id = 'client-documents');
create policy "Staff can delete client documents"
  on storage.objects for delete to authenticated
  using (bucket_id = 'client-documents');
