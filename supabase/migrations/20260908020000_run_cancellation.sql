-- Kill switch for a running pipeline_runs row. Cooperative, not forceful —
-- runPipelineForClient checks this once per voucher and stops before
-- starting the next one; it can't interrupt a single already-in-flight
-- external API call (see the new fetch timeouts in anthropic.server.ts /
-- gemini.server.ts for that half of the problem).
alter table public.pipeline_runs add column cancel_requested boolean not null default false;

alter type run_status add value 'cancelled';
