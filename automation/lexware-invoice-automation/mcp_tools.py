"""
mcp_tools.py
────────────
Python MCP Server for the Universal Lexware Bookkeeper Agent.
Provides PDF processing, rules engine, settlement parsing, and duplicate
detection.  Runs alongside the TypeScript Lexware MCP server.

Works for any business — restaurant, e-commerce, consulting, construction,
retail, services. No hardcoded vendor names, category UUIDs, or rules.
The agent learns each business's patterns through use.

Transport:   stdio (MCP standard)
Start with:  python mcp_tools.py
"""

import asyncio
import base64
import csv
import io
import json
import logging
import os
import re
import shutil
import sys
import time
import urllib.request
import urllib.error
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional

import anthropic
import pdfplumber
import requests
from mcp.server import Server
from mcp import types
from mcp.server.stdio import stdio_server

# ── Path setup ─────────────────────────────────────────────────────────────
_HERE = Path(__file__).parent

import db as _db_module  # noqa: E402

_db_env = os.environ.get("DB_PATH")
if _db_env:
    _db_module.DB_PATH = Path(_db_env)

from db import get_db  # noqa: E402

# ── Logging ────────────────────────────────────────────────────────────────
(_HERE / "logs").mkdir(exist_ok=True)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(_HERE / "logs" / "mcp_tools.log", encoding="utf-8"),
        logging.StreamHandler(sys.stderr),
    ],
)
log = logging.getLogger("mcp_tools")


# ═══════════════════════════════════════════════════════════════════════════
# DB INITIALISATION — rules engine tables (all from CLAUDE.md §7)
# ═══════════════════════════════════════════════════════════════════════════

_RULES_DDL = """
CREATE TABLE IF NOT EXISTS vendor_rules (
    vendor_name        TEXT PRIMARY KEY,
    category_id        TEXT,
    tax_type           TEXT,
    split_json         TEXT,
    approval_threshold REAL,
    always_unchecked   INTEGER DEFAULT 0,
    notes              TEXT,
    created_at         TEXT    DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS customer_rules (
    customer_name        TEXT PRIMARY KEY,
    payment_condition_id TEXT,
    print_layout_id      TEXT,
    discount_pct         REAL    DEFAULT 0,
    dunning_level1_days  INTEGER DEFAULT 14,
    dunning_level2_days  INTEGER DEFAULT 28,
    dunning_level3_days  INTEGER DEFAULT 42
);
CREATE TABLE IF NOT EXISTS country_tax_cache (
    country_code       TEXT PRIMARY KEY,
    tax_classification TEXT,
    cached_at          TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS amount_rules (
    id                     INTEGER PRIMARY KEY CHECK (id = 1),
    auto_approve_below     REAL    DEFAULT 500.00,
    always_unchecked_above REAL    DEFAULT 5000.00,
    zero_tax_alert         INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS transaction_type_rules (
    transaction_type TEXT PRIMARY KEY,
    category_id      TEXT,
    tax_type         TEXT,
    voucher_type     TEXT,
    notes            TEXT
);
CREATE TABLE IF NOT EXISTS contact_category_history (
    contact_id   TEXT,
    category_id  TEXT,
    voucher_type TEXT,
    tax_type     TEXT,
    usage_count  INTEGER DEFAULT 1,
    last_used_at TEXT    DEFAULT (datetime('now')),
    PRIMARY KEY (contact_id, category_id, voucher_type)
);
CREATE TABLE IF NOT EXISTS extraction_rules (
    vendor_name          TEXT PRIMARY KEY,
    stop_words_json      TEXT,
    max_pages            INTEGER DEFAULT 99,
    invoice_number_regex TEXT
);
CREATE TABLE IF NOT EXISTS processed_settlements (
    settlement_id    TEXT PRIMARY KEY,
    processed_at     TEXT DEFAULT (datetime('now')),
    voucher_ids_json TEXT,
    total_amount     REAL
);
CREATE TABLE IF NOT EXISTS processed_invoices (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    contact_id     TEXT,
    invoice_number TEXT,
    amount         REAL,
    voucher_date   TEXT,
    voucher_id     TEXT,
    created_at     TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS business_config (
    id                INTEGER PRIMARY KEY CHECK (id = 1),
    business_type     TEXT,
    company_name      TEXT,
    vat_id            TEXT,
    approval_threshold REAL    DEFAULT 5000.00,
    currency          TEXT    DEFAULT 'EUR',
    setup_complete    INTEGER DEFAULT 0,
    created_at        TEXT    DEFAULT (datetime('now')),
    updated_at        TEXT    DEFAULT (datetime('now'))
);
"""


def _init_rules_db() -> None:
    """Create all rules engine tables if they do not already exist."""
    with get_db() as db:
        db.executescript(_RULES_DDL)
        db.execute("INSERT OR IGNORE INTO amount_rules (id) VALUES (1)")
        db.execute("INSERT OR IGNORE INTO business_config (id) VALUES (1)")
        # Migration: add iban column to contacts if missing
        cols = [r[1] for r in db.execute("PRAGMA table_info(contacts)").fetchall()]
        if cols and "iban" not in cols:
            db.execute("ALTER TABLE contacts ADD COLUMN iban TEXT")
            log.info("Migrated contacts table: added iban column")
    log.info("Rules DB tables initialised")


# ═══════════════════════════════════════════════════════════════════════════
# SHARED CONSTANTS & HELPERS
# ═══════════════════════════════════════════════════════════════════════════

_EU_VAT_PREFIXES = {
    "AT", "BE", "BG", "CY", "CZ", "DK", "EE", "FI", "FR", "GR",
    "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL",
    "PT", "RO", "SE", "SI", "SK",
}

_STOP_WORDS = [
    "Zahlungsbedingungen",
    "AGB",
    "Allgemeine Geschäftsbedingungen",
    "Bankverbindung",
    "Haftungsausschluss",
    "Impressum",
]

_CONSTRUCTION_RE = re.compile(
    r"\b(Bauleistung|Bauarbeiten|Gerüstbau|Gerüst\b|Gebäudereinigung"
    r"|Montage\s.{0,20}(?:Bau|Gebäude)|§\s*13b\s+UStG?|13b\s+UStG?)\b",
    re.IGNORECASE,
)
_EXT_SERVICE_RE = re.compile(
    r"\b(Fremdleistung|Subunternehmer|Werkvertrag)\b",
    re.IGNORECASE,
)
_VATFREE_RE = re.compile(
    r"(§\s*19\s+UStG?|Kleinunternehmer|steuerfrei|steuerbefreit)",
    re.IGNORECASE,
)
_LEGAL_SUFFIXES_RE = re.compile(
    r"\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|UG|AG|KG|OHG|GbR|e\.?\s*K\.?"
    r"|Einzelunternehmen|Ltd\.?|S\.A\.|B\.V\.)\b",
    re.IGNORECASE,
)
_MAX_CHARS = 6000

_LEXWARE_API_BASE = "https://api.lexware.io"
_REQUEST_DELAY    = 1.10   # seconds between Lexware API calls

# ── Pipeline constants ─────────────────────────────────────────────────────
ZU_PRUEFEN_OUTGO_ID = "8d2e71c6-09d5-439a-a295-a9e71661afcd"
_VALID_TAX_TYPES    = {"gross", "net", "vatfree"}
_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)

# ── Own company identifiers (exclude from vendor matching) ─────────────────
_OWN_VAT   = re.sub(r"\s", "", os.environ.get("OWN_VAT_ID", "")).upper()
_OWN_IBANS = {
    i.strip().upper().replace(" ", "")
    for i in os.environ.get("OWN_IBANS", "").split(",")
    if i.strip()
}

# ── Anthropic client ───────────────────────────────────────────────────────
_ANTHROPIC_MODEL  = os.environ.get("CLAUDE_MODEL", "claude-sonnet-4-6")
_CLAUDE_MIN_GAP   = 15.0   # min seconds between Claude API calls
_last_claude_t    = 0.0
_anthropic_client: Optional[anthropic.Anthropic] = None

def _get_anthropic() -> anthropic.Anthropic:
    global _anthropic_client
    if _anthropic_client is None:
        _anthropic_client = anthropic.Anthropic(
            api_key=os.environ.get("ANTHROPIC_API_KEY", "")
        )
    return _anthropic_client

def _throttle_claude() -> None:
    global _last_claude_t
    elapsed = time.time() - _last_claude_t
    if elapsed < _CLAUDE_MIN_GAP:
        time.sleep(_CLAUDE_MIN_GAP - elapsed)
    _last_claude_t = time.time()

def _claude_call(**kwargs) -> Any:
    _throttle_claude()
    wait = 60.0
    for attempt in range(4):
        try:
            return _get_anthropic().messages.create(**kwargs)
        except anthropic.RateLimitError:
            if attempt >= 3:
                raise
            log.warning("Claude 429 — waiting %.0fs (attempt %d/3)", wait, attempt + 1)
            time.sleep(wait)
            wait *= 1.5
            _last_claude_t = time.time()
        except (anthropic.APIConnectionError, anthropic.APITimeoutError) as e:
            if attempt >= 3:
                raise
            log.warning("Claude %s — waiting %.0fs (attempt %d/3)", type(e).__name__, wait, attempt + 1)
            time.sleep(wait)
            wait *= 1.5
    raise RuntimeError("Claude retry loop exhausted")

# ── Vendor rules file path (configurable per business) ────────────────────
_VENDOR_RULES_PATH = Path(os.environ.get("VENDOR_RULES_PATH", "vendor_rules.md"))

# ── PDF inbox/processed/failed dirs ───────────────────────────────────────
_PDF_INBOX     = Path(os.environ.get("PDF_INBOX",     "pdf/inbox"))
_PDF_PROCESSED = Path(os.environ.get("PDF_PROCESSED", "pdf/processed"))
_PDF_FAILED    = Path(os.environ.get("PDF_FAILED",    "pdf/failed"))
_PDF_CALIB     = Path(os.environ.get("PDF_CALIB",     "pdf/calibration_cache"))

# ── Lexware rate-limited session ───────────────────────────────────────────
_last_lx_t = 0.0

def _lx_session() -> requests.Session:
    s = requests.Session()
    api_key = os.environ.get("LEXWARE_API_KEY", "")
    s.headers.update({
        "Authorization": f"Bearer {api_key}",
        "Content-Type":  "application/json",
        "Accept":        "application/json",
    })
    return s

def _lx_sleep() -> None:
    global _last_lx_t
    elapsed = time.time() - _last_lx_t
    if elapsed < _REQUEST_DELAY:
        time.sleep(_REQUEST_DELAY - elapsed)
    _last_lx_t = time.time()

def _lx_get(path: str, params: Optional[dict] = None) -> Any:
    _lx_sleep()
    url = f"{_LEXWARE_API_BASE}{path}"
    r = _lx_session().get(url, params=params)
    r.raise_for_status()
    return r.json()

def _lx_get_all_pages(path: str, extra_params: Optional[dict] = None, size: int = 100) -> list:
    items, page = [], 0
    while True:
        params = {"page": page, "size": size, **(extra_params or {})}
        data = _lx_get(path, params=params)
        content = data.get("content", [])
        items.extend(content)
        if data.get("last", True) or not content:
            break
        page += 1
    return items

def _lx_get_bytes(path: str) -> bytes:
    _lx_sleep()
    url = f"{_LEXWARE_API_BASE}{path}"
    r = _lx_session().get(url, headers={"Accept": "application/pdf"})
    r.raise_for_status()
    return r.content

