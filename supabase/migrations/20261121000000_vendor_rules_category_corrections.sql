-- Three confirmed-wrong categorizations from a real approval queue review
-- (Reclay packaging LICENSE treated as a materials purchase, pikantum and
-- Hansepack24 goods purchases pulled toward "cost of distribution" by an
-- incidental shipping line item). Global rules (client_id null) since each
-- is a fact about the vendor itself, not about any one client.
insert into public.vendor_rules (client_id, vendor_match, rule_text) values
(
  null,
  'Reclay Systems GmbH',
  'Reclay Systems GmbH invoices are for the mandatory VerpackG dual-system packaging-recycling license (Lizenzentgelt / Systembeteiligungspflicht) — a compliance/licensing cost, NEVER a purchase of physical packaging material. Do not categorize as Verpackungsmaterial; use the best-fitting license/compliance category instead (e.g. Lizenzen und Konzessionen).'
),
(
  null,
  'pikantum KG',
  'pikantum KG is a wholesale food/spice supplier — their invoices are goods purchases (raw materials for resale), category Material/Waren > Wareneinkauf. An incidental shipping/freight line item on their invoice (e.g. "DHL Paket B2B") is part of the goods purchase and must never change the category to a distribution/selling-cost category like Kosten der Warenabgabe.'
),
(
  null,
  'Hansepack24 GmbH',
  'Hansepack24 GmbH sells packaging/shipping supplies (cardboard boxes, mailers) — their invoices are Verpackungsmaterial purchases. An incidental carrier line item (e.g. "UPS Versand") does not change this to a distribution/selling-cost category like Kosten der Warenabgabe.'
);
