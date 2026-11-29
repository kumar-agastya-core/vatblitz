# Lexware Invoice Automation

Automatically processes invoices sitting in Lexware's **"Zu prüfen"** (needs review) inbox.

For each invoice it:
1. Downloads the attached PDF from Lexware
2. Sends it to Claude AI to extract all invoice data and classify the expense category
3. Updates the voucher in Lexware (vendor, amount, tax, category) and moves it to **Open**

---

## What It Does

```
Lexware "Zu prüfen" inbox
        ↓  (download PDFs)
   pdf/inbox/
        ↓  (Claude AI extracts + classifies)
   Lexware voucher updated → Open
        ↓
   pdf/processed/   ← success
   pdf/failed/      ← needs manual review
```

**Pipeline steps (run automatically by `main.py`):**
1. Sync all contacts from Lexware into local SQLite cache
2. Sync all posting categories from Lexware into local SQLite cache
3. Download unchecked "Zu prüfen" voucher PDFs into `pdf/inbox/`
4. For each PDF — extract data with Claude, update the voucher in Lexware

---

## Requirements

- Python 3.9+
- A [Lexware Office](https://www.lexware.de/lexware-office/) account with API access
- An [Anthropic API](https://console.anthropic.com/) key (Claude)

---

## Setup

### 1. Clone the repo

```bash
git clone https://github.com/your-username/lexware-invoice-automation.git
cd lexware-invoice-automation
```

### 2. Install dependencies

```bash
pip install -r requirements.txt
```

Or with a virtual environment (recommended):

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 3. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env` and fill in your values:

```env
LEXWARE_API_KEY=your_lexware_api_key_here
ANTHROPIC_API_KEY=your_anthropic_api_key_here
OWN_VAT_ID=DE123456789
OWN_IBANS=DE89370400440532013000
ZU_PRUEFEN_OUTGO_ID=your-zu-pruefen-uuid-here
```

**How to get each value:**

| Variable | Where to find it |
|---|---|
| `LEXWARE_API_KEY` | Lexware Office → Settings → API → Generate key |
| `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com/) → API Keys |
| `OWN_VAT_ID` | Your company's German VAT ID (e.g. `DE123456789`) |
| `OWN_IBANS` | Your company's IBAN(s), comma-separated (used to avoid treating your own bank as a vendor) |
| `ZU_PRUEFEN_OUTGO_ID` | See step 4 below |

### 4. Find your "Zu prüfen" category UUID

Run the pipeline once (it will fail on unknown categories, that's fine) — the categories sync will populate the local DB. Then run:

```bash
python3 -c "
import sqlite3
conn = sqlite3.connect('db/lexware.db')
rows = conn.execute(\"SELECT id, group_name, name FROM posting_categories WHERE name LIKE '%prüfen%' AND type='outgo'\").fetchall()
for r in rows: print(r)
conn.close()
"
```

Copy the UUID from the output and set it as `ZU_PRUEFEN_OUTGO_ID` in your `.env`.

---

## Running

### Full pipeline (recommended)

```bash
python3 main.py
```

This syncs contacts + categories, downloads new PDFs, processes all invoices in `pdf/inbox/`, and prints a summary.

### View open vouchers as a table

```bash
python3 report.py                    # print table to terminal
python3 report.py --csv              # also export to open_vouchers.csv
python3 report.py --status overdue   # filter by status
```

---

## Vendor Rules

You can add business-specific classification rules in `vendor_rules.md` without touching any code. The file is plain text — write rules however makes sense to you.

**Example `vendor_rules.md`:**

```
Labelident GmbH: We buy shipping labels (A4/A6 rolls, 500+ pcs) for parcel dispatch.
  → Always classify as Sonstige Ausgaben > Verpackungsmaterial, NOT Bürobedarf.

Some EU SaaS: Monthly software subscription.
  → Classify as Sonstige Ausgaben > Lizenzen und Konzessionen §13b
```

Rules in this file take **highest priority** over all general classification logic. Changes take effect on the next run — no restart needed.

---

## Folder Structure

```
lexware-invoice-automation/
├── main.py               # Entry point — runs the full pipeline
├── processor.py          # Core: Claude extraction + Lexware PUT
├── downloader.py         # Downloads PDFs from Lexware
├── lexware_client.py     # Lexware REST API client
├── contacts_sync.py      # Syncs contacts to local DB
├── categories_sync.py    # Syncs posting categories to local DB
├── db.py                 # SQLite connection manager
├── report.py             # Terminal report of open vouchers
├── vendor_rules.md       # Your business-specific classification rules
├── requirements.txt
├── .env.example          # Template — copy to .env and fill in
├── db/
│   ├── schema.sql        # SQLite schema
│   └── lexware.db        # Auto-created on first run (gitignored)
└── pdf/
    ├── inbox/            # PDFs waiting to be processed
    ├── processed/        # Successfully processed PDFs
    └── failed/           # PDFs that need manual review
```

---

## Updating

To update vendor rules, edit `vendor_rules.md` and re-run `python3 main.py`. No code changes needed.

To update the pipeline code:

```bash
git pull
pip install -r requirements.txt   # in case dependencies changed
python3 main.py
```

---

## How Invoice Classification Works

1. The PDF is sent to Claude (Haiku) as a base64-encoded document
2. Claude extracts: vendor name, VAT ID, invoice number, date, amounts, tax rates
3. Claude selects the best **Lexware posting category** from your live category list
4. A set of accounting rules in the prompt handles:
   - §13b reverse charge (EU and Drittland) — only applied when vendor has no DE VAT ID AND charged 0 VAT
   - Insurance (vatfree)
   - Vehicle costs, travel, assets, shipping, etc.
5. Your `vendor_rules.md` overrides apply on top of the general rules

**Tax handling:**
- §13b categories: `taxRatePercent=19, taxAmount=0` (Lexware handles the accounting internally)
- "Zu prüfen" fallback: `taxRatePercent=0, taxAmount=0`
- All other: tax calculated from gross using Spaltenmethode (`tax = gross - gross / (1 + rate/100)`)

---

## Error Handling

| Situation | Behaviour |
|---|---|
| No contact found for vendor | Skipped — create vendor in Lexware, re-run |
| No invoice number on receipt | Skipped — voucher left unchanged, PDF → `failed/` |
| Voucher locked to bank transaction (403) | Skipped — voucher left unchanged |
| Claude rate limit (429) | Auto-retry up to 3× with exponential backoff |
| Claude API credit exhausted | Fails with clear error message |

---

## Re-running Failed Invoices

PDFs in `pdf/failed/` can be retried — just move them back to `pdf/inbox/` and run `python3 main.py` again.

---

## Privacy & Security

- `.env` is gitignored — never committed
- `db/lexware.db` is gitignored — contains your synced contacts and categories
- `pdf/` folders are gitignored — contain your invoice documents
- `*.csv` is gitignored — contains financial report data

---

## License

MIT
