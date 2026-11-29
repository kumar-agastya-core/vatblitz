"""
tax_detector.py
───────────────
German tax type detection from invoice text and vendor VAT ID.

Implements the priority rules from CLAUDE.md §8 and §9:
  §19 vatfree → §13b construction → §13b external service → EU intra-community
  → default gross

Usage:
    from tax_detector import detect_tax_type, extract_vat_id, extract_invoice_number
    result = detect_tax_type(text, supplier_vat_id="LU12345678")
    # {"tax_type": "intraCommunitySupply", "confidence": "high", "reason": "..."}
"""

import re

# ── EU member state VAT ID prefixes (non-DE only) ─────────────────────────────
# GB is excluded — post-Brexit (since Jan 2021) it is thirdPartyCountry
EU_COUNTRY_CODES = {
    "AT", "BE", "BG", "CY", "CZ", "DK", "EE", "FI", "FR", "GR",
    "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL",
    "PT", "RO", "SE", "SI", "SK",
}

# ── Keyword sets ──────────────────────────────────────────────────────────────
CONSTRUCTION_KEYWORDS = [
    "Bauleistung", "Bauarbeiten", "Gerüst", "Gerüstbau",
    "Erdarbeiten", "Abbruch", "Tiefbau", "Hochbau",
]

EXTERNAL_SERVICE_KEYWORDS = [
    "Fremdleistung", "Subunternehmer", "Werkleistung",
]

VAT_FREE_KEYWORDS = [
    "§19 UStG", "§ 19 UStG", "Kleinunternehmer",
    "steuerfreie Leistung", "steuerfrei gemäß",
]

CONSTRUCTION_13B_KEYWORDS = [
    "§13b", "§ 13b", "13b UStG", "Steuerschuldnerschaft",
]

# ── Compiled patterns ─────────────────────────────────────────────────────────
_CONSTRUCTION_RE = re.compile(
    "|".join(re.escape(kw) for kw in CONSTRUCTION_KEYWORDS),
    re.IGNORECASE,
)
_EXT_SERVICE_RE = re.compile(
    "|".join(re.escape(kw) for kw in EXTERNAL_SERVICE_KEYWORDS),
    re.IGNORECASE,
)
_VAT_FREE_RE = re.compile(
    "|".join(re.escape(kw) for kw in VAT_FREE_KEYWORDS),
    re.IGNORECASE,
)
_13B_RE = re.compile(
    "|".join(re.escape(kw) for kw in CONSTRUCTION_13B_KEYWORDS),
    re.IGNORECASE,
)

# VAT ID regexes
_DE_VAT_RE = re.compile(r"\bDE\d{9}\b", re.IGNORECASE)
_EU_VAT_RE = re.compile(r"\b([A-Z]{2})\d{5,12}\b", re.IGNORECASE)

# Invoice number patterns
_INVOICE_NUMBER_PATTERNS = [
    # Explicit label: "Rechnungsnummer: RE-2024-001" or "Rechnungs-Nr.: 12345"
    re.compile(r"(?:Rechnungsnummer|Rechnungs-?Nr\.?|Invoice\s*No\.?|Invoice\s*Number)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-_/\.]{3,30})", re.IGNORECASE),
    # RE-YYYY-NNN
    re.compile(r"\b(RE[-/]\d{4}[-/]\d{1,6})\b", re.IGNORECASE),
    # INV-NNNN
    re.compile(r"\b(INV[-/]\d{4,10})\b", re.IGNORECASE),
    # YYYY/NNN or YYYY-NNN
    re.compile(r"\b(\d{4}[-/]\d{3,6})\b"),
    # Pure numeric: 8-12 digits (last resort)
    re.compile(r"\bNr\.?\s*[:\-]?\s*(\d{5,12})\b", re.IGNORECASE),
]


