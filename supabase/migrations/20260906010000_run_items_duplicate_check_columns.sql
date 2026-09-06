-- The duplicate-invoice guard (§3 Stage 4: "if a booked run_items row
-- exists for this contact_id with the same invoice_number, or the same
-- gross and issue_date") needs these on run_items — none of them existed
-- yet (only vendor_name_extracted was stored, not the actual contact match
-- or the invoice's own number/date).
alter table public.run_items
  add column if not exists contact_id text,
  add column if not exists invoice_number text,
  add column if not exists issue_date date;

create index if not exists run_items_duplicate_check_idx
  on public.run_items (client_id, contact_id, outcome, invoice_number);
