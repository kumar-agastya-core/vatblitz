"""
settlement_parser.py
────────────────────
CSV settlement parser for Amazon, Lieferando, and generic platforms.

Handles both German (1.234,56) and English (1234.56) number formats.
Returns structured data — the agent resolves categories using get-rule and
get-transaction-rule, not hardcoded mappings.

Usage:
    from settlement_parser import parse_settlement_csv, validate_settlement_math
    data = parse_settlement_csv("/path/to/settlement.csv")
    check = validate_settlement_math(data["rows"], stated_total=1234.56)
"""

import csv
import io
import re
from pathlib import Path


def _parse_amount(value: str) -> float | None:
    """
    Parse an amount string that may use either German or English formatting.

    German format: 1.234,56 → 1234.56
    English format: 1234.56 → 1234.56
    Negative: -1.234,56 or -1234.56

    Returns float or None if unparseable.
    """
    if not value:
        return None
    v = value.strip()
    # Detect German format: has comma as decimal separator
    # German: "1.234,56" — dot is thousands sep, comma is decimal sep
    if re.search(r"\d\.\d{3},", v):
        v = v.replace(".", "").replace(",", ".")
    elif "," in v and "." not in v:
        # Could be German without thousands: "1234,56"
        v = v.replace(",", ".")
    else:
        # English format or already clean
        v = v.replace(",", "")
    try:
        return float(v)
    except ValueError:
        return None


def _detect_platform(headers: list[str]) -> str:
    """
    Detect the settlement platform from CSV column headers.

    Returns "amazon", "lieferando", or "generic".
    """
    headers_lower = [h.lower() for h in headers]
    headers_joined = " ".join(headers_lower)

    # Amazon identifiers
    amazon_markers = {"settlement-id", "transaction-type", "amount-type"}
    if amazon_markers.intersection(set(headers_lower)):
        return "amazon"

    # Lieferando identifiers
    lieferando_markers = {"bestellnummer", "restaurantname", "lieferando"}
    if lieferando_markers.intersection(set(headers_lower)):
        return "lieferando"
    if "lieferando" in headers_joined:
        return "lieferando"

    return "generic"


def parse_settlement_csv(file_path: str) -> dict:
    """
    Parse a settlement CSV/TSV file from Amazon, Lieferando, or a generic platform.

    Detection logic:
      - Amazon: headers contain "settlement-id", "transaction-type", or "amount-type"
      - Lieferando: headers contain "bestellnummer", "restaurantname", or "lieferando"
      - Generic: anything else

    Args:
        file_path: Absolute path to the CSV or TSV file.

    Returns:
        {
            "settlement_id": str | None,
            "platform": "amazon" | "lieferando" | "generic",
            "total_amount": float | None,
            "currency": str,
            "rows": [{"transaction_type": str, "amount": float, "description": str, "date": str | None}],
            "row_count": int,
        }
    """
    p = Path(file_path)
    if not p.exists():
        raise FileNotFoundError(f"Settlement file not found: {file_path}")

    raw = p.read_text(encoding="utf-8-sig", errors="replace")

    # Detect delimiter: tab or comma
    if raw.count("\t") > raw.count(","):
        delimiter = "\t"
    elif raw.count(";") > raw.count(","):
        delimiter = ";"
    else:
        delimiter = ","

    try:
        reader = csv.DictReader(io.StringIO(raw), delimiter=delimiter)
        all_rows = list(reader)
        headers = list(reader.fieldnames or [])
    except Exception as exc:
        raise ValueError(f"CSV parse failed: {exc}") from exc

    platform = _detect_platform(headers)

    if platform == "amazon":
        return _parse_amazon(all_rows, headers, p.stem)
    if platform == "lieferando":
        return _parse_lieferando(all_rows, headers, p.stem)
    return _parse_generic(all_rows, headers)


# ── Amazon parser ─────────────────────────────────────────────────────────────

def _parse_amazon(rows: list[dict], headers: list[str], filename: str) -> dict:
    settlement_id: str | None = None
    total_amount: float | None = None
    currency = "EUR"
    period_start = ""
    period_end = ""

    # Helper to get a field by multiple possible column names
    def _get(row: dict, *keys: str) -> str:
        for k in keys:
            v = row.get(k, "")
            if v and str(v).strip():
                return str(v).strip()
        return ""

    for row in rows:
        if not settlement_id:
            sid = _get(row, "settlement-id", "Settlement ID", "settlementId")
            if sid:
                settlement_id = sid
        if not period_start:
            period_start = _get(row, "settlement-start-date", "Start Date")
        if not period_end:
            period_end = _get(row, "settlement-end-date", "End Date")
        cur = _get(row, "currency", "Currency")
        if cur:
            currency = cur

        # Grab the total payout amount from deposit rows
        if not total_amount:
            for key in ("total-amount", "Total Amount", "deposit-amount", "Deposit Amount"):
                raw_val = row.get(key, "").strip()
                if raw_val:
                    parsed = _parse_amount(raw_val)
                    if parsed is not None:
                        total_amount = parsed
                        break

    # Build normalized rows grouped by transaction type
    structured_rows: list[dict] = []
    for row in rows:
        t_type = _get(row, "transaction-type", "Transaction Type", "transactionType") or "Unknown"
        raw_amt = _get(row, "amount", "Amount", "total-amount", "amount-amount")
        amount = _parse_amount(raw_amt) if raw_amt else None
        description = _get(row, "amount-description", "Amount Description", "description", "Description")
        date = _get(row, "posted-date", "Posted Date", "settlement-end-date", "date")

        structured_rows.append({
            "transaction_type": t_type,
            "amount": amount if amount is not None else 0.0,
            "description": description,
            "date": date or None,
        })

    return {
        "settlement_id": settlement_id or filename,
        "platform": "amazon",
        "total_amount": total_amount,
        "currency": currency,
        "rows": structured_rows,
        "row_count": len(structured_rows),
        "period_start": period_start or None,
        "period_end": period_end or None,
    }


