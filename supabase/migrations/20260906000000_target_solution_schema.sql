-- Target-solution schema (see VatBlitz_Target_Solution.md §6). Additive only.
-- Adds: deterministic-extraction cache, vendor-identity learning, category
-- learning (tiered cache), correction feedback, and the scheduling/
-- supervision fields the pipeline needs to run tiers instead of calling
-- Claude on every single voucher.

create extension if not exists pg_trgm;

-- ── clients: scheduling + supervision ──────────────────────────────────────
alter table public.clients
  add column if not exists own_name_norm text,
  add column if not exists next_run_at timestamptz,
  add column if not exists timezone text not null default 'Europe/Berlin',
  add column if not exists supervised boolean not null default true,
  add column if not exists supervised_streak integer not null default 0;

-- ── contacts: normalized name for trigram matching ─────────────────────────
alter table public.contacts
  add column if not exists name_norm text;

create index if not exists contacts_name_norm_trgm_idx
  on public.contacts using gin (name_norm gin_trgm_ops);

-- ── run_items: cost + decision trace ───────────────────────────────────────
alter table public.run_items
  add column if not exists decision_ref uuid,
  add column if not exists blocked_reason text,
  add column if not exists cost_usd numeric;

-- classification_tier / run_item_outcome enums predate this doc (placeholder
-- values "cache"|"filtered"|"wide"). Add the real tier/outcome vocabulary
-- alongside — old values are left in place (Postgres can't cheaply drop enum
-- labels, and nothing currently relies on them being the only options).
alter type public.classification_tier add value if not exists 'zugferd';
alter type public.classification_tier add value if not exists 'pattern';
alter type public.classification_tier add value if not exists 'vendor_dominant';
alter type public.classification_tier add value if not exists 'claude';
alter type public.classification_tier add value if not exists 'human';
alter type public.classification_tier add value if not exists 'blocked_contact';
alter type public.classification_tier add value if not exists 'exception';

alter type public.run_item_outcome add value if not exists 'possible_duplicate';
alter type public.run_item_outcome add value if not exists 'self_match';
alter type public.run_item_outcome add value if not exists 'insufficient_data';
alter type public.run_item_outcome add value if not exists 'unsupported_type';
alter type public.run_item_outcome add value if not exists 'blocked_contact';
alter type public.run_item_outcome add value if not exists 'pending_review';

-- ── Stage 2 cache: one row per document, never re-extracted ────────────────
create table if not exists public.voucher_extractions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  lexware_voucher_id text not null,
  pdf_hash text not null,
  source text not null, -- zugferd | gemini | claude_fallback
  extracted jsonb not null,
  category_group text,
  bill_kind text,
  flags text[] not null default '{}',
  model text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  created_at timestamptz not null default now(),
  unique (client_id, pdf_hash)
);
create index if not exists voucher_extractions_voucher_idx
  on public.voucher_extractions (client_id, lexware_voucher_id);

-- ── Identity learning ────────────────────────────────────────────────────
create table if not exists public.contact_aliases (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  contact_id text not null references public.contacts(id) on delete cascade,
  alias_norm text not null,
  source text not null default 'ai', -- ai | human
  created_at timestamptz not null default now(),
  unique (client_id, alias_norm)
);
create index if not exists contact_aliases_trgm_idx
  on public.contact_aliases using gin (alias_norm gin_trgm_ops);

-- ── New vendor proposals (blocked vouchers) ────────────────────────────────
create table if not exists public.contact_creation_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  status text not null default 'pending', -- pending | approved | rejected | merged
  proposed_profile jsonb not null,
  dedupe_key text not null,
  voucher_ids text[] not null default '{}',
  extraction_ids uuid[] not null default '{}',
  validation jsonb not null default '{}',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text,
  resulting_contact_id text
);
create unique index if not exists contact_creation_requests_pending_dedupe_idx
  on public.contact_creation_requests (client_id, dedupe_key) where status = 'pending';
create index if not exists contact_creation_requests_client_status_idx
  on public.contact_creation_requests (client_id, status);

-- ── Enrichment (non-blocking) ───────────────────────────────────────────────
create table if not exists public.contact_enrichment_suggestions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  contact_id text not null references public.contacts(id) on delete cascade,
  status text not null default 'pending', -- pending | approved | rejected
  diff jsonb not null,
  evidence_count integer not null default 1,
  source_voucher_ids text[] not null default '{}',
  values_hash text not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists contact_enrichment_pending_idx
  on public.contact_enrichment_suggestions (client_id, contact_id, values_hash) where status = 'pending';

