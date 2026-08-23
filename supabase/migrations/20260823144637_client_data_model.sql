-- Phase 1: the client data model was thin — operational fields for the
-- pipeline (VAT ID, IBANs, status) but nothing about the actual business
-- relationship: no contact info, no Steuernummer (distinct from USt-IdNr —
-- income tax vs. VAT/EU trade), no address, no VAT filing cadence/deadline,
-- no external Steuerberater reference, no engagement start date.

create type public.filing_frequency as enum ('monthly', 'quarterly', 'yearly');

alter table public.clients
  add column contact_name text,
  add column contact_email text,
  add column contact_phone text,
  add column billing_email text,
  add column steuernummer text,
  add column street text,
  add column zip text,
  add column city text,
  add column filing_frequency public.filing_frequency,
  add column dauerfristverlaengerung boolean not null default false,
  add column next_vat_deadline date,
  add column last_filing_at date,
  add column steuerberater_name text,
  add column steuerberater_email text,
  add column engagement_started_at date;
