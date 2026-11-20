-- "Contacts only" run mode: scans every unchecked voucher for just vendor
-- identity (extraction + contact match/new-vendor request), never
-- categorises or books. Distinguishing the run row from a normal 'full'
-- run lets the UI show which kind of run produced a given result.
alter table public.pipeline_runs add column if not exists mode text not null default 'full';
