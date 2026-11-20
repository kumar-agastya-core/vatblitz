-- Outcome for a voucher processed during a "contacts only" run: contact
-- already known (or just resolved), nothing further attempted on purpose —
-- never categorised, never booked, so it can't trip a duplicate-booking
-- check that only matters for actual bookings.
alter type public.run_item_outcome add value if not exists 'contact_checked';
