-- Seeds ai_model_pricing with Anthropic's published standard-tier rates
-- (platform.claude.com/docs/en/about-claude/pricing, as pasted by the user
-- 2026-09-05) for the four current-generation models whose exact API model
-- ID this app already knows with certainty:
--   claude-fable-5, claude-opus-5, claude-sonnet-5, claude-haiku-4-5-20251001
-- (Haiku 4.5's ID is also this pipeline's DEFAULT_CLAUDE_MODEL.)
--
-- Deliberately NOT seeded: Mythos, Fable/Opus/Sonnet/Haiku point releases,
-- and retired models from the same pricing table — this app doesn't have a
-- confirmed exact API model-ID string for those (an ID guessed wrong would
-- silently never match a real run's model_used, which is exactly the kind
-- of quiet mismatch this whole pricing feature exists to avoid). Add those
-- via Settings once their real IDs are visible in a client's model picker.
--
-- Base input / output only (no prompt-caching or batch-API discount rows —
-- this pipeline doesn't use either, so those columns would be unused here).
insert into public.ai_model_pricing (model, input_usd_per_million, output_usd_per_million)
values
  ('claude-fable-5', 10, 50),
  ('claude-opus-5', 5, 25),
  ('claude-sonnet-5', 2, 10),
  ('claude-haiku-4-5-20251001', 1, 5)
on conflict (model) do update
  set input_usd_per_million = excluded.input_usd_per_million,
      output_usd_per_million = excluded.output_usd_per_million;