def _lx_put(path: str, payload: dict) -> dict:
    _lx_sleep()
    url = f"{_LEXWARE_API_BASE}{path}"
    r = _lx_session().put(url, json=payload, headers={"Accept": "*/*"})
    r.raise_for_status()
    return r.json() if r.text.strip() else {}

# ══════════════════════════════════════════════════════════════════════════
# PIPELINE DATA CLASSES
# ══════════════════════════════════════════════════════════════════════════

@dataclass
class TaxItem:
    rate:  float
    net:   float
    tax:   float
    gross: float

@dataclass
class InvoiceData:
    vendor_name:         Optional[str]
    iban:                Optional[str]
    vat_id:              Optional[str]
    tax_number:          Optional[str]
    invoice_number:      Optional[str]
    invoice_date:        Optional[str]
    due_date:            Optional[str]
    total_gross:         Optional[float]
    total_tax:           Optional[float]
    tax_items:           list = field(default_factory=list)
    tax_type:            str  = "gross"
    category_suggestion: Optional[str] = None

@dataclass
class CategoryResult:
    category_id:   str
    category_name: str
    group_name:    str
    method:        str  # "claude" | "fallback"

# ══════════════════════════════════════════════════════════════════════════
# PIPELINE PROMPT CONSTANTS
# ══════════════════════════════════════════════════════════════════════════

_SYSTEM = (
    "You are a German bookkeeping assistant and tax expert for Lexware.\n"
    "Given a PDF invoice and a list of expense categories, extract all invoice data "
    "AND select the single best posting category UUID.\n"
    "Return ONLY valid JSON — no markdown, no explanation, no prose.\n"
    f"Never return VAT ID {_OWN_VAT or 'our company VAT'} as the vendor — "
    "that is our own VAT ID. Find the actual issuer instead.\n"
    "Dates must be YYYY-MM-DD. All amounts must be numeric floats."
)

_PROMPT_TEMPLATE = """\
Extract all invoice data from the attached PDF AND pick the best expense category.
Return a single JSON object:

{{
  "vendor_name": "Full legal company name of the invoice issuer (NOT the recipient)",
  "iban": "Vendor IBAN or null",
  "vat_id": "Vendor VAT ID — NOT {own_vat} — or null",
  "tax_number": "Steuernummer or null",
  "invoice_number": "Invoice/receipt number. For retail receipts (Kassenbon) with no formal invoice number, use the barcode number or Kassenbon-Nummer printed on the receipt. Only null if truly no number exists anywhere.",
  "invoice_date": "YYYY-MM-DD or null",
  "due_date": "YYYY-MM-DD or null",
  "total_gross": 0.00,
  "total_tax": 0.00,
  "tax_items": [{{"rate": 19.0, "net": 0.00, "tax": 0.00, "gross": 0.00}}],
  "tax_type": "gross",
  "category_suggestion": "One-line description of what this invoice is for",
  "category_id": "UUID of the single best matching category from the list below",
  "category_name": "Name of that category",
  "category_group": "Group name of that category"
}}

tax_type: gross (VAT included) | net (VAT on top) | vatfree (§4 UStG / Kleinunternehmer)
tax_items: one entry per tax rate. If all items at same rate → one entry. Multiple rates → one per rate.
If no tax_items can be extracted but you have total_gross and total_tax, infer one tax_item.

{category_rules}

AVAILABLE CATEGORIES (group > name = UUID):
{categories}

Extract from the attached PDF and return the JSON object above.
{vendor_rules}"""

_CATEGORY_RULES = """\
═══ CRITICAL — §13b ELIGIBILITY (check this FIRST, before anything else) ═══
§13b reverse charge ONLY applies when ALL THREE conditions are true:
  1. Vendor is NOT established in Germany (non-DE VAT ID or no DE address)
  2. The vendor did NOT charge VAT on the invoice (total_tax = 0, no VAT line shown)
  3. The service is received in Germany by a German business
If the invoice shows actual VAT charged (VAT line > 0, e.g. "VAT 19% = 96,16 EUR"), it is
DOMESTIC or EU-with-local-VAT → use normal category WITHOUT §13b suffix.

ENTITY vs BRAND: Always classify by the specific legal entity on the invoice, NOT the brand.
  Amazon Online Germany GmbH (DE VAT ID, DE address) → German domestic → no §13b
  Amazon EU S.à r.l. (LU VAT ID) → EU service → §13b EU (only if no VAT charged)
  Amazon Web Services EMEA SARL (LU VAT ID) → EU → §13b EU
  Amazon.com Inc / AWS Inc (US) → Drittland → §13b Drittland

═══ DETECT VENDOR COUNTRY (required for §13b rules) ═══
Check VAT ID prefix: DE=Germany(domestic). EU prefixes=AT BE BG CY CZ DK EE FI FR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK.
All others (US GB AU CH CA JP IN SG NZ etc.)=Drittland.
No VAT ID? Use vendor address country. Unknown? Use brand knowledge (AWS=US=Drittland, GitHub=US=Drittland).

═══ REVERSE CHARGE §13b — CHECK FIRST ═══
Always use dedicated §13b category for foreign services. tax_type="gross" for ALL §13b invoices.
EU vendor providing SERVICES (no VAT on invoice):
  SaaS/licenses (GitHub, Atlassian, JetBrains) → Lizenzen und Konzessionen §13b
  Advertising (Google Ads EU, Meta EU) → Werbung §13b
  Consulting/legal → Beratung §13b | Training → Fortbildung §13b | Other → Fremdleistungen §13b
Drittland vendor providing SERVICES (US, UK, AU, CH, CA etc.):
  SaaS/licenses (AWS, Canva, Adobe, Notion, Zoom, OpenAI, Stripe) → Lizenzen und Konzessionen §13b Drittland
  Advertising → Werbung §13b Drittland | Consulting → Beratung §13b Drittland
  Training → Fortbildung §13b Drittland | Other → Fremdleistungen §13b Drittland
German construction subcontractor → Fremdleistungen > Bauleistungen §13b
EU/Drittland physical goods (shipped) → normal category, tax_type="gross"

═══ INSURANCE (always vatfree) ═══
Insurance premiums (liability, property, health, vehicle, D&O, cyber, legal) → Versicherungen (betrieblich). tax_type="vatfree"

═══ VEHICLE ═══
Leasing/financing → Fahrzeug > Mietleasing Kfz (NEVER Raumkosten > Miete)
Fuel, EV charging, car wash → Fahrzeug > Kraftstoff/Ladestrom
Vehicle insurance → Fahrzeug > Kfz-Versicherung. tax_type="vatfree"
Repair, maintenance, TÜV → Fahrzeug > Kfz-Reparaturen
Parking, tolls → Fahrzeug > Sonstige Kfz-Kosten
Vehicle tax → Fahrzeug > Kfz-Steuer. tax_type="vatfree"

═══ TRAVEL ═══
Hotel/accommodation → Reisen > Übernachtung (room 7%, breakfast 19% — separate tax_items)
Flights, trains, public transport → Reisen > Fahrtkosten
Taxi/rideshare → Reisen > Fahrtkosten (taxi=7% in Germany)
Business meals with EXTERNAL partners → Bewirtungskosten (NOT team meals)

═══ ASSETS & EQUIPMENT ═══
Single item net > €800 (laptop, server, furniture) → Anlagevermögen
Single item net €250-800 → GWG (appropriate category)
Physical hardware (monitors, keyboards, cables, printers, headsets) → Büroausstattung or Bürobedarf (NEVER Fremdleistungen)

═══ SHIPPING ═══
Packaging bulk (500+ units) → Verpackungsmaterial / Versandkosten
Packaging small qty (office use) → Bürobedarf
Postage, DHL/UPS/FedEx → Porto / Versandkosten

═══ SOFTWARE (domestic DE vendors only — use §13b rules above for foreign!) ═══
SaaS/cloud from DE vendor → Lizenzen und Konzessionen
Software maintenance → Wartungskosten für Hard- und Software
Domain, SSL certificates → Lizenzen und Konzessionen (NOT Telekommunikation)

═══ COMMUNICATION ═══
Phone plans, landline, internet, VoIP → Telekommunikation (ONLY actual telecom — not SaaS, not hosting)

═══ OFFICE SUPPLIES ═══
Paper, toner, pens → Bürobedarf
Business cards, branded stationery → Werbung (marketing purpose)

═══ PROFESSIONAL SERVICES ═══
Bookkeeping, payroll → Beratung > Buchführungskosten
Tax advisor → Beratung > Steuerberater
Lawyer, notary → Beratung > Rechtsanwalt
Cleaning → Reinigungskosten
IT/management consulting (DE) → Beratung or Fremdleistungen

═══ MARKETING ═══
Advertising, SEO, online marketing → Werbung
Business gifts ≤ €50 net → Geschenke
Team events, employee gifts → Personalkosten > Aufmerksamkeiten

═══ FINANCIAL ═══
Bank fees, transaction fees → Nebenkosten des Geldverkehrs
Interest payments → Zinsaufwendungen
Government fines, penalties → Nicht abzugsfähige Aufwendungen

═══ EDUCATION & MEMBERSHIPS ═══
Training, courses, conferences (DE) → Fortbildung
Association fees, IHK → Beiträge

═══ GOODS & SUBCONTRACTORS ═══
Raw materials / goods for resale → Material/Waren > Wareneinkauf
Subcontractors / freelancers (DE) → Fremdleistungen > Freelancer/Freie Mitarbeiter

═══ FACILITIES ═══
Rent/lease for office/warehouse (NOT vehicles) → Raumkosten > Miete/Pacht
Electricity, gas, water → Raumkosten > Strom, Wasser, Gas

═══ DISAMBIGUATION ═══
Foreign services: ALWAYS §13b (EU) or §13b Drittland (non-EU). NEVER the base category.
Physical hardware is NEVER Fremdleistungen. Domains/hosting are NOT Telekommunikation.
Team meals → Personalkosten; Bewirtungskosten = external partners ONLY.

═══ FALLBACK ═══
If genuinely unclear → use UUID {zu_pruefen_uuid}"""


def _norm_name(s: str) -> str:
    if not s:
        return ""
    s = s.lower().strip()
    s = _LEGAL_SUFFIXES_RE.sub("", s)
    s = re.sub(r"[^\w\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def _edit_distance(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            curr.append(min(
                prev[j] + 1,
                curr[j - 1] + 1,
                prev[j - 1] + (0 if ca == cb else 1),
            ))
        prev = curr
    return prev[-1]


def _ok(data: Any) -> list[types.TextContent]:
    return [types.TextContent(type="text", text=json.dumps(data, ensure_ascii=False, default=str))]


def _err(msg: str, details: str = "") -> list[types.TextContent]:
    return [types.TextContent(type="text", text=json.dumps({"error": msg, "details": details}))]


def _lexware_get(path: str) -> tuple[int, Any]:
    """Make a GET request to the Lexware API. Returns (status_code, body)."""
    api_key = os.environ.get("LEXWARE_API_KEY", "")
    if not api_key:
        return 0, {"error": "LEXWARE_API_KEY not set"}
    url = f"{_LEXWARE_API_BASE}{path}"
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            return resp.status, body
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read().decode("utf-8"))
        except Exception:
            body = {"error": str(e)}
        return e.code, body
    except Exception as exc:
        return 0, {"error": str(exc)}


# ═══════════════════════════════════════════════════════════════════════════
# MCP SERVER
# ═══════════════════════════════════════════════════════════════════════════

server = Server("lexware-tools")


