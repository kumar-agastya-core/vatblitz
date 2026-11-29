# Vendor-Specific Classification Rules
#
# Re-read on every run — no restart needed after edits.
# Highest priority: overrides _CATEGORY_RULES and all DB learned categories.
#
# Format: free text rules Claude reads as context injection.
# Be specific — include the exact vendor name substring and the category group + name.

# ── PACKAGING & SHIPPING ──────────────────────────────────────────────────────

Labelident GmbH: We buy shipping labels (A4/A6 rolls, large quantities 500+ pcs)
  for parcel dispatch and fulfilment — NOT office use.
  → Always classify as: Sonstige Ausgaben > Verpackungsmaterial
  → taxType: gross, 19% VAT (DE entity)
  → Do NOT use Bürobedarf even if the word "Etiketten" appears.

DHL Paket GmbH: All invoices are for shipping/parcel dispatch services
  outsourced to DHL — direct fulfilment cost, not office supplies.
  → Always classify as: Fremdleistungen / Versandkosten
  → taxType: gross, 19% VAT (DE entity)

# ── AMAZON ENTITIES (distinguish carefully) ───────────────────────────────────

Amazon EU S.à r.l.: FBA fees (Fulfillment by Amazon) — storage, pick/pack,
  shipping charged by Amazon's Luxembourg entity.
  → Always classify as: Kosten der Warenabgabe (account 6700)
  → taxType: externalService13b (Luxembourg entity, §13b UStG applies)
  → Do NOT use Provisionen or Sonstiges. Category 6700 = Kosten der Warenabgabe.

Amazon Online Germany GmbH: Kampagnengebühren — Sponsored Products,
  Sponsored Brands, display advertising charged by the German entity.
  → Always classify as: Werbekosten / Werbung
  → taxType: gross, 19% VAT (DE entity, NOT §13b)
  → Distinct from Amazon EU FBA fees even if both appear on same PDF.

# ── TIKTOK ENTITIES (distinguish carefully) ───────────────────────────────────

TikTok Technology Limited: Irish entity (VAT ID prefix IE).
  Platform service/technology fees.
  → Always classify as: Fremdleistungen
  → taxType: externalService13b (EU entity, §13b applies)

TikTok Information Technologies UK Limited: UK entity (post-Brexit).
  Advertising and promotion fees.
  → Always classify as: Werbekosten / Werbung
  → taxType: externalService13b (UK entity, §13b Abs.1 UStG still applies
    as Fremdleistung; UK is thirdPartyCountry but §13b not limited to EU)

TikTok Shop Germany: German TikTok marketplace commission fees.
  → Always classify as: Kosten der Warenabgabe (account 6700)
  → taxType: gross, 19% VAT (DE entity)

# ── EBAY ─────────────────────────────────────────────────────────────────────

eBay GmbH: Both subscription (Grundgebühr) AND commission (Verkaufsprovision)
  invoices from eBay's German entity.
  → Always classify as: Kosten der Warenabgabe (account 6700)
  → taxType: gross, 19% VAT (DE entity)
  → Do NOT split into two categories; use 6700 for both line types.

# ── LICENSING ─────────────────────────────────────────────────────────────────

Reclay Systems GmbH: Dual-entity vendor — check VAT ID prefix carefully:
  - Austrian entity (VAT ID starts with AT): Lizenzen und Konzessionen
    → taxType: externalService13b (EU §13b, Austria = intraCommunity)
  - German entity (VAT ID starts with DE): Lizenzen und Konzessionen
    → taxType: gross, 19% VAT (normal DE invoice)
  → Category is always Lizenzen und Konzessionen regardless of entity.

AuthoriseMe GmbH: Software licensing / SaaS licence fees.
  → Always classify as: Lizenzen und Konzessionen
  → taxType: gross, 19% VAT (DE entity)

# ── ACCOUNTING & PROFESSIONAL SERVICES ───────────────────────────────────────

AccountVat GmbH: VAT compliance and accounting services.
  → Always classify as: Buchführungskosten
  → taxType: gross, 19% VAT (DE entity)

# ── CAPITAL EXPENDITURE ───────────────────────────────────────────────────────

RE-INvent Retail GmbH: All invoices are for capital goods / equipment
  (Wirtschaftsgüter) regardless of line item descriptions.
  → Always classify as: Anschaffungen (Wirtschaftsgüter / Geringwertige Wirtschaftsgüter)
  → taxType: gross, 19% VAT (DE entity)
  → Do NOT reclassify to Bürobedarf or Sonstiges even for small amounts.

# ─────────────────────────────────────────────────────────────────────────────
# HOW THE AGENT USES THIS FILE:
#
# 1. Substring-match vendor_name (case-insensitive) against each block header.
# 2. First match wins — more specific names listed first take priority.
# 3. After classification: call update_vendor_history() to keep DB in sync.
# 4. To add a rule: append a block and save — no restart needed.
# 5. To disable: comment out the block with #.
#
# Do NOT add rules for standard vendors already well-handled by _CATEGORY_RULES.
# Only add rules for confirmed edge cases or disambiguation failures.
# ─────────────────────────────────────────────────────────────────────────────