-- ── Category learning ────────────────────────────────────────────────────
create table if not exists public.booking_patterns (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  contact_id text not null references public.contacts(id) on delete cascade,
  bill_kind text not null default '_unknown',
  vat_treatment text not null,
  category_id text not null,
  category_group text,
  description_terms text,
  amount_typical numeric,
  amount_cv numeric,
  hit_count integer not null default 1,
  conflict_count integer not null default 0,
  source text not null default 'ai', -- ai | human | lexware_history | human_correction
  flags_seen text[] not null default '{}',
  last_used_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (client_id, contact_id, bill_kind, vat_treatment, category_id)
);
create index if not exists booking_patterns_lookup_idx
  on public.booking_patterns (client_id, contact_id, vat_treatment);

create table if not exists public.classification_corrections (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  run_item_id uuid references public.run_items(id) on delete set null,
  booked_category_id text,
  corrected_category_id text,
  detected_at timestamptz not null default now()
);

create table if not exists public.identity_corrections (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  run_item_id uuid references public.run_items(id) on delete set null,
  booked_contact_id text,
  corrected_contact_id text,
  alias_removed text,
  detected_at timestamptz not null default now()
);

-- ── RLS: staff-only, same pattern as every other table this project added ──
alter table public.voucher_extractions enable row level security;
alter table public.contact_aliases enable row level security;
alter table public.contact_creation_requests enable row level security;
alter table public.contact_enrichment_suggestions enable row level security;
alter table public.booking_patterns enable row level security;
alter table public.classification_corrections enable row level security;
alter table public.identity_corrections enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'voucher_extractions' and policyname = 'Staff can manage voucher extractions') then
    create policy "Staff can manage voucher extractions" on public.voucher_extractions for all to authenticated using (public.is_staff()) with check (public.is_staff());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'contact_aliases' and policyname = 'Staff can manage contact aliases') then
    create policy "Staff can manage contact aliases" on public.contact_aliases for all to authenticated using (public.is_staff()) with check (public.is_staff());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'contact_creation_requests' and policyname = 'Staff can manage contact creation requests') then
    create policy "Staff can manage contact creation requests" on public.contact_creation_requests for all to authenticated using (public.is_staff()) with check (public.is_staff());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'contact_enrichment_suggestions' and policyname = 'Staff can manage contact enrichment suggestions') then
    create policy "Staff can manage contact enrichment suggestions" on public.contact_enrichment_suggestions for all to authenticated using (public.is_staff()) with check (public.is_staff());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'booking_patterns' and policyname = 'Staff can manage booking patterns') then
    create policy "Staff can manage booking patterns" on public.booking_patterns for all to authenticated using (public.is_staff()) with check (public.is_staff());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'classification_corrections' and policyname = 'Staff can manage classification corrections') then
    create policy "Staff can manage classification corrections" on public.classification_corrections for all to authenticated using (public.is_staff()) with check (public.is_staff());
  end if;
  if not exists (select 1 from pg_policies where tablename = 'identity_corrections' and policyname = 'Staff can manage identity corrections') then
    create policy "Staff can manage identity corrections" on public.identity_corrections for all to authenticated using (public.is_staff()) with check (public.is_staff());
  end if;
end $$;

grant select, insert, update, delete on public.voucher_extractions to authenticated;
grant select, insert, update, delete on public.contact_aliases to authenticated;
grant select, insert, update, delete on public.contact_creation_requests to authenticated;
grant select, insert, update, delete on public.contact_enrichment_suggestions to authenticated;
grant select, insert, update, delete on public.booking_patterns to authenticated;
grant select, insert, update, delete on public.classification_corrections to authenticated;
grant select, insert, update, delete on public.identity_corrections to authenticated;
grant all on public.voucher_extractions, public.contact_aliases, public.contact_creation_requests,
  public.contact_enrichment_suggestions, public.booking_patterns, public.classification_corrections,
  public.identity_corrections to service_role;

-- ── Gemini key storage — mirrors admin_preferences.anthropic_api_key_encrypted ──
alter table public.admin_preferences
  add column if not exists gemini_api_key_encrypted text,
  add column if not exists gemini_key_last_verified_at timestamptz,
  add column if not exists gemini_key_last_verify_status text,
  add column if not exists gemini_key_last_verify_error text;
