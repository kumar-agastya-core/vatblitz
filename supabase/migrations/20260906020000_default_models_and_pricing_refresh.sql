-- Settings-level default model choice for both Claude and Gemini (a
-- per-client claude_model override already existed; this is the fallback
-- everyone uses unless overridden, and the first-ever Gemini model choice
-- at all — Gemini was previously always hardcoded to DEFAULT_GEMINI_MODEL).
-- Also tracks the last automatic/manual pricing refresh so the UI can show
-- it honestly instead of implying a live, always-current feed.
alter table public.admin_preferences
  add column if not exists default_claude_model text,
  add column if not exists default_gemini_model text,
  add column if not exists pricing_last_refreshed_at timestamptz,
  add column if not exists pricing_last_refresh_status text,
  add column if not exists pricing_last_refresh_summary text;