@server.list_tools()
async def list_tools() -> list[types.Tool]:
    return [
        # ── GROUP 1: PDF Processing ─────────────────────────────────────
        types.Tool(
            name="extract-pdf-text",
            description=(
                "Extract text from a PDF and strip German invoice boilerplate. "
                "Truncates at first stop-word (Zahlungsbedingungen, AGB, Bankverbindung, …). "
                "Collapses repeated header/footer lines. Output capped at 6000 characters. "
                "Returns: {text, pages, chars_before_strip, chars_after_strip}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "file_path": {
                        "type": "string",
                        "description": "Absolute path to the PDF file on the local filesystem",
                    },
                },
                "required": ["file_path"],
            },
        ),
        types.Tool(
            name="detect-tax-type",
            description=(
                "Detect the correct German tax type from invoice text and optional vendor VAT ID. "
                "Applies rules in order: §13b Bauleistungen → §13b Fremdleistungen → "
                "§19 vatfree → EU intraCommunitySupply → default gross. "
                "Returns: {tax_type, confidence, reason}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "text": {
                        "type": "string",
                        "description": "Invoice text (from extract-pdf-text)",
                    },
                    "vendor_vat_id": {
                        "type": "string",
                        "description": "Vendor VAT ID, e.g. DE123456789 or LU12345678",
                    },
                },
                "required": ["text"],
            },
        ),
        types.Tool(
            name="calculate-vat-split",
            description=(
                "Calculate net and tax from a gross amount using Spaltenmethode: "
                "tax = gross − gross/(1+rate/100). Ensures net+tax==gross after rounding. "
                "Returns: {gross, net, tax, rate}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "gross_amount": {"type": "number", "description": "Gross amount including VAT"},
                    "tax_rate_percent": {
                        "type": "number",
                        "description": "Tax rate as percent: 0, 5, 7, 16, or 19",
                    },
                },
                "required": ["gross_amount", "tax_rate_percent"],
            },
        ),
        types.Tool(
            name="calculate-bill-split",
            description=(
                "Split a total gross amount into labelled line items by percentage. "
                "Validates percentages sum to 100 (±0.01). Last item adjusted for exact sum. "
                "Returns: list of {label, category_id, gross_amount, pct}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "total_gross": {"type": "number", "description": "Total gross amount to split"},
                    "splits": {
                        "type": "array",
                        "description": "Split definitions — must sum to 100%",
                        "items": {
                            "type": "object",
                            "properties": {
                                "pct": {"type": "number", "description": "Percentage of total, e.g. 60.0"},
                                "label": {"type": "string", "description": "Human-readable label"},
                                "category_id": {"type": "string", "description": "Posting category UUID"},
                            },
                            "required": ["pct", "label", "category_id"],
                        },
                    },
                },
                "required": ["total_gross", "splits"],
            },
        ),
        # ── GROUP 2: Rules Engine ───────────────────────────────────────
        types.Tool(
            name="get-rule",
            description=(
                "Look up a vendor rule by name. Normalises input (strips legal suffixes, lowercase) "
                "and applies fuzzy matching (Levenshtein ≤ 2). "
                "Returns the rule dict (with found:true) or {found:false}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "vendor_name": {"type": "string", "description": "Vendor company name to look up"},
                },
                "required": ["vendor_name"],
            },
        ),
        types.Tool(
            name="add-rule",
            description=(
                "Save or update a vendor rule. Rules match before Claude — a rule hit costs 0 tokens. "
                "Use split_json for multi-voucher patterns. "
                "Upserts on vendor_name."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "vendor_name": {"type": "string", "description": "Vendor name (primary key)"},
                    "category_id": {"type": "string", "description": "Posting category UUID"},
                    "tax_type": {
                        "type": "string",
                        "enum": [
                            "gross", "net", "vatfree",
                            "externalService13b", "constructionService13b", "intraCommunitySupply",
                        ],
                    },
                    "split_json": {
                        "type": "string",
                        "description": 'JSON array: [{"pct":60,"category_id":"uuid","label":"Provision"}]',
                    },
                    "approval_threshold": {
                        "type": "number",
                        "description": "Amount above which to post as unchecked for this vendor",
                    },
                    "always_unchecked": {
                        "type": "boolean",
                        "description": "Always post as unchecked regardless of amount",
                    },
                    "notes": {"type": "string", "description": "Free-text notes about this rule"},
                },
                "required": ["vendor_name"],
            },
        ),
        types.Tool(
            name="list-rules",
            description=(
                "Return all vendor rules with joined usage statistics from contact_category_history."
            ),
            inputSchema={"type": "object", "properties": {}},
        ),
        types.Tool(
            name="delete-rule",
            description="Delete a vendor rule by exact vendor_name match.",
            inputSchema={
                "type": "object",
                "properties": {
                    "vendor_name": {"type": "string"},
                },
                "required": ["vendor_name"],
            },
        ),
        types.Tool(
            name="get-vendor-history",
            description=(
                "Get posting category usage history for a Lexware contact. "
                "Sorted by usage_count DESC. Auto-apply when usage_count ≥ 3 and no hard rule exists."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "contact_id": {"type": "string", "description": "Lexware contact UUID"},
                },
                "required": ["contact_id"],
            },
        ),
        types.Tool(
            name="update-vendor-history",
            description=(
                "Increment usage count for a contact+category combination. "
                "Call after every successful voucher creation to build the learning DB."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "contact_id": {"type": "string", "description": "Lexware contact UUID"},
                    "category_id": {"type": "string", "description": "Posting category UUID"},
                    "voucher_type": {
                        "type": "string",
                        "enum": [
                            "purchaseinvoice", "purchasecreditnote",
                            "salesinvoice", "salescreditnote",
                        ],
                    },
                    "tax_type": {"type": "string"},
                },
                "required": ["contact_id", "category_id", "voucher_type", "tax_type"],
            },
        ),
        types.Tool(
            name="check-duplicate",
            description=(
                "Check if an invoice has already been processed. "
                "Matches on: same contact + amount within ±€0.50 + date within ±5 days. "
                "If invoice_number provided, checks exact match first (high confidence). "
                "Returns: {is_duplicate, confidence, matching_voucher_id}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "contact_id": {"type": "string", "description": "Lexware contact UUID"},
                    "amount": {"type": "number", "description": "Total gross amount in EUR"},
                    "date": {"type": "string", "description": "Invoice date yyyy-MM-dd"},
                    "invoice_number": {
                        "type": "string",
                        "description": "Supplier invoice number for exact-match check (optional)",
                    },
                },
                "required": ["contact_id", "amount", "date"],
            },
        ),
        types.Tool(
            name="check-settlement-processed",
            description="Check whether a settlement ID has already been logged. Returns {already_processed, processed_at}.",
            inputSchema={
                "type": "object",
                "properties": {
                    "settlement_id": {"type": "string"},
                },
                "required": ["settlement_id"],
            },
        ),
        types.Tool(
            name="log-processed-settlement",
            description=(
                "Record a completed settlement to prevent duplicate processing on the next run. "
                "Always call this after successfully creating all vouchers for a settlement."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "settlement_id": {"type": "string"},
                    "total_amount": {"type": "number", "description": "Total settlement amount in EUR"},
                    "voucher_ids": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Lexware voucher UUIDs created for this settlement",
                    },
                },
                "required": ["settlement_id", "total_amount", "voucher_ids"],
            },
        ),
        # ── GROUP 3: Settlement Processing ─────────────────────────────
        types.Tool(
            name="parse-settlement-csv",
            description=(
                "Parse a settlement CSV/TSV file from a payment platform. "
                "Returns raw structured data — the agent resolves categories using "
                "get-rule and get-transaction-rule, not hardcoded mappings. "
                "amazon: groups rows by transaction-type, attaches any matching DB rules. "
                "lieferando: extracts line types by keyword matching, returns period and amounts. "
                "generic: returns raw parsed rows. "
                "Returns platform-specific structured dict."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "file_path": {
                        "type": "string",
                        "description": "Absolute path to the CSV/TSV file",
                    },
                    "platform": {
                        "type": "string",
                        "enum": ["lieferando", "amazon", "generic"],
                    },
                },
                "required": ["file_path", "platform"],
            },
        ),
        types.Tool(
            name="validate-settlement-math",
            description=(
                "Verify that the sum of all line amounts in settlement_data equals total_amount "
                "within ±€0.01. Returns: {valid, calculated_total, stated_total, diff}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "settlement_data": {
                        "type": "object",
                        "description": "Output from parse-settlement-csv",
                    },
                },
                "required": ["settlement_data"],
            },
        ),
        # ── GROUP 4: Transaction Type Rules ─────────────────────────────
        types.Tool(
            name="get-transaction-rule",
            description="Look up a settlement transaction type rule. Returns rule or {found:false}.",
            inputSchema={
                "type": "object",
                "properties": {
                    "transaction_type": {
                        "type": "string",
                        "description": "e.g. Commission, FBAStorageFee, Subscription",
                    },
                },
                "required": ["transaction_type"],
            },
        ),
        types.Tool(
            name="add-transaction-rule",
            description="Save or update a transaction type rule. Upserts on transaction_type.",
            inputSchema={
                "type": "object",
                "properties": {
                    "transaction_type": {"type": "string"},
                    "category_id": {
                        "type": "string",
                        "description": "Posting category UUID from list-posting-categories (can be null to resolve later)",
                    },
                    "tax_type": {
                        "type": "string",
                        "enum": [
                            "gross", "net", "vatfree",
                            "externalService13b", "constructionService13b", "intraCommunitySupply",
                        ],
                    },
                    "voucher_type": {
                        "type": "string",
                        "enum": [
                            "purchaseinvoice", "salesinvoice",
                            "purchasecreditnote", "salescreditnote",
                        ],
                    },
                    "notes": {"type": "string"},
                },
                "required": ["transaction_type", "voucher_type"],
            },
        ),
        # ── GROUP 5: Business Configuration ────────────────────────────
        types.Tool(
            name="get-business-config",
            description=(
                "Read the business configuration stored in the local DB. "
                "Returns: {business_type, company_name, vat_id, approval_threshold, "
                "currency, setup_complete}. "
                "Call at the start of each session to understand the business context."
            ),
            inputSchema={"type": "object", "properties": {}},
        ),
        types.Tool(
            name="set-business-config",
            description=(
                "Store or update business configuration. Fetches company_name and vat_id "
                "automatically from GET /v1/profile. "
                "Call after run-initial-setup to record the business type."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "business_type": {
                        "type": "string",
                        "description": "Business type, e.g. 'restaurant', 'consulting', 'e-commerce', 'construction'",
                    },
                    "approval_threshold": {
                        "type": "number",
                        "description": "Amount above which vouchers are posted as unchecked (default: 5000)",
                    },
                    "notes": {
                        "type": "string",
                        "description": "Optional free-text notes about this business",
                    },
                },
                "required": ["business_type"],
            },
        ),
        types.Tool(
            name="run-initial-setup",
            description=(
                "One-command setup for a new business installation. "
                "1. Creates all DB tables. "
                "2. Fetches company name and VAT ID from GET /v1/profile. "
                "3. Syncs contacts from Lexware. "
                "4. Syncs posting categories from Lexware. "
                "5. Returns setup summary. "
                "Safe to call multiple times — all operations are idempotent."
            ),
            inputSchema={"type": "object", "properties": {}},
        ),
        # ── GROUP 6: Pipeline — Process Unchecked Vouchers ─────────────
        types.Tool(
            name="process-unchecked-vouchers",
            description=(
                "Full autonomous pipeline: fetches all unchecked ('Zu prüfen') vouchers "
                "from Lexware, downloads each attached PDF, sends to Claude API for "
                "extraction + category selection, matches vendor contact, runs math check, "
                "builds correct Lexware payload (Spaltenmethode, §13b handling), and PUTs "
                "each voucher from unchecked → open. "
                "Uses prompt caching for batch efficiency. "
                "Returns {processed, skipped, failed, total_tokens, results[]}."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "dry_run": {
                        "type": "boolean",
                        "description": "If true, extract and classify only — do not PUT to Lexware. Default false.",
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Max vouchers to process in this run. Default: all unchecked.",
                    },
                },
            },
        ),
        # ── GROUP 7: Calibration ────────────────────────────────────────
        types.Tool(
            name="calibrate",
            description=(
                "Read-only audit: downloads PDFs from Lexware for open/unchecked vouchers, "
                "re-classifies each with Claude, compares Claude's category suggestion vs "
                "the category currently set in Lexware. "
                "Outputs a mismatch report and generates a draft vendor_rules.md with "
                "entries for every vendor where Claude disagrees with Lexware. "
                "Safe: never writes to Lexware. Use after onboarding to find tuning opportunities."
            ),
            inputSchema={
                "type": "object",
                "properties": {
                    "vendor_filter": {
                        "type": "string",
                        "description": "Optional: filter to a specific vendor name (partial match).",
                    },
                    "limit": {
                        "type": "integer",
                        "description": "Max vouchers to audit. Default: all.",
                    },
                    "statuses": {
                        "type": "array",
                        "items": {"type": "string"},
                        "description": "Voucher statuses to audit. Default: [unchecked, open, overdue].",
                    },
                },
            },
        ),
    ]