# ── Lieferando parser ─────────────────────────────────────────────────────────

_LIEFERANDO_AMOUNT_KEYS = ["betrag", "amount", "summe", "gesamt", "wert", "umsatz"]
_LIEFERANDO_TYPE_MAP = {
    "trinkgeld": "tip",
    "tip": "tip",
    "provision": "fee",
    "service": "fee",
    "gebühr": "fee",
    "fee": "fee",
    "abwicklung": "fee",
    "umsatz": "revenue",
    "revenue": "revenue",
    "bestellung": "revenue",
    "erlös": "revenue",
}


def _lieferando_classify(row: dict) -> str:
    """Classify a Lieferando row as tip / fee / revenue / other."""
    row_text = " ".join(str(v) for v in row.values()).lower()
    for keyword, line_type in _LIEFERANDO_TYPE_MAP.items():
        if keyword in row_text:
            return line_type
    return "other"


def _lieferando_find_amount(row: dict) -> float | None:
    for col, val in row.items():
        if any(kw in col.lower() for kw in _LIEFERANDO_AMOUNT_KEYS):
            parsed = _parse_amount(str(val))
            if parsed is not None:
                return parsed
    return None


def _parse_lieferando(rows: list[dict], headers: list[str], filename: str) -> dict:
    settlement_id = re.sub(r"[^\w]", "_", filename)
    structured_rows: list[dict] = []
    total_amount: float = 0.0

    for row in rows:
        amount = _lieferando_find_amount(row)
        if amount is None:
            continue

        t_type = _lieferando_classify(row)
        date: str | None = None
        for col, val in row.items():
            col_l = col.lower()
            if val and ("datum" in col_l or "date" in col_l or "von" == col_l):
                date = str(val).strip()
                break

        description = " | ".join(
            f"{k}: {v}" for k, v in row.items()
            if str(v).strip() and k.lower() not in _LIEFERANDO_AMOUNT_KEYS
        )[:200]

        total_amount = round(total_amount + amount, 2)
        structured_rows.append({
            "transaction_type": t_type,
            "amount": amount,
            "description": description,
            "date": date,
        })

    return {
        "settlement_id": settlement_id,
        "platform": "lieferando",
        "total_amount": total_amount if total_amount != 0.0 else None,
        "currency": "EUR",
        "rows": structured_rows,
        "row_count": len(structured_rows),
    }


# ── Generic parser ────────────────────────────────────────────────────────────

_GENERIC_AMOUNT_KEYS = ["amount", "betrag", "wert", "summe", "total", "gesamt"]
_GENERIC_TYPE_KEYS   = ["type", "typ", "transaction_type", "transaction-type", "beschreibung", "description"]
_GENERIC_DATE_KEYS   = ["date", "datum", "posted", "buchungsdatum", "value_date"]


def _generic_find_field(row: dict, candidate_keys: list[str]) -> str | None:
    for col, val in row.items():
        if any(k in col.lower() for k in candidate_keys):
            v = str(val).strip()
            if v:
                return v
    return None


def _parse_generic(rows: list[dict], headers: list[str]) -> dict:
    structured_rows: list[dict] = []
    total_amount: float = 0.0

    for row in rows:
        raw_amount = _generic_find_field(row, _GENERIC_AMOUNT_KEYS)
        amount = _parse_amount(raw_amount) if raw_amount else None
        t_type = _generic_find_field(row, _GENERIC_TYPE_KEYS) or "Unknown"
        date = _generic_find_field(row, _GENERIC_DATE_KEYS)
        description = _generic_find_field(row, ["description", "beschreibung", "verwendungszweck", "memo"]) or ""

        if amount is not None:
            total_amount = round(total_amount + amount, 2)

        structured_rows.append({
            "transaction_type": t_type,
            "amount": amount if amount is not None else 0.0,
            "description": description,
            "date": date,
        })

    return {
        "settlement_id": None,
        "platform": "generic",
        "total_amount": total_amount if total_amount != 0.0 else None,
        "currency": "EUR",
        "rows": structured_rows,
        "row_count": len(structured_rows),
    }


# ── Math validation ───────────────────────────────────────────────────────────

def validate_settlement_math(
    rows: list[dict],
    stated_total: float,
    tolerance: float = 0.01,
) -> dict:
    """
    Verify that the sum of all row amounts equals the stated total.

    Args:
        rows: List of row dicts, each with an "amount" key (float).
        stated_total: The total amount stated in the settlement document.
        tolerance: Acceptable rounding difference (default ±0.01).

    Returns:
        {
            "valid": bool,
            "calculated_total": float,
            "stated_total": float,
            "difference": float,
        }
    """
    calculated = round(sum(float(r.get("amount", 0) or 0) for r in rows), 2)
    difference = abs(calculated - float(stated_total))
    return {
        "valid": difference <= tolerance,
        "calculated_total": calculated,
        "stated_total": float(stated_total),
        "difference": round(difference, 4),
    }
