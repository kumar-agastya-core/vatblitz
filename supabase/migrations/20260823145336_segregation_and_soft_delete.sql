-- Phase 3: real segregation + soft delete.
--
-- Every table's RLS today is `using (true)` for any authenticated user —
-- fine when exactly one person is logged in, a real liability the moment a
-- second staff member exists. This adds client-to-staff assignment and
-- scopes the three tables that actually hold sensitive client data
-- (clients, their Lexware credentials, their contacts) to it.
--
-- Deliberately conservative: the owner clause is unconditional and checked
-- first in every policy, so a bug in the assignment logic can never lock
-- the account owner out of their own data — it can only ever affect what a
-- non-owner staff member sees. `assigned_staff_id is null` also always
-- passes, so every existing client (unassigned today) stays visible to
-- everyone until someone deliberately assigns it.
--
-- NOT included here: per-client credential encryption keys. Re-encrypting
-- every existing client's live Lexware API key is a real-secrets operation
-- where a mistake is unrecoverable (wrong key = permanently undecryptable,
-- every client's Lexware connection breaks at once) — that's its own
-- change, run deliberately, not bundled into a routine schema migration.

alter table public.clients add column assigned_staff_id uuid references auth.users(id) on delete set null;
alter table public.clients add column archived_at timestamptz;

create or replace function public.is_owner(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_roles where user_id = uid and role = 'owner');
$$;

create or replace function public.can_see_client(assigned uuid, uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner(uid) or assigned is null or assigned = uid;
$$;

drop policy "Admins can manage clients" on public.clients;
create policy "Owner sees all, staff sees assigned or unassigned" on public.clients
  for all to authenticated
  using (public.can_see_client(assigned_staff_id, auth.uid()))
  with check (public.can_see_client(assigned_staff_id, auth.uid()));

drop policy "Admins can manage credentials" on public.client_lexware_credentials;
create policy "Owner sees all, staff sees assigned client's credentials" on public.client_lexware_credentials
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

drop policy "Admins can manage contacts" on public.contacts;
create policy "Owner sees all, staff sees assigned client's contacts" on public.contacts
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

-- Storage: same posture, path convention is "{client_id}/{filename}" per
-- storage.server.ts — split on '/' and reuse the same visibility check.
drop policy "Staff can read client documents" on storage.objects;
drop policy "Staff can upload client documents" on storage.objects;
drop policy "Staff can update client documents" on storage.objects;
drop policy "Staff can delete client documents" on storage.objects;

create policy "Owner or assigned staff can read client documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'client-documents'
    and public.can_see_client(
      (select assigned_staff_id from public.clients where id::text = (storage.foldername(name))[1]),
      auth.uid()
    )
  );
create policy "Owner or assigned staff can upload client documents"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'client-documents'
    and public.can_see_client(
      (select assigned_staff_id from public.clients where id::text = (storage.foldername(name))[1]),
      auth.uid()
    )
  );
create policy "Owner or assigned staff can update client documents"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'client-documents'
    and public.can_see_client(
      (select assigned_staff_id from public.clients where id::text = (storage.foldername(name))[1]),
      auth.uid()
    )
  );
create policy "Owner or assigned staff can delete client documents"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'client-documents'
    and public.can_see_client(
      (select assigned_staff_id from public.clients where id::text = (storage.foldername(name))[1]),
      auth.uid()
    )
  );