@server.call_tool()
async def call_tool(name: str, arguments: dict) -> list[types.TextContent]:
    log.info("tool=%s args_keys=%s", name, list(arguments.keys()))
    try:
        return await _dispatch(name, arguments)
    except Exception as exc:
        log.exception("Tool %s raised %s: %s", name, type(exc).__name__, exc)
        return _err(str(exc), type(exc).__name__)


async def _dispatch(name: str, args: dict) -> list[types.TextContent]:
    # GROUP 1 — PDF Processing
    if name == "extract-pdf-text":
        return _extract_pdf_text(args["file_path"])
    if name == "detect-tax-type":
        return _detect_tax_type(args["text"], args.get("vendor_vat_id", ""))
    if name == "calculate-vat-split":
        return _calculate_vat_split(float(args["gross_amount"]), float(args["tax_rate_percent"]))
    if name == "calculate-bill-split":
        return _calculate_bill_split(float(args["total_gross"]), args["splits"])

    # GROUP 2 — Rules Engine
    if name == "get-rule":
        return _get_rule(args["vendor_name"])
    if name == "add-rule":
        return _add_rule(args)
    if name == "list-rules":
        return _list_rules()
    if name == "delete-rule":
        return _delete_rule(args["vendor_name"])
    if name == "get-vendor-history":
        return _get_vendor_history(args["contact_id"])
    if name == "update-vendor-history":
        return _update_vendor_history(
            args["contact_id"], args["category_id"],
            args["voucher_type"], args["tax_type"],
        )
    if name == "check-duplicate":
        return _check_duplicate(
            args["contact_id"], float(args["amount"]),
            args["date"], args.get("invoice_number"),
        )
    if name == "check-settlement-processed":
        return _check_settlement_processed(args["settlement_id"])
    if name == "log-processed-settlement":
        return _log_processed_settlement(
            args["settlement_id"], float(args["total_amount"]), args["voucher_ids"],
        )

    # GROUP 3 — Settlement Processing
    if name == "parse-settlement-csv":
        return _parse_settlement_csv(args["file_path"], args["platform"])
    if name == "validate-settlement-math":
        return _validate_settlement_math(args["settlement_data"])

    # GROUP 4 — Transaction Type Rules
    if name == "get-transaction-rule":
        return _get_transaction_rule(args["transaction_type"])
    if name == "add-transaction-rule":
        return _add_transaction_rule(args)

    # GROUP 5 — Business Configuration
    if name == "get-business-config":
        return _get_business_config()
    if name == "set-business-config":
        return _set_business_config(args)
    if name == "run-initial-setup":
        return await _run_initial_setup()

    # GROUP 6 — Pipeline
    if name == "process-unchecked-vouchers":
        return await _process_unchecked_vouchers(
            dry_run=bool(args.get("dry_run", False)),
            limit=args.get("limit"),
        )

    # GROUP 7 — Calibration
    if name == "calibrate":
        return await _calibrate(
            vendor_filter=args.get("vendor_filter"),
            limit=args.get("limit"),
            statuses=args.get("statuses", ["unchecked", "open", "overdue"]),
        )

    return _err(f"Unknown tool: {name!r}")


# ═══════════════════════════════════════════════════════════════════════════
# GROUP 1 — PDF PROCESSING
# ═══════════════════════════════════════════════════════════════════════════

def _extract_pdf_text(file_path: str) -> list[types.TextContent]:
    p = Path(file_path)
    if not p.exists():
        return _err(f"File not found: {file_path}")

    try:
        with pdfplumber.open(str(p)) as pdf:
            pages = len(pdf.pages)
            page_texts = [page.extract_text() or "" for page in pdf.pages]
        full_text = "\n".join(page_texts)
    except Exception as exc:
        return _err(f"PDF extraction failed: {exc}")

    chars_before = len(full_text)

    # Truncate at first stop-word occurrence
    lower = full_text.lower()
    cut = len(full_text)
    for sw in _STOP_WORDS:
        idx = lower.find(sw.lower())
        if 0 <= idx < cut:
            cut = idx
    text = full_text[:cut]

    # Collapse runs of 3+ blank lines
    text = re.sub(r"\n{3,}", "\n\n", text)

    # Remove repeated short lines that appear 3+ times (headers/footers)
    line_counts: dict[str, int] = {}
    for ln in text.splitlines():
        s = ln.strip()
        if s:
            line_counts[s] = line_counts.get(s, 0) + 1
    repeated = {s for s, cnt in line_counts.items() if cnt >= 3 and len(s) < 80}
    if repeated:
        seen: dict[str, int] = {}
        kept: list[str] = []
        for ln in text.splitlines():
            s = ln.strip()
            if s in repeated:
                seen[s] = seen.get(s, 0) + 1
                if seen[s] > 1:
                    continue
            kept.append(ln)
        text = "\n".join(kept)

    text = text[:_MAX_CHARS]
    return _ok({
        "text": text,
        "pages": pages,
        "chars_before_strip": chars_before,
        "chars_after_strip": len(text),
    })


def _detect_tax_type(text: str, vendor_vat_id: str = "") -> list[types.TextContent]:
    vat = re.sub(r"\s", "", vendor_vat_id).upper()
    prefix = vat[:2] if len(vat) >= 2 else ""

    # Rule 1: §13b Bauleistungen
    if _CONSTRUCTION_RE.search(text):
        return _ok({
            "tax_type": "constructionService13b",
            "confidence": "high",
            "reason": "§13b construction keywords found (Bauleistung / Gerüst / Montage Bau / §13b UStG)",
        })

    # Rule 2: §13b Fremdleistungen — only if vendor is non-German
    if _EXT_SERVICE_RE.search(text) and prefix and prefix != "DE":
        return _ok({
            "tax_type": "externalService13b",
            "confidence": "medium",
            "reason": f"External-service keyword + non-DE VAT prefix {prefix!r} → §13b Fremdleistungen",
        })

    # Rule 3: §19 Kleinunternehmer / steuerfrei
    if _VATFREE_RE.search(text):
        return _ok({
            "tax_type": "vatfree",
            "confidence": "high",
            "reason": "§19 UStG / Kleinunternehmer / steuerfrei keyword found in invoice text",
        })

    # Rule 4: EU intra-community supply (non-DE EU VAT ID prefix)
    if prefix and prefix != "DE" and prefix in _EU_VAT_PREFIXES:
        return _ok({
            "tax_type": "intraCommunitySupply",
            "confidence": "high",
            "reason": f"Vendor VAT ID prefix {prefix!r} is an EU member state (not DE) → intraCommunitySupply",
        })

    # Rule 5: Default
    return _ok({
        "tax_type": "gross",
        "confidence": "medium",
        "reason": "No special tax markers found — defaulting to gross (standard German invoice with VAT)",
    })


def _calculate_vat_split(gross: float, rate: float) -> list[types.TextContent]:
    if not (0 <= rate <= 100):
        return _err(f"tax_rate_percent must be between 0 and 100, got {rate}")
    if rate == 0:
        return _ok({"gross": round(gross, 2), "net": round(gross, 2), "tax": 0.0, "rate": 0.0})

    # Spaltenmethode: net = gross / (1 + rate/100)
    net = round(gross / (1 + rate / 100), 2)
    tax = round(gross - net, 2)
    # Guard against floating-point drift
    if round(net + tax, 2) != round(gross, 2):
        tax = round(gross - net, 10)
        tax = round(tax, 2)
    return _ok({"gross": round(gross, 2), "net": net, "tax": tax, "rate": rate})


def _calculate_bill_split(total_gross: float, splits: list) -> list[types.TextContent]:
    if not splits:
        return _err("splits list is empty")
    total_pct = sum(float(s["pct"]) for s in splits)
    if abs(total_pct - 100.0) > 0.01:
        return _err(
            f"Percentages sum to {total_pct:.4f}% — must be 100 (±0.01)",
            f"splits={splits}",
        )

    results: list[dict] = []
    running = 0.0
    for i, s in enumerate(splits):
        if i == len(splits) - 1:
            amount = round(total_gross - running, 2)
        else:
            amount = round(total_gross * float(s["pct"]) / 100, 2)
        running += amount
        results.append({
            "label": s["label"],
            "category_id": s["category_id"],
            "gross_amount": amount,
            "pct": float(s["pct"]),
        })
    return _ok(results)


# ═══════════════════════════════════════════════════════════════════════════
# GROUP 2 — RULES ENGINE
# ═══════════════════════════════════════════════════════════════════════════

def _get_rule(vendor_name: str) -> list[types.TextContent]:
    target = _norm_name(vendor_name)
    with get_db() as db:
        rows = db.execute("SELECT * FROM vendor_rules").fetchall()

    best_row = None
    best_dist = 999
    for row in rows:
        dist = _edit_distance(target, _norm_name(row["vendor_name"]))
        if dist < best_dist:
            best_dist = dist
            best_row = row

    if best_row is None or best_dist > 2:
        return _ok({"found": False})

    return _ok({**dict(best_row), "found": True, "match_distance": best_dist})


def _add_rule(args: dict) -> list[types.TextContent]:
    with get_db() as db:
        db.execute(
            """
            INSERT INTO vendor_rules
                (vendor_name, category_id, tax_type, split_json,
                 approval_threshold, always_unchecked, notes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(vendor_name) DO UPDATE SET
                category_id        = excluded.category_id,
                tax_type           = excluded.tax_type,
                split_json         = excluded.split_json,
                approval_threshold = excluded.approval_threshold,
                always_unchecked   = excluded.always_unchecked,
                notes              = excluded.notes
            """,
            (
                args["vendor_name"],
                args.get("category_id"),
                args.get("tax_type"),
                args.get("split_json"),
                args.get("approval_threshold"),
                1 if args.get("always_unchecked") else 0,
                args.get("notes"),
            ),
        )
    return _ok({"saved": True, "vendor_name": args["vendor_name"]})


def _list_rules() -> list[types.TextContent]:
    with get_db() as db:
        rows = db.execute(
            """
            SELECT vr.*,
                   COALESCE(SUM(cch.usage_count), 0) AS total_usage
            FROM   vendor_rules vr
            LEFT JOIN contact_category_history cch ON cch.category_id = vr.category_id
            GROUP  BY vr.vendor_name
            ORDER  BY vr.vendor_name
            """
        ).fetchall()
    return _ok([dict(r) for r in rows])