def detect_tax_type(
    text: str,
    supplier_vat_id: str | None = None,
) -> dict:
    """
    Detect the correct German tax type from invoice text and optional VAT ID.

    Priority order (first match wins):
      1. §19 UStG / Kleinunternehmer keyword → vatfree (high)
      2. §13b keyword + construction keyword → constructionService13b (high)
      3. §13b keyword + external service keyword → externalService13b (high)
      4. §13b keyword alone → constructionService13b (medium, most common)
      5. Supplier VAT ID with non-DE EU prefix → intraCommunitySupply (high)
      6. Supplier VAT ID starts with DE or no VAT ID → gross (high)
      7. Default → gross (low)

    Args:
        text: Invoice text (e.g. from extract_pdf_text).
        supplier_vat_id: Supplier VAT ID string, e.g. "DE123456789" or "LU12345678".

    Returns:
        dict with keys: tax_type (str), confidence ("high"|"medium"|"low"), reason (str)
    """
    vat = re.sub(r"\s", "", supplier_vat_id or "").upper()
    prefix = vat[:2] if len(vat) >= 2 else ""

    # Rule 1: §19 Kleinunternehmer / steuerfrei
    if _VAT_FREE_RE.search(text):
        return {
            "tax_type": "vatfree",
            "confidence": "high",
            "reason": "§19 UStG / Kleinunternehmer / steuerfrei keyword found in invoice text",
        }

    has_13b = bool(_13B_RE.search(text))
    has_construction = bool(_CONSTRUCTION_RE.search(text))
    has_ext_service = bool(_EXT_SERVICE_RE.search(text))

    # Rule 2: §13b + construction keyword
    if has_13b and has_construction:
        return {
            "tax_type": "constructionService13b",
            "confidence": "high",
            "reason": "§13b keyword combined with Bauleistung/Bauarbeiten/Gerüst → §13b Bauleistungen",
        }

    # Rule 3: §13b + external service keyword
    if has_13b and has_ext_service:
        return {
            "tax_type": "externalService13b",
            "confidence": "high",
            "reason": "§13b keyword combined with Fremdleistung/Subunternehmer → §13b Fremdleistungen",
        }

    # Rule 4: §13b keyword alone (most common is construction)
    if has_13b:
        return {
            "tax_type": "constructionService13b",
            "confidence": "medium",
            "reason": "§13b UStG keyword found without specific service type keyword — defaulting to constructionService13b (most common)",
        }

    # Rule 5: Non-DE EU VAT ID → intra-community supply
    if prefix and prefix != "DE" and prefix in EU_COUNTRY_CODES:
        return {
            "tax_type": "intraCommunitySupply",
            "confidence": "high",
            "reason": f"Supplier VAT ID prefix {prefix!r} is an EU member state (not DE) → innergemeinschaftliche Lieferung",
        }

    # Rule 6: German VAT ID or no VAT ID → standard gross
    if prefix == "DE" or not prefix:
        return {
            "tax_type": "gross",
            "confidence": "high",
            "reason": (
                "German supplier (DE VAT prefix)" if prefix == "DE"
                else "No VAT ID found — assuming domestic German supplier"
            ) + " → standard gross invoice with VAT",
        }

    # Rule 7: Default fallback
    return {
        "tax_type": "gross",
        "confidence": "low",
        "reason": f"No special tax markers found (VAT prefix: {prefix!r} not in EU list) — defaulting to gross",
    }


def extract_vat_id(text: str) -> str | None:
    """
    Extract a VAT ID from invoice text.

    Looks for:
      - German format: DE followed by exactly 9 digits (e.g. DE123456789)
      - General EU format: 2 letter country code + 5-12 digits

    Returns the first match found, or None.
    """
    # Prefer German DE format first
    match = _DE_VAT_RE.search(text)
    if match:
        return match.group(0).upper()

    # Then any EU format
    match = _EU_VAT_RE.search(text)
    if match:
        candidate = match.group(0).upper()
        prefix = candidate[:2]
        # Only return if it looks like a real VAT ID prefix (EU or DE)
        if prefix in EU_COUNTRY_CODES or prefix == "DE":
            return candidate

    return None


def extract_invoice_number(text: str) -> str | None:
    """
    Extract an invoice number from invoice text.

    Tries patterns in order:
      1. Explicit label: "Rechnungsnummer:", "Invoice No.", etc.
      2. RE-YYYY-NNN format
      3. INV-NNNN format
      4. YYYY/NNN or YYYY-NNN format
      5. "Nr.: 12345" pattern

    Returns the first match, or None.
    """
    for pattern in _INVOICE_NUMBER_PATTERNS:
        match = pattern.search(text)
        if match:
            number = match.group(1).strip()
            # Sanity check: must be at least 4 chars and not just zeros
            if len(number) >= 4 and not re.match(r"^0+$", number):
                return number
    return None
