-- Replaces the flat per-tier fake cost (classification_tier + a hardcoded
-- €/tier constant, from the old tiered-classifier design that Phase 7's
-- actual orchestrator never implements — every real run_item has
-- classification_tier = null, so that cost calculation was silently
-- always €0.00) with real, per-model, per-token-type cost:
--   1. Record which model ran and its input/output token split, not just
--      a combined total (Anthropic bills input and output very
--      differently, and different clients can now run different models).
--   2. Let an admin enter each model's real published $/million-token
--      rate — not hardcoded here, since pricing changes and a guessed
--      number presented as fact would be worse than none.

alter table public.run_items
  add column model_used text,
  add column input_tokens integer not null default 0,
  add column output_tokens integer not null default 0;

alter table public.pipeline_runs
  add column tokens_input_total integer not null default 0,
  add column tokens_output_total integer not null default 0;

create table public.ai_model_pricing (
  model text primary key,
  input_usd_per_million numeric not null,
  output_usd_per_million numeric not null,
  updated_at timestamptz not null default now()
);
grant select, insert, update, delete on public.ai_model_pricing to authenticated;
grant all on public.ai_model_pricing to service_role;
alter table public.ai_model_pricing enable row level security;
create policy "Staff can manage AI model pricing" on public.ai_model_pricing
  for all to authenticated using (true) with check (true);