def _delete_rule(vendor_name: str) -> list[types.TextContent]:
    with get_db() as db:
        db.execute("DELETE FROM vendor_rules WHERE vendor_name = ?", (vendor_name,))
        changed = db.execute("SELECT changes()").fetchone()[0]
    return _ok({"deleted": changed > 0, "vendor_name": vendor_name})


def _get_vendor_history(contact_id: str) -> list[types.TextContent]:
    with get_db() as db:
        rows = db.execute(
            """
            SELECT category_id, voucher_type, tax_type, usage_count, last_used_at
            FROM   contact_category_history
            WHERE  contact_id = ?
            ORDER  BY usage_count DESC
            """,
            (contact_id,),
        ).fetchall()
    return _ok([dict(r) for r in rows])


def _update_vendor_history(
    contact_id: str, category_id: str, voucher_type: str, tax_type: str
) -> list[types.TextContent]:
    with get_db() as db:
        db.execute(
            """
            INSERT INTO contact_category_history
                (contact_id, category_id, voucher_type, tax_type, usage_count, last_used_at)
            VALUES (?, ?, ?, ?, 1, datetime('now'))
            ON CONFLICT(contact_id, category_id, voucher_type) DO UPDATE SET
                usage_count  = usage_count + 1,
                last_used_at = datetime('now'),
                tax_type     = excluded.tax_type
            """,
            (contact_id, category_id, voucher_type, tax_type),
        )
        row = db.execute(
            """
            SELECT usage_count FROM contact_category_history
            WHERE contact_id = ? AND category_id = ? AND voucher_type = ?
            """,
            (contact_id, category_id, voucher_type),
        ).fetchone()
    return _ok({"updated": True, "new_count": row["usage_count"] if row else 1})


def _check_duplicate(
    contact_id: str, amount: float, date: str, invoice_number: str | None
) -> list[types.TextContent]:
    try:
        dt = datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        return _err(f"Invalid date format: {date!r} — expected yyyy-MM-dd")

    date_from = (dt - timedelta(days=5)).strftime("%Y-%m-%d")
    date_to   = (dt + timedelta(days=5)).strftime("%Y-%m-%d")
    lo = round(amount - 0.50, 2)
    hi = round(amount + 0.50, 2)

    with get_db() as db:
        # Exact invoice number match first (high confidence)
        if invoice_number:
            row = db.execute(
                """
                SELECT voucher_id FROM processed_invoices
                WHERE invoice_number = ? AND contact_id = ?
                LIMIT 1
                """,
                (invoice_number, contact_id),
            ).fetchone()
            if row:
                return _ok({
                    "is_duplicate": True,
                    "confidence": "high",
                    "matching_voucher_id": row["voucher_id"],
                    "reason": f"Exact invoice number match: {invoice_number!r}",
                })

        # Fuzzy match: same contact + similar amount + nearby date
        row = db.execute(
            """
            SELECT voucher_id, amount, voucher_date FROM processed_invoices
            WHERE  contact_id   = ?
            AND    amount       BETWEEN ? AND ?
            AND    voucher_date BETWEEN ? AND ?
            LIMIT 1
            """,
            (contact_id, lo, hi, date_from, date_to),
        ).fetchone()

        if row:
            return _ok({
                "is_duplicate": True,
                "confidence": "medium",
                "matching_voucher_id": row["voucher_id"],
                "reason": (
                    f"Amount €{row['amount']:.2f} within ±€0.50 of €{amount:.2f} "
                    f"and date {row['voucher_date']} within ±5 days of {date}"
                ),
            })

    return _ok({"is_duplicate": False, "confidence": "high", "matching_voucher_id": None})


def _check_settlement_processed(settlement_id: str) -> list[types.TextContent]:
    with get_db() as db:
        row = db.execute(
            "SELECT processed_at FROM processed_settlements WHERE settlement_id = ?",
            (settlement_id,),
        ).fetchone()
    if row:
        return _ok({"already_processed": True, "processed_at": row["processed_at"]})
    return _ok({"already_processed": False, "processed_at": None})


def _log_processed_settlement(
    settlement_id: str, total_amount: float, voucher_ids: list
) -> list[types.TextContent]:
    with get_db() as db:
        db.execute(
            """
            INSERT OR REPLACE INTO processed_settlements
                (settlement_id, processed_at, voucher_ids_json, total_amount)
            VALUES (?, datetime('now'), ?, ?)
            """,
            (settlement_id, json.dumps(voucher_ids), total_amount),
        )
    return _ok({"logged": True, "settlement_id": settlement_id})


# ═══════════════════════════════════════════════════════════════════════════
# GROUP 3 — SETTLEMENT PROCESSING
# ═══════════════════════════════════════════════════════════════════════════

def _parse_settlement_csv(file_path: str, platform: str) -> list[types.TextContent]:
    p = Path(file_path)
    if not p.exists():
        return _err(f"File not found: {file_path}")
    raw = p.read_text(encoding="utf-8-sig", errors="replace")

    if platform == "amazon":
        return _parse_amazon(raw, p.stem)
    if platform == "lieferando":
        return _parse_lieferando(raw, p.stem)
    return _parse_generic(raw)


def _parse_amazon(raw: str, filename: str) -> list[types.TextContent]:
    dialect = "excel-tab" if "\t" in raw[:500] else "excel"
    try:
        reader = csv.DictReader(io.StringIO(raw), dialect=dialect)
        rows = list(reader)
    except Exception as exc:
        return _err(f"CSV parse failed: {exc}")

    if not rows:
        return _err("No data rows found in Amazon settlement file")

    settlement_id = filename
    total_amount = 0.0
    currency = "EUR"
    period_start = ""
    period_end = ""

    for row in rows:
        if not settlement_id or settlement_id == filename:
            sid = (row.get("settlement-id") or row.get("Settlement ID") or "").strip()
            if sid:
                settlement_id = sid
        if not period_start:
            period_start = (
                row.get("settlement-start-date") or row.get("Start Date") or ""
            ).strip()
        if not period_end:
            period_end = (
                row.get("settlement-end-date") or row.get("End Date") or ""
            ).strip()
        cur = (row.get("currency") or row.get("Currency") or "").strip()
        if cur:
            currency = cur

    # Extract total_amount from deposit-date rows or header
    for row in rows:
        for key in ("total-amount", "Total Amount", "deposit-amount"):
            v = (row.get(key) or "").strip().replace(",", ".")
            if v:
                try:
                    total_amount = float(v)
                    break
                except ValueError:
                    pass

    # Group rows by transaction-type
    groups: dict[str, dict] = {}
    for row in rows:
        ttype = (
            row.get("transaction-type") or row.get("Transaction Type") or "Unknown"
        ).strip()
        try:
            amt = float((row.get("amount") or row.get("Amount") or "0").strip().replace(",", "."))
        except ValueError:
            amt = 0.0
        if ttype not in groups:
            groups[ttype] = {"transaction_type": ttype, "total_amount": 0.0, "row_count": 0}
        groups[ttype]["total_amount"] = round(groups[ttype]["total_amount"] + amt, 2)
        groups[ttype]["row_count"] += 1

    # Attach any matching rules from DB — agent resolves categories for unknowns
    line_groups = []
    with get_db() as db:
        for grp in groups.values():
            r = db.execute(
                "SELECT * FROM transaction_type_rules WHERE transaction_type = ?",
                (grp["transaction_type"],),
            ).fetchone()
            rule = dict(r) if r else None
            line_groups.append({
                **grp,
                "rule_found": rule is not None,
                "suggested_category_id":  rule["category_id"]  if rule else None,
                "suggested_tax_type":     rule["tax_type"]      if rule else None,
                "suggested_voucher_type": rule["voucher_type"]  if rule else None,
                "notes": rule["notes"] if rule else "No rule — use add-transaction-rule to configure",
            })

    return _ok({
        "platform": "amazon",
        "settlement_id": settlement_id,
        "period_start": period_start,
        "period_end": period_end,
        "total_amount": total_amount,
        "currency": currency,
        "line_groups": line_groups,
    })


def _parse_lieferando(raw: str, filename: str) -> list[types.TextContent]:
    # Normalise semicolon-separated to comma
    if raw.count(";") > raw.count(","):
        raw = raw.replace(";", ",")
    try:
        reader = csv.DictReader(io.StringIO(raw))
        rows = [dict(r) for r in reader]
    except Exception as exc:
        return _err(f"CSV parse failed: {exc}")

    settlement_id = re.sub(r"[^\w]", "_", filename)

    def _find_float(row: dict, *keywords: str) -> float:
        for kw in keywords:
            for col, val in row.items():
                if kw.lower() in col.lower():
                    v = str(val).strip().replace(".", "").replace(",", ".")
                    try:
                        return float(v)
                    except ValueError:
                        pass
        return 0.0

    lines: list[dict] = []
    period_start = ""
    period_end = ""

    for row in rows:
        row_text = " ".join(str(v) for v in row.values()).lower()
        amount = _find_float(row, "betrag", "amount", "summe", "gesamt", "wert")

        if "trinkgeld" in row_text or "tip" in row_text:
            line_type = "tip"
        elif any(k in row_text for k in ("provision", "service", "gebühr", "fee", "abwicklung")):
            line_type = "fee"
        elif any(k in row_text for k in ("umsatz", "revenue", "bestellung", "erlös")):
            line_type = "revenue"
        else:
            line_type = "other"

        if amount != 0.0:
            lines.append({
                "type": line_type,
                "amount": amount,
                "sign": "positive" if amount >= 0 else "negative",
                "raw": {k: v for k, v in row.items() if str(v).strip()},
            })

        for col, val in row.items():
            col_l = col.lower()
            val_s = str(val).strip()
            if val_s and ("von" == col_l or "start" in col_l or ("datum" in col_l and "von" in col_l)):
                period_start = period_start or val_s
            if val_s and ("bis" == col_l or "end" in col_l or ("datum" in col_l and "bis" in col_l)):
                period_end = period_end or val_s

    return _ok({
        "platform": "lieferando",
        "settlement_id": settlement_id,
        "period_start": period_start,
        "period_end": period_end,
        "currency": "EUR",
        "lines": lines,
        "raw_row_count": len(rows),
        "note": (
            "Review lines[] and resolve categories using get-transaction-rule "
            "or get-rule before creating vouchers."
        ),
    })


def _parse_generic(raw: str) -> list[types.TextContent]:
    dialect = "excel-tab" if raw.count("\t") > raw.count(",") else "excel"
    try:
        reader = csv.DictReader(io.StringIO(raw), dialect=dialect)
        rows = [dict(r) for r in reader]
    except Exception as exc:
        return _err(f"CSV parse failed: {exc}")
    return _ok({
        "platform": "generic",
        "row_count": len(rows),
        "columns": list(rows[0].keys()) if rows else [],
        "rows": rows[:100],
    })


def _validate_settlement_math(settlement_data: dict) -> list[types.TextContent]:
    stated = settlement_data.get("total_amount")
    if stated is None:
        return _err("settlement_data missing total_amount field")

    platform = settlement_data.get("platform", "")
    if platform == "amazon":
        calculated = round(
            sum(g.get("total_amount", 0.0) for g in settlement_data.get("line_groups", [])), 2
        )
    elif platform == "lieferando":
        calculated = round(
            sum(ln.get("amount", 0.0) for ln in settlement_data.get("lines", [])), 2
        )
    else:
        total = 0.0
        for row in settlement_data.get("rows", []):
            for k, v in row.items():
                if "amount" in k.lower() or "betrag" in k.lower():
                    try:
                        total += float(str(v).replace(",", "."))
                    except ValueError:
                        pass
        calculated = round(total, 2)

    diff = abs(calculated - float(stated))
    return _ok({
        "valid": diff <= 0.01,
        "calculated_total": calculated,
        "stated_total": float(stated),
        "diff": round(diff, 4),
    })


