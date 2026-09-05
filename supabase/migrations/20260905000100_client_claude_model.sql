-- Per-client Claude model selection. Nullable — null means "use the
-- pipeline's default model", so this is additive and doesn't require
-- backfilling every existing client before it can be used.
alter table public.clients add column claude_model text;