# ═══════════════════════════════════════════════════════════════════════════
# GROUP 4 — TRANSACTION TYPE RULES
# ═══════════════════════════════════════════════════════════════════════════

def _get_transaction_rule(transaction_type: str) -> list[types.TextContent]:
    with get_db() as db:
        row = db.execute(
            "SELECT * FROM transaction_type_rules WHERE transaction_type = ?",
            (transaction_type,),
        ).fetchone()
    if not row:
        return _ok({"found": False})
    return _ok({**dict(row), "found": True})


def _add_transaction_rule(args: dict) -> list[types.TextContent]:
    with get_db() as db:
        db.execute(
            """
            INSERT INTO transaction_type_rules
                (transaction_type, category_id, tax_type, voucher_type, notes)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(transaction_type) DO UPDATE SET
                category_id  = excluded.category_id,
                tax_type     = excluded.tax_type,
                voucher_type = excluded.voucher_type,
                notes        = excluded.notes
            """,
            (
                args["transaction_type"],
                args.get("category_id"),
                args.get("tax_type"),
                args.get("voucher_type"),
                args.get("notes"),
            ),
        )
    return _ok({"saved": True, "transaction_type": args["transaction_type"]})


# ═══════════════════════════════════════════════════════════════════════════
# GROUP 5 — BUSINESS CONFIGURATION
# ═══════════════════════════════════════════════════════════════════════════

def _get_business_config() -> list[types.TextContent]:
    with get_db() as db:
        row = db.execute("SELECT * FROM business_config WHERE id = 1").fetchone()
    if not row:
        return _ok({
            "business_type": None,
            "company_name": None,
            "vat_id": None,
            "approval_threshold": 5000.0,
            "currency": "EUR",
            "setup_complete": False,
        })
    return _ok(dict(row))


def _set_business_config(args: dict) -> list[types.TextContent]:
    # Fetch company name and VAT ID from Lexware profile
    company_name = None
    vat_id = None
    profile_error = None

    status, profile = _lexware_get("/v1/profile")
    if status == 200 and isinstance(profile, dict):
        company_name = (
            profile.get("companyName")
            or (profile.get("company") or {}).get("name")
            or None
        )
        vat_id = (
            profile.get("vatRegistrationId")
            or (profile.get("company") or {}).get("vatRegistrationId")
            or None
        )
    else:
        profile_error = f"Profile fetch returned {status}: {profile}"
        log.warning("set-business-config: %s", profile_error)

    approval_threshold = float(args.get("approval_threshold") or 5000.0)

    with get_db() as db:
        db.execute(
            """
            INSERT INTO business_config
                (id, business_type, company_name, vat_id,
                 approval_threshold, setup_complete, updated_at)
            VALUES (1, ?, ?, ?, ?, 1, datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
                business_type     = excluded.business_type,
                company_name      = COALESCE(excluded.company_name, business_config.company_name),
                vat_id            = COALESCE(excluded.vat_id, business_config.vat_id),
                approval_threshold = excluded.approval_threshold,
                setup_complete    = 1,
                updated_at        = datetime('now')
            """,
            (args["business_type"], company_name, vat_id, approval_threshold),
        )
        row = db.execute("SELECT * FROM business_config WHERE id = 1").fetchone()

    result = dict(row)
    if profile_error:
        result["profile_warning"] = profile_error
    return _ok({"saved": True, "config": result})


async def _run_initial_setup() -> list[types.TextContent]:
    steps: list[str] = []
    summary: dict[str, Any] = {}

    # Step 1: Init DB
    try:
        _init_rules_db()
        steps.append("DB tables created")
    except Exception as exc:
        return _err(f"DB init failed: {exc}")

    # Step 2: Fetch profile
    company_name = None
    vat_id = None
    status, profile = _lexware_get("/v1/profile")
    if status == 200 and isinstance(profile, dict):
        company_name = (
            profile.get("companyName")
            or (profile.get("company") or {}).get("name")
            or None
        )
        vat_id = (
            profile.get("vatRegistrationId")
            or (profile.get("company") or {}).get("vatRegistrationId")
            or None
        )
        steps.append(f"Profile fetched: {company_name or 'unknown'}")
        summary["company_name"] = company_name
        summary["vat_id"] = vat_id
    else:
        steps.append(f"Profile fetch failed ({status}) — set LEXWARE_API_KEY env var")
        summary["company_name"] = None
        summary["vat_id"] = None

    # Step 3: Store in business_config
    with get_db() as db:
        db.execute(
            """
            INSERT INTO business_config (id, company_name, vat_id, updated_at)
            VALUES (1, ?, ?, datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
                company_name = COALESCE(excluded.company_name, business_config.company_name),
                vat_id       = COALESCE(excluded.vat_id, business_config.vat_id),
                updated_at   = datetime('now')
            """,
            (company_name, vat_id),
        )

    # Step 4: Try contact sync
    contacts_synced = 0
    try:
        import contacts_sync as cs
        if hasattr(cs, "sync_contacts"):
            result = cs.sync_contacts()
            contacts_synced = result if isinstance(result, int) else 0
            steps.append(f"Contacts synced: {contacts_synced}")
        else:
            steps.append("contacts_sync module found but no sync_contacts() function")
    except ImportError:
        steps.append("contacts_sync module not available — run manually if needed")
    summary["contacts_synced"] = contacts_synced

    # Step 5: Try categories sync
    categories_synced = 0
    try:
        import categories_sync as cat
        if hasattr(cat, "sync_categories"):
            result = cat.sync_categories()
            categories_synced = result if isinstance(result, int) else 0
            steps.append(f"Categories synced: {categories_synced}")
        else:
            steps.append("categories_sync module found but no sync_categories() function")
    except ImportError:
        steps.append("categories_sync module not available — run manually if needed")
    summary["categories_synced"] = categories_synced

    summary["steps"] = steps
    summary["message"] = (
        "Setup complete. Tell me about your business type to get started. "
        "Example: 'I run a consulting business' or 'We operate a restaurant.'"
    )

    return _ok(summary)


# ═══════════════════════════════════════════════════════════════════════════
# GROUP 6 — PIPELINE HELPERS
# ═══════════════════════════════════════════════════════════════════════════

def _strip_fences(raw: str) -> str:
    cleaned = re.sub(r"^```(?:json)?\s*", "", raw.strip(), flags=re.IGNORECASE)
    return re.sub(r"\s*```$", "", cleaned.strip())


def _safe_float(v: Any) -> Optional[float]:
    if v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _spaltenmethode_tax(gross: float, rate: float) -> float:
    if rate <= 0:
        return 0.0
    return round(gross - gross / (1 + rate / 100), 2)


def _norm_vat(s: str) -> str:
    return re.sub(r"\s", "", s).upper() if s else ""


def _load_vendor_rules() -> str:
    p = _VENDOR_RULES_PATH
    if p.exists():
        text = p.read_text(encoding="utf-8").strip()
        if text:
            return (
                "\n\n═══ BUSINESS-SPECIFIC VENDOR RULES "
                "(highest priority — override all general rules above) ═══\n"
                + text
            )
    return ""


def _sync_contacts() -> int:
    """Full delete + re-insert of all Lexware contacts into local DB. Returns count."""
    import json as _json
    contacts = _lx_get_all_pages("/v1/contacts", size=250)
    now = datetime.utcnow().isoformat()
    with get_db() as db:
        # Ensure iban column exists
        cols = [r[1] for r in db.execute("PRAGMA table_info(contacts)").fetchall()]
        if cols and "iban" not in cols:
            db.execute("ALTER TABLE contacts ADD COLUMN iban TEXT")
        db.execute("DELETE FROM contacts")
        for c in contacts:
            company = c.get("company") or {}
            person  = c.get("person")  or {}
            roles   = c.get("roles")   or {}
            billing = (c.get("addresses", {}).get("billing") or [{}])[0]
            emails  = c.get("emailAddresses", {})
            phones  = c.get("phoneNumbers",   {})

            name = company.get("name") or (
                f"{person.get('firstName','')} {person.get('lastName','')}".strip()
            ) or "Unknown"

            email = (
                (emails.get("business") or [None])[0] or
                (emails.get("office")   or [None])[0] or
                (emails.get("private")  or [None])[0]
            )
            phone = (
                (phones.get("business") or [None])[0] or
                (phones.get("office")   or [None])[0] or
                (phones.get("mobile")   or [None])[0]
            )

            # Extract IBAN from bankAccounts in raw_json
            iban = None
            bank_accounts = c.get("bankAccounts", [])
            if bank_accounts:
                iban = (bank_accounts[0].get("bankAccountNumber") or "").replace(" ", "").upper() or None

            db.execute(
                """
                INSERT OR REPLACE INTO contacts
                    (id, name, vat_id, tax_number,
                     street, zip, city, country_code,
                     email, phone, iban,
                     role_customer, role_vendor,
                     version, last_synced_at, raw_json)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    c["id"], name,
                    company.get("vatRegistrationId"),
                    company.get("taxNumber"),
                    billing.get("street"), billing.get("zip"),
                    billing.get("city"), billing.get("countryCode", "DE"),
                    email, phone, iban,
                    1 if "customer" in roles else 0,
                    1 if "vendor"   in roles else 0,
                    c.get("version", 0), now,
                    _json.dumps(c, ensure_ascii=False),
                ),
            )
    log.info("Synced %d contacts", len(contacts))
    return len(contacts)


def _sync_categories() -> int:
    """Full delete + re-insert of all Lexware posting categories. Returns count."""
    _lx_sleep()
    data = _lx_session().get(f"{_LEXWARE_API_BASE}/v1/posting-categories")
    data.raise_for_status()
    cats = data.json() if isinstance(data.json(), list) else data.json().get("content", [])
    now = datetime.utcnow().isoformat()
    with get_db() as db:
        db.execute("DELETE FROM posting_categories")
        for cat in cats:
            db.execute(
                """
                INSERT INTO posting_categories
                    (id, name, type, split_allowed, group_name, contact_required, last_synced_at)
                VALUES (?,?,?,?,?,?,?)
                """,
                (
                    cat["id"], cat["name"], cat["type"],
                    1 if cat.get("splitAllowed")    else 0,
                    cat.get("groupName"),
                    1 if cat.get("contactRequired") else 0,
                    now,
                ),
            )
    log.info("Synced %d categories", len(cats))
    return len(cats)


def _load_outgo_categories() -> list:
    with get_db() as db:
        rows = db.execute(
            "SELECT id, name, group_name, split_allowed FROM posting_categories "
            "WHERE type = 'outgo' ORDER BY group_name, name"
        ).fetchall()
    return [dict(r) for r in rows]


def _format_categories(cats: list) -> str:
    return "\n".join(
        f"{c.get('group_name') or 'Sonstige'} > {c['name']} = {c['id']}"
        for c in cats
    )


def extract_and_classify(
    pdf_path: Path,
    cached_prompt: Optional[str] = None,
    cached_cats:   Optional[list] = None,
) -> tuple:
    """
    Send full PDF binary to Claude API in one combined call.
    Extracts all invoice fields AND selects best posting category.
    Returns (InvoiceData, CategoryResult, tokens_used).
    """
    pdf_b64 = base64.standard_b64encode(pdf_path.read_bytes()).decode("utf-8")

    if cached_prompt is not None and cached_cats is not None:
        prompt = cached_prompt
        cats   = cached_cats
    else:
        cats   = _load_outgo_categories()
        prompt = _PROMPT_TEMPLATE.format(
            own_vat        = _OWN_VAT or "our company VAT",
            categories     = _format_categories(cats),
            category_rules = _CATEGORY_RULES.format(zu_pruefen_uuid=ZU_PRUEFEN_OUTGO_ID),
            vendor_rules   = _load_vendor_rules(),
        )

    # Build messages with prompt caching on static parts
    response = _claude_call(
        model      = _ANTHROPIC_MODEL,
        max_tokens = 1400,
        system     = [
            {
                "type": "text",
                "text": _SYSTEM,
                "cache_control": {"type": "ephemeral"},
            }
        ],
        messages   = [{
            "role":    "user",
            "content": [
                {
                    "type":   "text",
                    "text":   prompt,
                    "cache_control": {"type": "ephemeral"},
                },
                {
                    "type":   "document",
                    "source": {
                        "type":       "base64",
                        "media_type": "application/pdf",
                        "data":       pdf_b64,
                    },
                },
            ],
        }],
        betas=["prompt-caching-2024-07-31"],
    )

    tokens  = response.usage.input_tokens + response.usage.output_tokens
    cleaned = _strip_fences(response.content[0].text)

    try:
        data = json.loads(cleaned)
        if isinstance(data, list):
            data = data[0] if data else {}
    except json.JSONDecodeError:
        log.error("Claude returned invalid JSON: %s", cleaned[:200])
        return (
            InvoiceData(
                vendor_name=None, iban=None, vat_id=None, tax_number=None,
                invoice_number=None, invoice_date=None, due_date=None,
                total_gross=None, total_tax=None,
            ),
            CategoryResult(
                category_id=ZU_PRUEFEN_OUTGO_ID,
                category_name="Zu prüfen",
                group_name="Zu prüfen",
                method="fallback",
            ),
            tokens,
        )

    # Parse tax_items
    tax_items = []
    for item in (data.get("tax_items") or []):
        if not isinstance(item, dict):
            continue
        try:
            tax_items.append(TaxItem(
                rate  = float(item.get("rate",  0)),
                net   = float(item.get("net",   0)),
                tax   = float(item.get("tax",   0)),
                gross = float(item.get("gross", 0)),
            ))
        except (TypeError, ValueError):
            pass

    # Synthesize from totals if none extracted
    if not tax_items and data.get("total_gross"):
        gross = _safe_float(data.get("total_gross")) or 0
        tax   = _safe_float(data.get("total_tax"))   or 0
        net   = round(gross - tax, 2)
        rate  = round((tax / net) * 100, 0) if net > 0 else 0.0
        tax_items.append(TaxItem(rate=rate, net=net, tax=tax, gross=gross))

    inv = InvoiceData(
        vendor_name         = data.get("vendor_name"),
        iban                = data.get("iban"),
        vat_id              = data.get("vat_id"),
        tax_number          = data.get("tax_number"),
        invoice_number      = data.get("invoice_number"),
        invoice_date        = data.get("invoice_date"),
        due_date            = data.get("due_date"),
        total_gross         = _safe_float(data.get("total_gross")),
        total_tax           = _safe_float(data.get("total_tax")),
        tax_items           = tax_items,
        tax_type            = data.get("tax_type", "gross"),
        category_suggestion = data.get("category_suggestion"),
    )

    # Validate returned category UUID
    raw_uuid  = (data.get("category_id") or "").strip().strip('"')
    valid_ids = {c["id"] for c in cats}
    valid_ids.add(ZU_PRUEFEN_OUTGO_ID)

    if raw_uuid in valid_ids:
        match = next((c for c in cats if c["id"] == raw_uuid), None)
        cat = CategoryResult(
            category_id   = raw_uuid,
            category_name = match["name"]                      if match else "Zu prüfen",
            group_name    = (match.get("group_name") or "Zu prüfen") if match else "Zu prüfen",
            method        = "claude",
        )
    else:
        log.warning("Claude returned unknown category UUID %r — falling back", raw_uuid)
        cat = CategoryResult(
            category_id=ZU_PRUEFEN_OUTGO_ID,
            category_name="Zu prüfen",
            group_name="Zu prüfen",
            method="fallback",
        )

    log.info(
        "vendor=%r invoice=%r date=%s gross=%s cat=%s>%s tokens=%d",
        inv.vendor_name, inv.invoice_number, inv.invoice_date,
        inv.total_gross, cat.group_name, cat.category_name, tokens,
    )
    return inv, cat, tokens


def lookup_contact(inv: InvoiceData) -> Optional[str]:
    """
    Look up vendor contact in local DB only. No API calls. No creation.
    Priority: VAT ID exact → IBAN exact → fuzzy company name.
    Returns Lexware contact UUID or None.
    """
    inv_vat  = _norm_vat(inv.vat_id or "")
    inv_iban = re.sub(r"\s", "", inv.iban or "").upper()
    inv_name = _norm_name(inv.vendor_name or "")

    # Exclude own identifiers
    if inv_vat  and inv_vat  == _OWN_VAT:             inv_vat  = ""
    if inv_iban and inv_iban in _OWN_IBANS:            inv_iban = ""

    with get_db() as db:
        # Priority 1 — VAT ID exact
        if inv_vat:
            row = db.execute(
                "SELECT id FROM contacts WHERE UPPER(REPLACE(vat_id,' ','')) = ?",
                (inv_vat,),
            ).fetchone()
            if row:
                return row["id"]

        # Priority 2 — IBAN exact
        if inv_iban:
            row = db.execute(
                "SELECT id FROM contacts WHERE UPPER(REPLACE(iban,' ','')) = ?",
                (inv_iban,),
            ).fetchone()
            if row:
                return row["id"]

        # Priority 3 — Fuzzy company name
        if inv_name:
            rows = db.execute(
                "SELECT id, name FROM contacts WHERE role_vendor = 1"
            ).fetchall()
            best_id, best_score = None, 0
            for row in rows:
                n = _norm_name(row["name"] or "")
                if not n:
                    continue
                dist = _edit_distance(inv_name, n)
                if dist == 0:
                    score = 80
                elif dist <= 2:
                    score = 60
                elif dist <= 5 and len(inv_name) > 8:
                    inv_tok = set(inv_name.split())
                    c_tok   = set(n.split())
                    common  = inv_tok & c_tok
                    score   = 40 if (
                        len(common) >= 2
                        and len(common) / max(len(inv_tok), 1) >= 0.6
                    ) else 0
                else:
                    score = 0
                if score > best_score:
                    best_score = score
                    best_id    = row["id"]
            if best_id and best_score >= 60:
                return best_id

    return None


def math_check(inv: InvoiceData) -> tuple:
    """Verify tax_items sum to totals within ±€0.05. Returns (passed, reason)."""
    if not inv.tax_items:
        return False, "no tax items extracted"
    calc_gross = round(sum(i.gross for i in inv.tax_items), 2)
    calc_tax   = round(sum(i.tax   for i in inv.tax_items), 2)
    if inv.total_gross is not None:
        diff = abs(calc_gross - inv.total_gross)
        if diff > 0.05:
            return False, (
                f"gross mismatch: items sum to €{calc_gross:.2f} "
                f"but invoice total is €{inv.total_gross:.2f} (diff €{diff:.2f})"
            )
    if inv.total_tax is not None and inv.total_tax > 0:
        diff = abs(calc_tax - inv.total_tax)
        if diff > 0.05:
            return False, (
                f"tax mismatch: items sum to €{calc_tax:.2f} "
                f"but invoice tax is €{inv.total_tax:.2f} (diff €{diff:.2f})"
            )
    return True, ""


def build_update_payload(
    inv:            InvoiceData,
    contact_id:     str,
    category_id:    str,
    category_name:  str,
    math_ok:        bool,
    math_reason:    str,
    is_credit_note: bool,
) -> dict:
    """
    Assemble PUT payload for unchecked → open voucher update.
    Enforces: §13b taxAmount=0, Zu prüfen rate=0, taxType always gross,
    Spaltenmethode, credit note flip, remark injection.
    """
    remark_parts = []
    if not math_ok:
        remark_parts.append(f"Bitte prüfen: {math_reason}")
    if category_id == ZU_PRUEFEN_OUTGO_ID:
        remark_parts.append("Kategorie unbekannt — bitte manuell zuweisen")
    if is_credit_note:
        remark_parts.append("Gutschrift — bitte Belegtyp manuell auf Gutschrift/Storno ändern")

    _is_13b       = "13b" in category_name.lower()
    _is_zu_pruefen = category_id == ZU_PRUEFEN_OUTGO_ID

    items: list         = []
    total_tax_calc: float = 0.0

    for item in inv.tax_items:
        amount = (
            inv.total_gross
            if len(inv.tax_items) == 1 and inv.total_gross
            else item.gross
        )
        amount  = round(amount, 2)
        raw_rate = int(item.rate) if item.rate == int(item.rate) else item.rate

        if _is_13b:
            # §13b: category UUID handles reverse charge; taxAmount must be 0
            rate    = 19
            tax_amt = 0.0
        elif _is_zu_pruefen:
            # Zu prüfen only accepts rate=0
            rate    = 0
            tax_amt = 0.0
        else:
            rate    = raw_rate
            tax_amt = (
                _spaltenmethode_tax(amount, rate)
                if inv.tax_type == "gross"
                else round(item.tax, 2)
            )

        total_tax_calc += tax_amt
        items.append({
            "amount":         amount,
            "taxAmount":      round(tax_amt, 2),
            "taxRatePercent": rate,
            "categoryId":     category_id,
        })

    # Always force taxType="gross" — API rejects vatfree+rate=0 on PUT
    payload: dict = {
        "type":                 "purchaseinvoice",
        "voucherStatus":        "open",
        "taxType":              "gross",
        "totalGrossAmount":     inv.total_gross,
        "totalTaxAmount":       round(total_tax_calc, 2),
        "voucherItems":         items,
        "contactId":            contact_id,
        "useCollectiveContact": False,
    }
    if inv.invoice_number: payload["voucherNumber"] = inv.invoice_number
    if inv.invoice_date:   payload["voucherDate"]   = inv.invoice_date
    if inv.due_date:       payload["dueDate"]        = inv.due_date
    if remark_parts:       payload["remark"]         = " | ".join(remark_parts)

    return payload


def _move_pdf(src: Path, dest_dir: Path) -> None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / src.name
    if dest.exists():
        dest.unlink()
    shutil.move(str(src), str(dest))


async def _process_unchecked_vouchers(
    dry_run: bool = False,
    limit: Optional[int] = None,
) -> list[types.TextContent]:
    """Full pipeline: sync → fetch unchecked → download PDFs → Claude → PUT."""
    log.info("process-unchecked-vouchers starting (dry_run=%s, limit=%s)", dry_run, limit)

    # Step 1: sync fresh data
    try:
        n_contacts = _sync_contacts()
        n_cats     = _sync_categories()
        log.info("Synced %d contacts, %d categories", n_contacts, n_cats)
    except Exception as e:
        return _err(f"Sync failed: {e}")

    # Step 2: fetch all unchecked vouchers
    try:
        vouchers = _lx_get_all_pages(
            "/v1/voucherlist",
            {"voucherType": "any", "voucherStatus": "unchecked"},
        )
    except Exception as e:
        return _err(f"Failed to fetch unchecked vouchers: {e}")

    if limit:
        vouchers = vouchers[:limit]

    log.info("Found %d unchecked voucher(s)", len(vouchers))

    # Step 3: build batch prompt once
    batch_cats    = _load_outgo_categories()
    batch_prompt  = _PROMPT_TEMPLATE.format(
        own_vat        = _OWN_VAT or "our company VAT",
        categories     = _format_categories(batch_cats),
        category_rules = _CATEGORY_RULES.format(zu_pruefen_uuid=ZU_PRUEFEN_OUTGO_ID),
        vendor_rules   = _load_vendor_rules(),
    )

    _PDF_INBOX.mkdir(parents=True, exist_ok=True)

    summary = {"processed": 0, "skipped": 0, "failed": 0, "total_tokens": 0, "results": []}

    for v in vouchers:
        vid = v.get("id", "unknown")
        result: dict = {
            "voucher_id":  vid,
            "vendor":      v.get("contactName"),
            "status":      "failed",
            "error":       None,
            "tokens":      0,
            "category":    None,
        }

        # Get full detail + file IDs
        try:
            detail   = _lx_get(f"/v1/vouchers/{vid}")
            file_ids = detail.get("files", [])
            version  = detail.get("version")
        except Exception as e:
            result["error"] = f"GET voucher failed: {e}"
            summary["failed"] += 1
            summary["results"].append(result)
            continue

        if not file_ids:
            result["status"] = "skipped"
            result["error"]  = "no PDF attached"
            summary["skipped"] += 1
            summary["results"].append(result)
            continue

        # Download PDF
        pdf_path = _PDF_INBOX / f"{vid}.pdf"
        try:
            pdf_bytes = _lx_get_bytes(f"/v1/files/{file_ids[0]}")
            pdf_path.write_bytes(pdf_bytes)
        except Exception as e:
            result["error"] = f"PDF download failed: {e}"
            summary["failed"] += 1
            summary["results"].append(result)
            continue

        # Extract + classify
        try:
            inv, cat, tokens = extract_and_classify(
                pdf_path,
                cached_prompt=batch_prompt,
                cached_cats=batch_cats,
            )
            result["tokens"]   = tokens
            result["category"] = f"{cat.group_name} > {cat.category_name}"
            summary["total_tokens"] += tokens
        except Exception as e:
            result["error"] = f"Claude extraction failed: {e}"
            _move_pdf(pdf_path, _PDF_FAILED)
            summary["failed"] += 1
            summary["results"].append(result)
            continue

        # Contact lookup
        contact_id = lookup_contact(inv)
        if not contact_id:
            result["status"] = "skipped"
            result["error"]  = f"No contact found for vendor {inv.vendor_name!r}"
            _move_pdf(pdf_path, _PDF_FAILED)
            summary["skipped"] += 1
            summary["results"].append(result)
            continue

        # Tax type guard
        if inv.tax_type and inv.tax_type not in _VALID_TAX_TYPES:
            log.info("Forcing taxType gross (was %r)", inv.tax_type)
            inv.tax_type = "gross"

        # Credit note detection
        is_credit_note = bool(inv.total_gross is not None and inv.total_gross < 0)
        if is_credit_note:
            inv.total_gross = abs(inv.total_gross)
            inv.total_tax   = abs(inv.total_tax) if inv.total_tax is not None else 0.0
            for item in inv.tax_items:
                item.gross = abs(item.gross)
                item.net   = abs(item.net)
                item.tax   = abs(item.tax)

        # Math check
        math_ok, math_reason = math_check(inv)
        if not math_ok:
            log.warning("Math check failed for %s: %s", vid, math_reason)

        # No invoice number — skip
        if not inv.invoice_number:
            result["status"] = "skipped"
            result["error"]  = "no invoice number extracted"
            _move_pdf(pdf_path, _PDF_FAILED)
            summary["skipped"] += 1
            summary["results"].append(result)
            continue

        # Build payload
        try:
            payload = build_update_payload(
                inv=inv, contact_id=contact_id,
                category_id=cat.category_id, category_name=cat.category_name,
                math_ok=math_ok, math_reason=math_reason,
                is_credit_note=is_credit_note,
            )
        except Exception as e:
            result["error"] = f"Payload build failed: {e}"
            _move_pdf(pdf_path, _PDF_FAILED)
            summary["failed"] += 1
            summary["results"].append(result)
            continue

        if dry_run:
            result["status"] = "dry_run"
            result["payload"] = payload
            _move_pdf(pdf_path, _PDF_PROCESSED)
            summary["processed"] += 1
            summary["results"].append(result)
            continue

        # PUT to Lexware with file preservation + optimistic locking
        payload["version"] = version
        payload["files"]   = file_ids  # preserve existing attachments

        try:
            _lx_put(f"/v1/vouchers/{vid}", payload)
            result["status"] = "processed"
            _move_pdf(pdf_path, _PDF_PROCESSED)
            summary["processed"] += 1
            log.info("Voucher %s → open  cat=%s>%s", vid, cat.group_name, cat.category_name)
        except requests.HTTPError as e:
            if e.response is not None and e.response.status_code == 403:
                result["status"] = "skipped"
                result["error"]  = "locked (403) — linked to bank transaction"
                _move_pdf(pdf_path, _PDF_PROCESSED)
                summary["skipped"] += 1
            else:
                body = (e.response.text if e.response is not None else "")[:300]
                result["error"] = f"PUT failed {e.response.status_code if e.response else '?'}: {body}"
                _move_pdf(pdf_path, _PDF_FAILED)
                summary["failed"] += 1
        except Exception as e:
            result["error"] = f"PUT failed: {e}"
            _move_pdf(pdf_path, _PDF_FAILED)
            summary["failed"] += 1

        summary["results"].append(result)

    log.info(
        "Batch done — processed=%d skipped=%d failed=%d tokens=%d",
        summary["processed"], summary["skipped"],
        summary["failed"], summary["total_tokens"],
    )
    return _ok(summary)


async def _calibrate(
    vendor_filter: Optional[str] = None,
    limit: Optional[int] = None,
    statuses: Optional[list] = None,
) -> list[types.TextContent]:
    """Read-only audit: compare Claude's category vs current Lexware category."""
    if statuses is None:
        statuses = ["unchecked", "open", "overdue"]

    log.info("calibrate starting vendor_filter=%r statuses=%s", vendor_filter, statuses)

    with get_db() as db:
        cat_rows = db.execute(
            "SELECT id, group_name, name FROM posting_categories"
        ).fetchall()
    cat_map = {r["id"]: f"{r['group_name']} > {r['name']}" for r in cat_rows}

    # Fetch vouchers across requested statuses (deduplicated)
    vouchers, seen_ids = [], set()
    for status in statuses:
        try:
            batch = _lx_get_all_pages(
                "/v1/voucherlist",
                {"voucherType": "any", "voucherStatus": status},
            )
            for v in batch:
                if v["id"] not in seen_ids:
                    seen_ids.add(v["id"])
                    vouchers.append(v)
        except Exception as e:
            log.warning("Failed to fetch %s vouchers: %s", status, e)

    if vendor_filter:
        needle = vendor_filter.lower().replace(" ", "")
        vouchers = [
            v for v in vouchers
            if needle in (v.get("contactName") or "").lower().replace(" ", "")
        ]

    if limit:
        vouchers = vouchers[:limit]

    _PDF_CALIB.mkdir(parents=True, exist_ok=True)
    batch_cats   = _load_outgo_categories()
    batch_prompt = _PROMPT_TEMPLATE.format(
        own_vat        = _OWN_VAT or "our company VAT",
        categories     = _format_categories(batch_cats),
        category_rules = _CATEGORY_RULES.format(zu_pruefen_uuid=ZU_PRUEFEN_OUTGO_ID),
        vendor_rules   = _load_vendor_rules(),
    )

    results = []
    total = len(vouchers)

    for i, v in enumerate(vouchers, 1):
        vid          = v["id"]
        contact_name = v.get("contactName") or "Unknown"
        inv_no       = v.get("voucherNumber") or "—"
        log.info("[%d/%d] %s | %s", i, total, contact_name, inv_no)

        # Fetch full detail for current category
        try:
            detail = _lx_get(f"/v1/vouchers/{vid}")
        except Exception as e:
            log.warning("GET detail failed for %s: %s", vid, e)
            continue

        items         = detail.get("voucherItems", [])
        lexware_cat_id = items[0].get("categoryId") if items else None
        lexware_cat    = cat_map.get(lexware_cat_id, lexware_cat_id or "— (no category)")

        # Download PDF (use cache)
        file_ids = detail.get("files", [])
        if not file_ids:
            log.info("  [skip] no PDF attached")
            continue

        pdf_path = _PDF_CALIB / f"{vid}.pdf"
        if not pdf_path.exists():
            try:
                pdf_path.write_bytes(_lx_get_bytes(f"/v1/files/{file_ids[0]}"))
            except Exception as e:
                log.warning("  PDF download failed: %s", e)
                continue

        # Re-classify
        try:
            inv, claude_cat, tokens = extract_and_classify(
                pdf_path, cached_prompt=batch_prompt, cached_cats=batch_cats
            )
        except Exception as e:
            log.warning("  Claude failed: %s", e)
            continue

        match = (claude_cat.category_id == lexware_cat_id)
        results.append({
            "voucher_id":      vid,
            "contact_name":    contact_name,
            "inv_no":          inv_no,
            "voucher_date":    (v.get("voucherDate") or "")[:10],
            "total_amount":    v.get("totalAmount"),
            "lexware_cat":     lexware_cat,
            "claude_cat":      f"{claude_cat.group_name} > {claude_cat.category_name}",
            "match":           match,
            "tokens":          tokens,
        })

    mismatches = [r for r in results if not r["match"]]
    matches    = [r for r in results if r["match"]]

    # Build draft vendor_rules entries for mismatches
    from collections import defaultdict
    by_vendor: dict = defaultdict(list)
    for r in mismatches:
        by_vendor[r["contact_name"]].append(r)

    draft_lines = [
        f"# DRAFT calibration — {datetime.utcnow().date().isoformat()}",
        "# Review each entry. DELETE if Claude is correct. KEEP+EDIT if Lexware is correct.",
        "",
    ]
    for vendor, rows in sorted(by_vendor.items(), key=lambda x: -len(x[1])):
        pair_counts: dict = defaultdict(int)
        for r in rows:
            pair_counts[(r["lexware_cat"], r["claude_cat"])] += 1
        most_common = max(pair_counts, key=lambda k: pair_counts[k])
        draft_lines += [
            f"# ── {vendor} ({len(rows)} invoice(s)) ────────────────────",
            f"# Lexware: {most_common[0]}",
            f"# Claude:  {most_common[1]}",
            f"# {vendor}: [describe what you buy from them]",
            f"#   → Always classify as {most_common[0].split(' > ')[-1]}",
            "",
        ]

    return _ok({
        "total_audited": len(results),
        "matches":       len(matches),
        "mismatches":    len(mismatches),
        "skipped":       total - len(results),
        "mismatch_details": mismatches,
        "draft_vendor_rules": "\n".join(draft_lines),
    })


# ═══════════════════════════════════════════════════════════════════════════
# ENTRY POINT
# ═══════════════════════════════════════════════════════════════════════════

async def _main() -> None:
    _init_rules_db()
    log.info("lexware-tools MCP server starting — 22 tools registered")
    async with stdio_server() as (read_stream, write_stream):
        await server.run(
            read_stream,
            write_stream,
            server.create_initialization_options(),
        )


if __name__ == "__main__":
    asyncio.run(_main())
